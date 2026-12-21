"""Bridge between the web page and the scheduler, run by Pyodide in a worker (ADR 003).

The page sends its season as JSON, with its own identifiers (``e-…`` for teams,
``d-…`` for dates). This module builds the same dictionary a YAML file would give,
so ``config.parse`` stays the only validation that counts, then answers with plain
dictionaries the page reads directly. Never imported by the command line.
"""

import datetime as dt
import itertools
import json
import math
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import Any

from planificateur import config, diagnostic, export, objectifs, validateur
from planificateur.calendrier import Fixture
from planificateur.config import ConfigError, Season, format_date
from planificateur.resolution import Options, Stage, solve

# The page's tab for each section of the configuration (ADR 003, point 14).
TABS = {
    "saison": "saison",
    "parametres": "saison",
    "saison_precedente": "saison",
    "equipes": "equipes",
    "bonus": "equipes",
    "dates": "dates",
    "dates_de_reserve": "dates",
    "lieux": "dates",
    "deplacements_longs": "dates",
    "equipes_du_lieu": "dates",
    "matchs_dans_le_lieu": "dates",
    "indisponibilites": "contraintes",
    "presences_imposees": "contraintes",
    "rencontres_interdites": "contraintes",
    "rencontres_imposees": "contraintes",
    "matchs_fixes": "contraintes",
    "objectifs": "objectifs",
}

# Time per objective chosen in the page, and the total cap (decided 14 December 2026).
DURATIONS = {"rapide": 5 * 60, "normal": 30 * 60, "approfondi": 2 * 3600}
TOTAL_MAX = 12 * 3600
HEARTBEAT = 5.0  # seconds between two « signe_de_vie » at most once

Send = Callable[[dict], None]


class PageError(Exception):
    """The page sent something it never should: a bug of the page, not of the season."""


@dataclass
class Index:
    """From the scheduler's names back to the page's identifiers."""

    team: dict[str, str] = field(default_factory=dict)
    date: dict[Any, str] = field(default_factory=dict)


def to_json(event: Any) -> str:
    """JSON the page can read: JSON.parse refuses Infinity and NaN, sent as null."""

    def plain(value: Any) -> Any:
        if isinstance(value, float) and not math.isfinite(value):
            return None
        if isinstance(value, dict):
            return {k: plain(v) for k, v in value.items()}
        if isinstance(value, list | tuple):
            return [plain(v) for v in value]
        return value

    return json.dumps(plain(event), ensure_ascii=False)


def seconds_per_objective(duration: str, objectives: int) -> int:
    return min(DURATIONS[duration], TOTAL_MAX // max(1, objectives))


# --- page -> season -----------------------------------------------------------------

_DATE = re.compile(r"^\s*(\d{1,2})[./](\d{1,2})[./](\d{4})\s*$")


def _date_text(text: str) -> str:
    """``4.9.2025`` -> ``04/09/2025``, as the page writes it; anything else unchanged."""
    match = _DATE.match(text)
    if not match:
        return text
    day, month, year = match.groups()
    return f"{int(day):02d}/{int(month):02d}/{year}"


def _expect(value: Any, kind: type, what: str) -> Any:
    if not isinstance(value, kind) or (isinstance(value, bool) and kind is not bool):
        raise PageError(f"{what} : {kind.__name__} attendu, reçu {type(value).__name__}")
    return value


def _page_to_data(page: dict) -> tuple[dict, Index, list[list[str]]]:
    """The configuration dictionary, the index, and the previous season's pairs."""
    _expect(page, dict, "page")
    teams = _expect(page.get("equipes"), list, "equipes")
    dates = _expect(page.get("dates"), list, "dates")
    team_name = {_expect(t, dict, "équipe")["id"]: t["nom"] for t in teams}
    date_text = {_expect(d, dict, "date")["id"]: _date_text(d["texte"]) for d in dates}

    def team(identifier: str) -> str:
        if identifier not in team_name:
            raise PageError(f"équipe inconnue de la page : {identifier!r}")
        return team_name[identifier]

    def date(identifier: str) -> str:
        if identifier not in date_text:
            raise PageError(f"date inconnue de la page : {identifier!r}")
        return date_text[identifier]

    params: dict[str, Any] = {
        "matchs_par_equipe": page["matchsParEquipe"],
        "charge_matchs": dict(page["chargeMatchs"]),
        "plafond_ecart_matchs": page["plafondEcart"],
    }
    three = page.get("equipesParMatch", 2) == 3  # absent from pages before ADR 005
    if three:
        # No helper team at three; the page keeps its helper settings for a switch back.
        params["equipes_par_match"] = 3
    elif not page["avecAide"]:
        params["aides_par_equipe"] = 0
    else:
        params["charge_engagements"] = dict(page["chargeEngagements"])
        if not page["aidesAuPlusJuste"]:
            params["aides_par_equipe"] = page["aidesParEquipe"]

    def with_capacity(d: dict) -> Any:
        text = _date_text(d["texte"])
        return text if d["matchs"] == 1 else {text: d["matchs"]}

    by_date: dict[str, dict[str, list[str]]] = {"indisponible": {}, "joue": {}}
    for key, state in _expect(page.get("cases", {}), dict, "cases").items():
        team_id, _, date_id = key.partition("|")
        if state not in by_date:
            raise PageError(f"case {key} : état inconnu {state!r}")
        by_date[state].setdefault(date(date_id), []).append(team(team_id))

    data: dict[str, Any] = {
        "saison": page["nom"],
        "equipes": [t["nom"] for t in teams],
        "parametres": params,
        "dates": [with_capacity(d) for d in dates if not d["reserve"]],
        "objectifs": list(page["objectifs"]),
    }
    reserve = [with_capacity(d) for d in dates if d["reserve"]]
    # A venue no date uses any more keeps its ticks in the page, out of the grid: they
    # come back with a date there; until then the scheduler does not hear of them.
    used = {d.get("lieu") for d in dates}

    # ADR 006: the rule of each venue sends its home teams to one key or the other.
    rules = _expect(page.get("regleDuLieu", {}), dict, "regleDuLieu")
    home: dict[str, dict[str, list[str]]] = {"chaque_match": {}, "au_moins_un": {}}
    for venue, rule in rules.items():
        if rule not in home:
            raise PageError(f"lieu {venue} : règle inconnue {rule!r}")
    for venue, ids in page["equipesDuLieu"].items():
        home[rules.get(venue, "au_moins_un")][venue] = ids

    def by_venue(lists: dict[str, list[str]]) -> dict[str, list[str]]:
        return {
            venue: [team(t) for t in ids] for venue, ids in lists.items() if ids and venue in used
        }

    optional: dict[str, Any] = {
        "dates_de_reserve": reserve,
        "bonus": [t["nom"] for t in teams if t.get("bonus")],
        "indisponibilites": by_date["indisponible"],
        "presences_imposees": by_date["joue"],
        "rencontres_interdites": [[team(a), team(b)] for a, b in page["interdites"]],
        "rencontres_imposees": [[team(a), team(b)] for a, b in page["imposees"]],
        "matchs_fixes": [_fixed(f, three, page["avecAide"], date, team) for f in page["fixes"]],
        "deplacements_longs": by_venue(page["deplacementsLongs"]),
        "equipes_du_lieu": by_venue(home["chaque_match"]),
        "matchs_dans_le_lieu": by_venue(home["au_moins_un"]),
    }
    venues = {_date_text(d["texte"]): d["lieu"] for d in dates if d.get("lieu")}
    if venues:
        optional["lieux"] = {"dates": venues}
    data |= {key: value for key, value in optional.items() if value}

    index = Index(team={t["nom"]: t["id"] for t in teams})
    for d in dates:
        try:
            parsed = dt.datetime.strptime(_date_text(d["texte"]), "%d/%m/%Y").date()
        except ValueError:
            continue  # config.parse reports it
        index.date[parsed] = d["id"]
    previous = (page.get("saisonPrecedente") or {}).get("paires") or []
    return data, index, previous


def _fixed(f: dict, three: bool, helper: bool, date: Callable, team: Callable) -> dict:
    """A fixed match of the page: three teams and never a helper in a three-team season;
    two teams otherwise, a left-over third one ignored (the page reports it). A helper
    kept while the helper setting is off is hidden by the page, so it is not sent."""
    keys = ("equipe1", "equipe2", "equipe3") if three else ("equipe1", "equipe2")
    match = {"date": date(f["date"]), "equipes": [team(f[k]) for k in keys if f.get(k)]}
    if f.get("aide") and helper and not three:
        match["aide"] = team(f["aide"])
    return match


def season_from_page(page: dict) -> tuple[Season, Index]:
    """The season of the page. Raises ``ConfigError`` (season errors) or ``PageError``."""
    try:
        data, index, previous = _page_to_data(page)
    except (KeyError, TypeError, AttributeError) as exc:
        raise PageError(f"page mal formée : {exc!r}") from exc
    season = config.parse(data)
    if previous:
        pairs, warnings = config.previous_pairs(previous, season.teams)
        season = replace(
            season, previous_pairs=frozenset(pairs), warnings=season.warnings + tuple(warnings)
        )
    return season, index


def _errors(error: ConfigError) -> list[dict]:
    return [
        {"onglet": TABS.get(section, "saison"), "section": section, "message": message}
        for message, section in zip(error.errors, error.sections, strict=True)
    ]


def _reason(season: Season, name: str) -> str:
    """Why an objective does not apply to the season."""
    if name == "varier_adversaires":
        if season.match_size == 2:
            return "les matchs se jouent à deux, une paire ne se retrouve qu'une fois"
        return "un seul match par équipe, aucune paire ne peut se retrouver"
    if name.startswith("ecart_engagements") and season.match_size == 3:
        return "pas d'équipe aide avec trois équipes par match"
    return "sans objet : la saison n'a pas les données de cet objectif"


def _objectives(season: Season, order: list[str]) -> list[dict]:
    answers = []
    for name in order:
        criterion = objectifs.CRITERIA[name]
        on = criterion.has_data(season)
        reason = "" if on else _reason(season, name)
        answers.append({"nom": name, "actif": on, "raison": reason})
    return answers


# --- check --------------------------------------------------------------------------


def check(page_json: str) -> dict:
    """Errors (with their tab), warnings, certain problems, objectives that apply."""
    page = json.loads(page_json)
    try:
        season, _ = season_from_page(page)
    except ConfigError as error:
        return {
            "erreurs": _errors(error),
            "avertissements": [],
            "problemes_certains": [],
            "objectifs": [],
        }
    return {
        "erreurs": [],
        "avertissements": list(season.warnings),
        "problemes_certains": diagnostic.quick_checks(season),
        "objectifs": _objectives(season, list(page["objectifs"])),
    }


def previous_pairs(text: str, label: str = "fichier choisi") -> dict:
    """The pairs of a previous season's CSV; the page keeps only them (ADR 003, point 7)."""
    rows, problem = config.read_previous_csv(text, label)
    if problem:
        return {"paires": [], "erreur": problem}
    pairs: dict[frozenset[str], list[str]] = {}
    for row in rows:
        names = [name for name in row if name]
        for a, b in itertools.combinations(names, 2):
            if a != b:
                pairs.setdefault(frozenset((a, b)), [a, b])
    return {"paires": list(pairs.values()), "erreur": None}


# --- run ----------------------------------------------------------------------------


def _lines(season: Season, index: Index, fixtures) -> list[dict]:
    bonus = {id(f) for f in validateur.bonus_matches(season, fixtures).values()}
    lines = []
    for f in fixtures:
        line = {
            "date": index.date.get(f.date, ""),
            "texte": format_date(f.date),
            "equipe1": index.team.get(f.team1, ""),
            "equipe2": index.team.get(f.team2, ""),
            "aide": index.team.get(f.helper, "") if f.helper else "",
            "bonus": id(f) in bonus,
        }
        if f.team3 is not None:  # two-team lines stay as they were (ADR 005)
            line["equipe3"] = index.team.get(f.team3, "")
        lines.append(line)
    return lines


def _stage(stage: Stage) -> dict:
    return {"nom": stage.name, "valeur": stage.value, "prouve": stage.proven}


def run(page_json: str, send: Send, seconds: float | None = None) -> None:
    """Compute the season of the page, sending events to ``send`` (ADR 003, point 8).

    ``seconds`` replaces the page's time per objective (tests only).
    """
    page = json.loads(page_json)
    phase = "calcul"

    def emit(kind: str, **fields) -> None:
        send({"type": kind, "phase": phase, **fields})

    try:
        season, index = season_from_page(page)
    except ConfigError as error:
        emit("erreurs", erreurs=_errors(error))
        return

    problems = diagnostic.quick_checks(season)
    if problems:
        emit("impossible", problemes_certains=problems)
        return

    names = objectifs.active(season)
    per_objective = seconds or seconds_per_objective_for(page, len(names))
    # The 12 hours bound everything; each stage has its time, and what a proven stage
    # leaves passes to the next (ADR 003, point 11).
    deadline = time.monotonic() + TOTAL_MAX
    last_tick = [time.monotonic()]

    def tick() -> None:
        now = time.monotonic()
        if now - last_tick[0] >= HEARTBEAT:
            last_tick[0] = now
            emit("signe_de_vie")

    def progress(i: int, n: int, label: str, left: float) -> None:
        if i <= len(names) and label != "Terminé":
            emit("etape", i=i, n=n, nom=names[i - 1], secondes_restantes=left)

    def schedule(i: int, fixtures, proven: bool) -> None:
        summary = validateur.summarize(season, fixtures)
        emit(
            "calendrier",
            etape=i,
            valeurs={k: v for k, v in validateur.score(season, fixtures).items() if k in names},
            lignes=_lines(season, index, fixtures),
            csv=export.csv_text(season, fixtures),
            markdown=export.markdown(season, fixtures, summary),
        )

    emit("signe_de_vie")
    options = Options(
        time_limit=per_objective, solver="highs", workers=1, deadline=deadline, on_tick=tick
    )
    result = solve(
        season,
        options,
        on_progress=progress,
        on_schedule=schedule,
        on_stage=lambda stage: emit("etape_finie", **_stage(stage)),
    )
    if result.status == "impossible":
        emit("impossible", problemes_certains=[])
        return
    emit(
        "fin",
        statut=result.status if result.found else "inconnu",
        etapes=[_stage(s) for s in result.stages],
    )


# --- check_schedule -------------------------------------------------------------------


def _fixtures_from_lines(season: Season, index: Index, lines: Any) -> list:
    """Fixtures from the page's lines (ids), sorted by day then kept in order."""
    team = {page_id: name for name, page_id in index.team.items()}
    day = {page_id: date for date, page_id in index.date.items()}
    if not isinstance(lines, list):
        raise PageError("lignes : liste attendue")
    fixtures = []
    for line in lines:
        try:
            date = day[line["date"]]
            first, second = team[line["equipe1"]], team[line["equipe2"]]
            third = team[line["equipe3"]] if line.get("equipe3") else None
            helper = team[line["aide"]] if line.get("aide") else None
        except (KeyError, TypeError) as exc:
            raise PageError(f"ligne inconnue de la page : {exc!r}") from exc
        fixtures.append(Fixture(date, first, second, helper, team3=third))
    order = {d: i for i, d in enumerate(sorted(season.dates))}
    return sorted(fixtures, key=lambda f: order.get(f.date, len(order)))  # stable


def check_schedule(page_json: str, lines_json: str, corrected: bool = True) -> dict:
    """Check a schedule corrected by hand, or the computed one again on a changed season
    (``corrected`` false: the Markdown does not say "corrected by hand"). ADR 004,
    section 6. Never raises: a page or lines this season cannot read give
    ``{"erreur": ...}``."""
    try:
        page = json.loads(page_json)
        season, index = season_from_page(page)
        fixtures = _fixtures_from_lines(season, index, json.loads(lines_json))
    except ConfigError as error:
        return {"erreur": "La saison a des erreurs : " + " ".join(error.errors)}
    except (PageError, ValueError, KeyError, TypeError) as exc:
        return {"erreur": f"Calendrier illisible pour cette saison : {exc}"}

    found = validateur.violations(season, fixtures)
    names = objectifs.active(season)
    messages = [v.message for v in found]
    return {
        "regles": [
            {
                "message": v.message,
                "equipes": [index.team[t] for t in v.teams if t in index.team],
                "dates": [index.date[d] for d in v.dates if d in index.date],
            }
            for v in found
        ],
        "valeurs": {k: v for k, v in validateur.score(season, fixtures).items() if k in names},
        "lignes": _lines(season, index, fixtures),
        "csv": export.csv_text(season, fixtures, provisional=bool(found)),
        "markdown": export.markdown(
            season, fixtures, validateur.summarize(season, fixtures), messages, corrected=corrected
        ),
    }


def seconds_per_objective_for(page: dict, objectives: int) -> int:
    return seconds_per_objective(page.get("duree", "approfondi"), objectives)
