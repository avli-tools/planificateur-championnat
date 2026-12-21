"""Season configuration: YAML loading and validation.

Validation only checks that the file is well formed (known names, valid dates,
consistent parameters). Contradictions between constraints (e.g. a forced
presence on an unavailable date) are reported by the diagnostic module.
"""

import csv
import datetime as dt
import io
import itertools
import re
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from functools import cached_property
from pathlib import Path
from typing import Any

import yaml

from planificateur.noms import closest, unknown_message

DATE_FORMAT = "%d/%m/%Y"
_DATE_RE = re.compile(r"^\d{2}/\d{2}/\d{4}$")

DEFAULT_VENUE = "Cazard"
DEFAULT_GAP_CAP = 21
DEFAULT_OBJECTIVES = (
    "matchs_bonus",
    "ecart_matchs",
    "ecart_matchs_equipes",
    "varier_adversaires",
    "deplacements",
    "jours",
    "nouvelles_affiches",
    "regularite",
    "ecart_engagements",
    "ecart_engagements_equipes",
)

# First words of the line export.csv_text writes above a provisional schedule.
PROVISIONAL_LINE_START = "CALENDRIER PROVISOIRE"

_TOP_LEVEL_KEYS = (
    "saison",
    "equipes",
    "parametres",
    "dates",
    "dates_de_reserve",
    "bonus",
    "indisponibilites",
    "presences_imposees",
    "rencontres_interdites",
    "rencontres_imposees",
    "matchs_fixes",
    "objectifs",
    "lieux",
    "deplacements_longs",
    "equipes_du_lieu",
    "matchs_dans_le_lieu",
    "saison_precedente",
)
_PARAMETER_KEYS = (
    "equipes_par_match",
    "matchs_par_equipe",
    "matchs_par_date",
    "aides_par_equipe",
    "organisations_par_equipe",  # version 1 name of aides_par_equipe
    "charge_matchs",
    "charge_engagements",
    "plafond_ecart_matchs",
)
_LEGACY_KEYS = frozenset({"organisations_par_equipe", "organisatrice"})  # never suggested
_LOAD_KEYS = ("maximum", "jours")
_FIXED_MATCH_KEYS = ("date", "equipes", "aide", "organisatrice")
_VENUE_KEYS = ("par_defaut", "dates")


class ConfigError(Exception):
    """Invalid configuration; ``errors`` lists every problem found, in French.

    ``sections`` gives, for each error, the top-level key it concerns ("" for the
    file itself): the web page shows each error in the right tab (ADR 003, point 14).
    """

    def __init__(self, errors: list[str], sections: list[str] | None = None):
        super().__init__("\n".join(errors))
        self.errors = errors
        self.sections = sections if sections is not None else [""] * len(errors)


@dataclass(frozen=True)
class FixedMatch:
    date: dt.date
    teams: tuple[str, ...]  # two, or three in a three-team season
    helper: str | None = None


@dataclass(frozen=True)
class Load:
    """At most ``maximum`` events in any period of ``days`` consecutive days."""

    maximum: int
    days: int


@dataclass(frozen=True)
class Season:
    """A validated season. Hashable: every table is stored as tuples or frozensets."""

    name: str
    teams: tuple[str, ...]
    dates: tuple[dt.date, ...]  # every date, reserve dates included, sorted
    matches_per_team: int
    helps_per_team: int | None  # 0: no helper team; None: ⌊U/n⌋ or ⌈U/n⌉ each
    match_load: Load
    engagement_load: Load | None
    capacities: tuple[tuple[dt.date, int], ...] = ()
    reserve: frozenset[dt.date] = field(default_factory=frozenset)
    bonus: frozenset[str] = field(default_factory=frozenset)
    unavailable: frozenset[tuple[str, dt.date]] = field(default_factory=frozenset)
    forced: frozenset[tuple[str, dt.date]] = field(default_factory=frozenset)
    forbidden_pairs: frozenset[tuple[str, str]] = field(default_factory=frozenset)
    required_pairs: frozenset[tuple[str, str]] = field(default_factory=frozenset)
    fixed_matches: tuple[FixedMatch, ...] = ()
    objectives: tuple[str, ...] = DEFAULT_OBJECTIVES
    match_gap_cap: int = DEFAULT_GAP_CAP
    default_venue: str = DEFAULT_VENUE
    venue_dates: tuple[tuple[dt.date, str], ...] = ()
    long_trips: frozenset[tuple[str, str]] = field(default_factory=frozenset)
    home_team_table: tuple[tuple[str, frozenset[str]], ...] = ()
    home_exempt: frozenset[tuple[str, dt.date]] = field(default_factory=frozenset)
    # ADR 006: venue → teams that play at least one match there; (team, venue) relaxed.
    home_once_table: tuple[tuple[str, frozenset[str]], ...] = ()
    home_once_exempt: frozenset[tuple[str, str]] = field(default_factory=frozenset)
    previous_pairs: frozenset[frozenset[str]] = field(default_factory=frozenset)
    warnings: tuple[str, ...] = ()
    match_size: int = 2  # teams per match: 2, or 3 (no helper team then)

    def pair(self, a: str, b: str) -> tuple[str, str]:
        """Canonical pair order: the order of declaration in ``teams``."""
        return (a, b) if self.teams.index(a) < self.teams.index(b) else (b, a)

    def matches_on(self, date: dt.date) -> int:
        """Capacity of a date: the number of matches it holds when it is full."""
        return self._capacity[date]

    def venue(self, date: dt.date) -> str:
        return self._venues.get(date, self.default_venue)

    @cached_property
    def _capacity(self) -> dict[dt.date, int]:
        table = dict(self.capacities)
        return {date: table.get(date, 1) for date in self.dates}

    @cached_property
    def _venues(self) -> dict[dt.date, str]:
        return dict(self.venue_dates)

    @property
    def home_teams(self) -> dict[str, frozenset[str]]:
        return dict(self.home_team_table)

    @property
    def home_once(self) -> dict[str, frozenset[str]]:
        return dict(self.home_once_table)

    def home_once_couples(self) -> list[tuple[str, str]]:
        """The (team, venue) couples to play there, not relaxed: by venue, then team order."""
        return [
            (team, venue)
            for venue, teams in self.home_once_table
            for team in sorted(teams, key=self.teams.index)
            if (team, venue) not in self.home_once_exempt
        ]

    def venue_dates_of(self, venue: str) -> tuple[dt.date, ...]:
        return tuple(date for date in self.dates if self.venue(date) == venue)

    @property
    def has_helpers(self) -> bool:
        return self.helps_per_team != 0

    @property
    def mandatory_dates(self) -> tuple[dt.date, ...]:
        return tuple(date for date in self.dates if date not in self.reserve)

    @property
    def has_reserve(self) -> bool:
        return bool(self.reserve)

    @property
    def places(self) -> int:
        """Ordinary participations: every team plays ``matches_per_team`` matches."""
        return len(self.teams) * self.matches_per_team

    @property
    def length_days(self) -> int:
        return (self.dates[-1] - self.dates[0]).days

    def matches_range(self) -> tuple[int, int] | None:
        """Fewest and most matches a schedule can hold (None: no number fits)."""
        played = None
        if self.reserve and self.has_helpers and self.helps_per_team is not None:
            played = self.helps_per_team * len(self.teams)
        return match_count_range(
            len(self.teams),
            self.matches_per_team,
            len(self.bonus),
            [self.matches_on(d) for d in self.mandatory_dates],
            [self.matches_on(d) for d in self.reserve],
            played,
            self.match_size,
        )

    def played_dates_range(self) -> tuple[int, int]:
        """Fewest and most dates that can be played: mandatory ones always, reserve ones
        as needed by the matches left (each played reserve date holds at least one)."""
        mandatory = self.mandatory_dates
        if not self.reserve:
            return len(mandatory), len(mandatory)
        on_mandatory = sum(self.matches_on(d) for d in mandatory)
        least, most = self.matches_range() or (-(-self.places // self.match_size), self.places)
        least, most = max(0, least - on_mandatory), max(0, most - on_mandatory)
        needed, held = 0, 0
        for capacity in sorted((self.matches_on(d) for d in self.reserve), reverse=True):
            if held >= least:
                break
            held += capacity
            needed += 1
        return len(mandatory) + needed, len(mandatory) + min(len(self.reserve), most)

    def helps_for(self, dates_played: int) -> tuple[int, int]:
        """Fewest and most helps per team when ``dates_played`` dates are played."""
        if self.helps_per_team is not None:
            return self.helps_per_team, self.helps_per_team
        n = len(self.teams)
        return dates_played // n, -(-dates_played // n)

    def helps_bounds(self) -> tuple[int, int]:
        """Fewest and most helps a team can have over the season (0, 0 without helpers)."""
        if not self.has_helpers:
            return 0, 0
        low, high = self.played_dates_range()
        return self.helps_for(low)[0], self.helps_for(high)[1]


def match_count_range(
    n: int,
    m: int,
    bonus: int,
    mandatory: list[int],
    reserve: list[int],
    played: int | None = None,
    match_size: int = 2,
) -> tuple[int, int] | None:
    """Matches to schedule: enough for every ordinary participation, at most one bonus
    participation per bonus team, and what the dates can hold. With ``played`` (the
    number of dates played, fixed by the helps), each played reserve date holds at least
    one match and at most its capacity. None when no number fits."""
    low, high = -(-n * m // match_size), (n * m + bonus) // match_size
    on_mandatory = sum(mandatory)
    if played is None:
        reach = on_mandatory, on_mandatory + sum(reserve)
    else:
        extra = played - len(mandatory)
        if not 0 <= extra <= len(reserve):
            return None
        reach = on_mandatory + extra, on_mandatory + sum(sorted(reserve, reverse=True)[:extra])
    low, high = max(low, reach[0]), min(high, reach[1])
    return (low, high) if low <= high else None


def format_date(date: dt.date) -> str:
    return date.strftime(DATE_FORMAT)


class _UniqueKeyLoader(yaml.SafeLoader):
    """SafeLoader that rejects duplicate keys instead of silently keeping the last one."""


def _construct_mapping(loader: _UniqueKeyLoader, node: yaml.MappingNode) -> dict:
    seen = set()
    for key_node, _ in node.value:
        key = loader.construct_object(key_node)
        if key in seen:
            line = key_node.start_mark.line + 1
            raise ConfigError([f"Clé « {key} » répétée (ligne {line})."])
        seen.add(key)
    return loader.construct_mapping(node)


_UniqueKeyLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _construct_mapping)


def load(path: str | Path) -> Season:
    """Read and validate a season file. Raises ConfigError."""
    path = Path(path)
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        raise ConfigError([f"Fichier introuvable : {path}"]) from None
    except UnicodeDecodeError:
        raise ConfigError([f"Fichier illisible ({path}) : enregistrez-le en UTF-8."]) from None
    except OSError as exc:
        raise ConfigError([f"Fichier illisible ({path}) : {exc.strerror}."]) from None
    try:
        data = yaml.load(text, Loader=_UniqueKeyLoader)
    except yaml.YAMLError as exc:
        raise ConfigError([f"Fichier YAML illisible ({path}) : {exc}"]) from None
    return parse(data, base=path.parent)


def parse(data: Any, base: Path | None = None) -> Season:
    """Validate an already-loaded YAML document. Raises ConfigError.

    ``base`` is the folder relative paths start from (the YAML file's folder);
    by default the current folder.
    """
    return _Parser(data, base or Path.cwd()).parse()


def _is_count(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


class _Parser:
    def __init__(self, data: Any, base: Path):
        self.data = data
        self.base = base
        self.errors: list[str] = []
        self.sections: list[str] = []  # the section of each error
        self.section = ""  # the top-level key being read
        self.warnings: list[str] = []
        self.size_ok = True  # False if « equipes_par_match » is wrong
        self.teams: list[str] = []
        self.dates: list[dt.date] = []

    def error(self, message: str) -> None:
        self.errors.append(message)
        self.sections.append(self.section)

    def _in(self, section: str) -> "_Parser":
        """Set the section the next errors belong to: ``self._in("dates")._parse_…``."""
        self.section = section
        return self

    def parse(self) -> Season:
        if not isinstance(self.data, Mapping):
            raise ConfigError(
                ["Le fichier doit contenir un dictionnaire (clés « equipes », « dates »…)."]
            )
        self._check_keys(self.data, _TOP_LEVEL_KEYS, "le fichier")
        for required in ("equipes", "parametres", "dates"):
            self.section = required
            if required not in self.data:
                self.error(f"Section obligatoire manquante : « {required} ».")
            elif self.data[required] in (None, [], {}):
                self.error(f"Section obligatoire vide : « {required} ».")

        self.section = "equipes"  # before the call: an assignment evaluates its right side first
        self.teams = self._parse_teams(self.data.get("equipes"))
        raw_params = self.data.get("parametres")
        default_capacity = self._in("parametres")._default_capacity(raw_params)
        mandatory = self._in("dates")._parse_dates(
            self.data.get("dates"), "dates", default_capacity
        )
        reserve = self._in("dates_de_reserve")._parse_dates(
            self.data.get("dates_de_reserve"), "dates_de_reserve", default_capacity
        )
        self.section = "dates"
        for date in set(mandatory) & set(reserve):
            self.error(
                f"La date « {format_date(date)} » est à la fois dans « dates » et dans "
                "« dates_de_reserve »."
            )
            del reserve[date]
        capacities = {**mandatory, **reserve}
        self.dates = list(capacities)
        bonus = self._in("bonus")._parse_team_list(self.data.get("bonus"), "bonus")
        params = self._in("parametres")._parse_parameters(raw_params, mandatory, reserve, bonus)
        unavailable = self._in("indisponibilites")._parse_by_date(
            self.data.get("indisponibilites"), "indisponibilites"
        )
        forced = self._in("presences_imposees")._parse_by_date(
            self.data.get("presences_imposees"), "presences_imposees"
        )
        forbidden = self._in("rencontres_interdites")._parse_pairs(
            self.data.get("rencontres_interdites"), "rencontres_interdites"
        )
        required = self._in("rencontres_imposees")._parse_pairs(
            self.data.get("rencontres_imposees"), "rencontres_imposees"
        )
        fixed = self._in("matchs_fixes")._parse_fixed(
            self.data.get("matchs_fixes"), capacities, params
        )
        pairs_can_repeat = params.get("equipes_par_match") == 3 and (
            params.get("matchs_par_equipe", 0) >= 2 or len(bonus) >= 2
        )
        objectives = self._in("objectifs")._parse_objectives(
            self.data.get("objectifs"), pairs_can_repeat
        )
        default_venue, venue_dates = self._in("lieux")._parse_venues(self.data.get("lieux"))
        venues = sorted({default_venue, *venue_dates.values()})
        long_trips = self._in("deplacements_longs")._parse_by_venue(
            self.data.get("deplacements_longs"), "deplacements_longs", venues
        )
        home_teams = self._in("equipes_du_lieu")._parse_by_venue(
            self.data.get("equipes_du_lieu"), "equipes_du_lieu", venues
        )
        home_once = self._in("matchs_dans_le_lieu")._parse_by_venue(
            self.data.get("matchs_dans_le_lieu"), "matchs_dans_le_lieu", venues
        )
        previous = self._in("saison_precedente")._parse_previous(self.data.get("saison_precedente"))

        if self.errors:
            raise ConfigError(self.errors, self.sections)

        name = self.data.get("saison")

        def by_venue(couples) -> tuple[tuple[str, frozenset[str]], ...]:
            table: dict[str, set[str]] = {}
            for team, venue in couples:
                table.setdefault(venue, set()).add(team)
            return tuple(sorted((v, frozenset(t)) for v, t in table.items()))

        season = Season(
            name=str(name) if name is not None else "Saison",
            teams=tuple(self.teams),
            dates=tuple(sorted(capacities)),
            matches_per_team=params["matchs_par_equipe"],
            match_size=params.get("equipes_par_match", 2),
            helps_per_team=params.get("aides_par_equipe"),
            match_load=params["charge_matchs"],
            engagement_load=params.get("charge_engagements"),
            capacities=tuple(sorted((d, c) for d, c in capacities.items() if c != 1)),
            reserve=frozenset(reserve),
            bonus=frozenset(bonus),
            unavailable=frozenset(unavailable),
            forced=frozenset(forced),
            fixed_matches=tuple(fixed),
            objectives=objectives,
            match_gap_cap=params.get("plafond_ecart_matchs", DEFAULT_GAP_CAP),
            default_venue=default_venue,
            venue_dates=tuple(sorted(venue_dates.items())),
            long_trips=frozenset(long_trips),
            home_team_table=by_venue(home_teams),
            home_once_table=by_venue(home_once),
            previous_pairs=frozenset(previous),
            warnings=tuple(self.warnings),
        )
        return _with_pairs(season, forbidden, required)

    # -- helpers ---------------------------------------------------------------

    def _check_keys(self, mapping: Mapping, allowed: tuple[str, ...], where: str) -> None:
        for key in mapping:
            if key not in allowed:
                message = f"Clé inconnue « {key} » dans {where}."
                suggestion = closest(str(key), [k for k in allowed if k not in _LEGACY_KEYS])
                if suggestion:
                    message += f" Vouliez-vous dire « {suggestion} » ?"
                else:
                    current = [k for k in allowed if k not in _LEGACY_KEYS]
                    message += " Clés possibles : " + ", ".join(current) + "."
                self.error(message)

    def _team(self, name: Any, where: str) -> str | None:
        if isinstance(name, str) and name in self.teams:
            return name
        if self.teams:
            self.error(unknown_message("Équipe", name, self.teams, where))
        return None

    def _venue(self, name: Any, where: str, venues: list[str]) -> str | None:
        if isinstance(name, str) and name in venues:
            return name
        message = f"Lieu inconnu « {name} » dans {where}."
        suggestion = closest(str(name), venues)
        if suggestion is not None:
            message += f" Vouliez-vous dire « {suggestion} » ?"
        else:
            message += " Lieux connus : " + ", ".join(f"« {v} »" for v in venues) + "."
        self.error(message)
        return None

    def _date(self, value: Any, where: str, must_be_listed: bool = True) -> dt.date | None:
        if isinstance(value, dt.date):
            self.error(
                f"Date « {value.isoformat()} » dans {where} : utilisez le format JJ/MM/AAAA "
                f"(par exemple « {format_date(value)} »)."
            )
            return None
        if not isinstance(value, str) or not _DATE_RE.match(value.strip()):
            self.error(f"Date mal formée « {value} » dans {where} : format attendu JJ/MM/AAAA.")
            return None
        try:
            date = dt.datetime.strptime(value.strip(), DATE_FORMAT).date()
        except ValueError:
            self.error(f"Date inexistante « {value} » dans {where}.")
            return None
        if must_be_listed and self.dates and date not in self.dates:
            self.error(f"La date « {value} » ({where}) ne fait pas partie des dates de la saison.")
            return None
        return date

    def _list(self, value: Any, where: str) -> list:
        if value is None:
            return []
        if not isinstance(value, list):
            self.error(f"« {where} » doit être une liste.")
            return []
        return value

    # -- sections --------------------------------------------------------------

    def _parse_teams(self, value: Any) -> list[str]:
        teams: list[str] = []
        for item in self._list(value, "equipes"):
            if not isinstance(item, str) or not item.strip():
                self.error(f"Nom d'équipe invalide dans « equipes » : « {item} ».")
            elif item in teams:
                self.error(f"Équipe « {item} » déclarée deux fois dans « equipes ».")
            else:
                teams.append(item)
        if len(teams) == 1:
            self.error("Il faut au moins deux équipes dans « equipes ».")
        return teams

    def _parse_team_list(self, value: Any, section: str) -> list[str]:
        teams = []
        for name in self._list(value, section):
            team = self._team(name, f"« {section} »")
            if team is not None and team not in teams:
                teams.append(team)
        return teams

    def _default_capacity(self, params: Any) -> int:
        raw = params.get("matchs_par_date", 1) if isinstance(params, Mapping) else 1
        return raw if _is_count(raw) and raw >= 1 else 1

    def _parse_dates(self, value: Any, section: str, default: int) -> dict[dt.date, int]:
        """Dates of a section, each with its capacity: « 16/12/2026 » or « 16/12/2026: 2 »."""
        dates: dict[dt.date, int] = {}
        for item in self._list(value, section):
            capacity = default
            if isinstance(item, Mapping) and len(item) == 1:
                ((item, capacity),) = item.items()
                if not _is_count(capacity) or capacity < 1:
                    self.error(
                        f"Nombre de matchs du {item} dans « {section} » : il faut un entier "
                        f"strictement positif (reçu « {capacity} »)."
                    )
                    capacity = default
            date = self._date(item, f"« {section} »", must_be_listed=False)
            if date is None:
                continue
            if date in dates:
                self.error(f"Date « {item} » présente deux fois dans « {section} ».")
            else:
                dates[date] = capacity
        return dates

    def _parse_load(self, value: Any, key: str) -> Load | None:
        where = f"« parametres › {key} »"
        if not isinstance(value, Mapping):
            self.error(f"{where} doit contenir « maximum » et « jours ».")
            return None
        self._check_keys(value, _LOAD_KEYS, where)
        numbers = []
        for sub in _LOAD_KEYS:
            raw = value.get(sub)
            if not _is_count(raw) or raw < 1:
                self.error(
                    f"« parametres › {key} › {sub} » doit être un entier ≥ 1 (reçu « {raw} »)."
                )
                return None
            numbers.append(raw)
        return Load(*numbers)

    def _parse_parameters(
        self,
        value: Any,
        mandatory: dict[dt.date, int],
        reserve: dict[dt.date, int],
        bonus: list[str],
    ) -> dict[str, Any]:
        if value is None:
            return {}
        if not isinstance(value, Mapping):
            self.error("« parametres » doit être un dictionnaire.")
            return {}
        self._check_keys(value, _PARAMETER_KEYS, "« parametres »")
        value = dict(value)
        helps_key = "aides_par_equipe"
        if "organisations_par_equipe" in value:
            if "aides_par_equipe" in value:
                self.error(
                    "« parametres » : « organisations_par_equipe » et « aides_par_equipe » "
                    "sont le même paramètre ; gardez seulement « aides_par_equipe »."
                )
                return {}
            self.warnings.append(
                "« organisations_par_equipe » est l'ancien nom de « aides_par_equipe » : "
                "il reste accepté, mais renommez-le."
            )
            value["aides_par_equipe"] = value.pop("organisations_par_equipe")
            helps_key = "organisations_par_equipe"  # the name to quote in messages

        params: dict[str, Any] = {}
        size_ok = True  # a wrong size would only add errors about the wrong model
        if "equipes_par_match" in value:
            size = value["equipes_par_match"]
            if not _is_count(size) or size not in (2, 3):
                size_ok = self.size_ok = False
                self.error(f"« parametres › equipes_par_match » vaut 2 ou 3 (reçu « {size} »).")
            else:
                params["equipes_par_match"] = size
        if params.get("equipes_par_match") == 3:
            if value.get("aides_par_equipe", 0) != 0:
                self.error(
                    "Avec trois équipes par match, il n'y a pas d'équipe aide : retirez "
                    f"« {helps_key} »."
                )
            value["aides_par_equipe"] = 0
        for key in ("matchs_par_equipe", "matchs_par_date", "aides_par_equipe"):
            raw = value.get(key, 1 if key == "matchs_par_date" else None)
            if raw is None:
                if key == "matchs_par_equipe":
                    self.error(f"Paramètre obligatoire manquant : « parametres › {key} ».")
                continue
            written = helps_key if key == "aides_par_equipe" else key
            least = 1 if key == "matchs_par_equipe" else 0
            if not _is_count(raw) or raw < least:
                kind = "un entier ≥ 1" if least else "un entier positif"
                self.error(f"« parametres › {written} » doit être {kind} (reçu « {raw} »).")
                continue
            params[key] = raw
        if params.get("matchs_par_date", 1) < 1:
            self.error("« parametres › matchs_par_date » doit valoir au moins 1.")

        if "plafond_ecart_matchs" in value:
            cap = value["plafond_ecart_matchs"]
            if not _is_count(cap) or cap < 1:
                self.error(
                    "« parametres › plafond_ecart_matchs » doit être un entier strictement "
                    f"positif (reçu « {cap} »)."
                )
            else:
                params["plafond_ecart_matchs"] = cap

        has_helpers = params.get("aides_par_equipe") != 0
        for key in ("charge_matchs", "charge_engagements"):
            if key in value:
                load = self._parse_load(value[key], key)
                if load is not None:
                    params[key] = load
            elif key == "charge_matchs" or (has_helpers and size_ok):
                self.error(f"Paramètre obligatoire manquant : « parametres › {key} ».")

        if (
            size_ok
            and len(self.teams) >= 2
            and (mandatory or reserve)
            and "matchs_par_equipe" in params
        ):
            self._check_consistency(params, mandatory, reserve, bonus)
        return params

    def _check_consistency(
        self,
        params: dict[str, Any],
        mandatory: dict[dt.date, int],
        reserve: dict[dt.date, int],
        bonus: list[str],
    ) -> None:
        n, m = len(self.teams), params["matchs_par_equipe"]
        q = params.get("equipes_par_match", 2)
        helps = params.get("aides_par_equipe")
        has_helpers = helps != 0
        places = n * m
        all_dates = {**mandatory, **reserve}
        full, total = q * sum(mandatory.values()), q * sum(all_dates.values())

        short: dict[int, list[dt.date]] = {}
        for date, capacity in sorted(all_dates.items()):
            if n < q * capacity + has_helpers:
                short.setdefault(capacity, []).append(date)
        for capacity, dates in sorted(short.items()):
            needed = q * capacity + has_helpers
            when = (
                f"Le {format_date(dates[0])}"
                if len(dates) == 1
                else f"Aux {len(dates)} dates à {capacity} match(s)"
            )
            self.error(
                f"{when} : {capacity} match(s) demandent au moins {needed} équipes"
                f"{' avec une équipe aide' if has_helpers else ''}, il y en a {n}."
            )
        if short:
            return

        if total < places:
            self.error(
                f"Paramètres incohérents : {n} équipes × {m} matchs = {places} places, mais "
                f"les dates n'en offrent que {total}."
            )
            return
        if q == 2 and places % 2 and not bonus:
            self.error(
                f"Le total de {n} équipes × {m} matchs = {places} places est impair : aucun "
                "ensemble de matchs ne le remplit. Ajoutez au moins une équipe à « bonus »."
            )
            return
        missing = -places % q
        if q == 3 and missing > len(bonus):
            self.error(
                f"{n} équipes × {m} matchs = {places} places, pas un multiple de 3 : il faut "
                f"au moins {missing} équipe{'s' if missing > 1 else ''} bonus, il y en a "
                f"{len(bonus)}."
            )
            return
        if full > places + len(bonus):
            hint = (
                "Déclarez les dates qui peuvent rester vides dans « dates_de_reserve »."
                if not reserve
                else "Déplacez des dates dans « dates_de_reserve »."
            )
            self.error(
                f"Paramètres incohérents : {n} équipes × {m} matchs = {places} places, mais "
                f"les dates obligatoires en demandent {full}. {hint}"
            )
            return

        if helps is None:
            if not reserve and len(mandatory) % n == 0:
                params["aides_par_equipe"] = len(mandatory) // n
            return
        if helps == 0:
            return
        if not reserve:
            if helps * n != len(mandatory):
                self.error(
                    f"Paramètres incohérents : {n} équipes × {helps} aides = {helps * n}, "
                    f"mais il y a {len(mandatory)} dates à aider."
                )
            return
        played = helps * n
        if not len(mandatory) <= played <= len(all_dates):
            self.error(
                f"Paramètres incohérents : {n} équipes × {helps} aides = {played} dates "
                f"jouées, mais il en faut entre {len(mandatory)} et {len(all_dates)}."
            )
            return
        reach = match_count_range(
            n, m, len(bonus), list(mandatory.values()), list(reserve.values()), played, q
        )
        if reach is None:
            self.error(
                f"Paramètres incohérents : {n} équipes × {helps} aides = {played} dates "
                f"jouées, qui ne peuvent pas porter les {-(-places // q)} à "
                f"{(places + len(bonus)) // q} matchs à placer ({places} places, "
                f"{len(bonus)} équipe(s) bonus)."
            )
        elif bonus and reach[0] == reach[1]:
            self.warnings.append(
                f"« aides_par_equipe » fixe le nombre de dates jouées à {played} : il y "
                f"aura exactement {q * reach[0] - places} participation(s) bonus."
            )

    def _parse_by_date(self, value: Any, section: str) -> set[tuple[str, dt.date]]:
        result: set[tuple[str, dt.date]] = set()
        if value is None:
            return result
        if not isinstance(value, Mapping):
            self.error(f"« {section} » doit associer des dates à des listes d'équipes.")
            return result
        for raw_date, names in value.items():
            where = f"« {section} › {raw_date} »"
            date = self._date(raw_date, where)
            if names in (None, []):
                self.warnings.append(f"{where} est vide : ignoré.")
                continue
            if isinstance(names, str):
                names = [names]
            for name in self._list(names, f"{section} › {raw_date}"):
                team = self._team(name, where)
                if team is not None and date is not None:
                    result.add((team, date))
        return result

    def _parse_teams_pair(self, value: Any, where: str) -> tuple[str, str] | None:
        if not isinstance(value, list) or len(value) != 2:
            self.error(
                f"{where} : il faut exactement deux équipes, par exemple [Équipe A, Équipe B]."
            )
            return None
        a, b = self._team(value[0], where), self._team(value[1], where)
        if a is None or b is None:
            return None
        if a == b:
            self.error(f"{where} : une équipe ne peut pas s'affronter elle-même (« {a} »).")
            return None
        return a, b

    def _parse_teams_trio(self, value: Any, where: str) -> tuple[str, ...] | None:
        """The three teams of a fixed match in a three-team season (ADR 005)."""
        if not isinstance(value, list) or len(value) != 3:
            self.error(
                f"{where} : il faut exactement trois équipes, par exemple "
                "[Équipe A, Équipe B, Équipe C]."
            )
            return None
        teams = [self._team(name, where) for name in value]
        if any(team is None for team in teams):
            return None
        for team in dict.fromkeys(teams):
            if teams.count(team) > 1:
                self.error(f"{where} : « {team} » figure deux fois dans ce match.")
                return None
        return tuple(teams)

    def _parse_pairs(self, value: Any, section: str) -> list[tuple[str, str]]:
        pairs = []
        for i, item in enumerate(self._list(value, section), start=1):
            pair = self._parse_teams_pair(item, f"« {section} » (n° {i})")
            if pair is not None:
                pairs.append(pair)
        return pairs

    def _parse_fixed(
        self, value: Any, capacities: dict[dt.date, int], params: dict[str, Any]
    ) -> list[FixedMatch]:
        fixed: list[FixedMatch] = []
        has_helpers = params.get("aides_par_equipe") != 0
        three = params.get("equipes_par_match") == 3
        if not self.size_ok:
            return fixed  # their number of teams cannot be judged
        warned = False
        for i, item in enumerate(self._list(value, "matchs_fixes"), start=1):
            where = f"« matchs_fixes » (n° {i})"
            if not isinstance(item, Mapping):
                self.error(f"{where} : attendu « date », « equipes » et éventuellement « aide ».")
                continue
            self._check_keys(item, _FIXED_MATCH_KEYS, where)
            if "date" not in item or "equipes" not in item:
                self.error(f"{where} : « date » et « equipes » sont obligatoires.")
                continue
            if "aide" in item and "organisatrice" in item:
                self.error(
                    f"{where} : « organisatrice » est l'ancien nom de « aide », pas les deux."
                )
                continue
            raw_helper = item.get("aide", item.get("organisatrice"))
            if raw_helper is None and ("aide" in item or "organisatrice" in item):
                self.warnings.append(f"{where} : « aide » est vide, aucune aide n'est fixée.")
            if "organisatrice" in item and not warned:
                warned = True
                self.warnings.append(
                    "« organisatrice » (matchs_fixes) est l'ancien nom de « aide » : il reste "
                    "accepté, mais renommez-le."
                )
            date = self._date(item["date"], where)
            if three:
                pair = self._parse_teams_trio(item["equipes"], where)
            else:
                pair = self._parse_teams_pair(item["equipes"], where)
            helper = None
            if raw_helper is not None:
                if three:
                    self.error(f"{where} : « aide » impossible avec trois équipes par match.")
                    continue
                if not has_helpers:
                    self.error(
                        f"{where} : « aide » impossible, la ligue n'a pas d'équipe aide "
                        "(« aides_par_equipe: 0 »)."
                    )
                    continue
                helper = self._team(raw_helper, where)
                if pair is not None and helper in pair:
                    self.error(f"{where} : l'équipe aide « {helper} » ne peut pas jouer ce match.")
            if date is not None and pair is not None:
                fixed.append(FixedMatch(date, pair, helper))

        for i, match in enumerate(fixed):
            for other in fixed[i + 1 :]:
                if set(match.teams) == set(other.teams):
                    self.error(
                        f"Le match {' – '.join(match.teams)} est fixé deux fois "
                        f"({format_date(match.date)} et {format_date(other.date)})."
                    )
                elif match.date == other.date and set(match.teams) & set(other.teams):
                    self.error(
                        f"Deux matchs fixés incompatibles le {format_date(match.date)} : "
                        "une équipe joue deux fois."
                    )
                elif (
                    match.date == other.date
                    and match.helper
                    and other.helper
                    and match.helper != other.helper
                ):
                    self.error(
                        f"Deux équipes aides différentes fixées le {format_date(match.date)}."
                    )
        per_date: dict[dt.date, int] = {}
        for match in fixed:
            per_date[match.date] = per_date.get(match.date, 0) + 1
        for date, count in sorted(per_date.items()):
            if count > capacities.get(date, 1):
                self.error(
                    f"{count} matchs fixés le {format_date(date)}, mais cette date n'en "
                    f"accueille que {capacities.get(date, 1)}."
                )
        return fixed

    def _parse_objectives(self, value: Any, pairs_can_repeat: bool = False) -> tuple[str, ...]:
        if value is None:
            return DEFAULT_OBJECTIVES
        objectives: list[str] = []
        for name in self._list(value, "objectifs"):
            if name not in DEFAULT_OBJECTIVES:
                message = f"Objectif inconnu « {name} » dans « objectifs »."
                suggestion = closest(str(name), list(DEFAULT_OBJECTIVES))
                if suggestion:
                    message += f" Vouliez-vous dire « {suggestion} » ?"
                else:
                    message += " Objectifs possibles : " + ", ".join(DEFAULT_OBJECTIVES) + "."
                self.error(message)
            elif name in objectives:
                self.error(f"« {name} » apparaît deux fois dans « objectifs ».")
            else:
                objectives.append(name)
        if pairs_can_repeat and "varier_adversaires" not in objectives:
            self.warnings.append(
                "« varier_adversaires » n'est pas dans « objectifs » : des paires peuvent se "
                "retrouver dans plusieurs matchs sans frein (le même trio, jamais)."
            )
        return tuple(objectives)

    def _parse_venues(self, value: Any) -> tuple[str, dict[dt.date, str]]:
        if value is None:
            return DEFAULT_VENUE, {}
        if not isinstance(value, Mapping):
            self.error("« lieux » doit contenir « par_defaut » et/ou « dates ».")
            return DEFAULT_VENUE, {}
        self._check_keys(value, _VENUE_KEYS, "« lieux »")
        default = value.get("par_defaut", DEFAULT_VENUE)
        if not isinstance(default, str) or not default.strip():
            self.error(f"« lieux › par_defaut » doit être un nom de lieu (reçu « {default} »).")
            default = DEFAULT_VENUE
        by_date: dict[dt.date, str] = {}
        dates = value.get("dates") or {}
        if not isinstance(dates, Mapping):
            self.error("« lieux › dates » doit associer des dates à des lieux.")
            return default, by_date
        for raw_date, venue in dates.items():
            where = f"« lieux › dates › {raw_date} »"
            date = self._date(raw_date, where)
            if not isinstance(venue, str) or not venue.strip():
                self.error(f"{where} : nom de lieu invalide « {venue} ».")
            elif date is not None:
                by_date[date] = venue
        return default, by_date

    def _parse_by_venue(self, value: Any, section: str, venues: list[str]) -> set[tuple[str, str]]:
        """« Salle B: [D, E] » gives {(D, Salle B), (E, Salle B)}."""
        result: set[tuple[str, str]] = set()
        if value is None:
            return result
        if not isinstance(value, Mapping):
            self.error(f"« {section} » doit associer des lieux à des listes d'équipes.")
            return result
        for raw_venue, names in value.items():
            venue = self._venue(raw_venue, f"« {section} »", venues)
            if names in (None, []):
                self.warnings.append(f"« {section} › {raw_venue} » est vide : ignoré.")
                continue
            if isinstance(names, str):
                names = [names]
            for name in self._list(names, f"{section} › {raw_venue}"):
                team = self._team(name, f"« {section} › {raw_venue} »")
                if team is not None and venue is not None:
                    result.add((team, venue))
        return result

    def _parse_previous(self, value: Any) -> set[frozenset[str]]:
        if value is None:
            return set()
        if not isinstance(value, str) or not value.strip():
            self.error("« saison_precedente » doit être le chemin d'un fichier CSV.")
            return set()
        path = self.base / value
        try:
            text = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            self.error(
                f"Saison précédente illisible ({path}) : enregistrez le CSV en UTF-8 "
                "(dans Excel : « CSV UTF-8 »)."
            )
            return set()
        except OSError:
            self.error(f"Saison précédente introuvable : {path}")
            return set()
        rows, problem = read_previous_csv(text, value)
        if problem:
            self.error(problem)
            return set()
        pairs, warnings = previous_pairs(rows, self.teams)
        self.warnings += warnings
        return pairs


def read_previous_csv(text: str, label: str) -> tuple[list[tuple[str, ...]], str | None]:
    """The teams of each match of a previous season's CSV, or why it is unreadable:
    (Équipe 1, Équipe 2), and Équipe 3 when the line has one (ADR 005).

    Accepts the files this tool writes, provisional ones included, and Excel's
    ``sep=`` line. ``label`` names the file in the message.
    """
    lines = [line for line in text.lstrip("\ufeff").splitlines() if line.strip()]
    if lines and lines[0].lower().startswith("sep="):  # Excel's separator hint line
        lines = lines[1:]
    if lines and lines[0].startswith(PROVISIONAL_LINE_START):
        lines = lines[1:]
    header = lines[0] if lines else ""
    if ";" not in header and "," in header:
        return [], (
            f"Saison précédente ({label}) : mauvais séparateur, les colonnes doivent être "
            "séparées par des points-virgules (« ; »)."
        )
    fields = [f.strip() for f in header.split(";")]
    if "Équipe 1" not in fields or "Équipe 2" not in fields:
        return [], (
            f"Saison précédente ({label}) : colonnes « Équipe 1 » et « Équipe 2 » introuvables."
        )
    reader = csv.DictReader(io.StringIO("\n".join(lines)), delimiter=";", restkey="_en_trop")
    rows = []
    for row in reader:
        teams = tuple((row.get(key) or "").strip() for key in ("Équipe 1", "Équipe 2"))
        third = (row.get("Équipe 3") or "").strip()
        rows.append((*teams, third) if third else teams)
    return rows, None


def previous_pairs(
    rows: list[tuple[str, ...]] | list[list[str]], teams: list[str] | tuple[str, ...]
) -> tuple[set[frozenset[str]], list[str]]:
    """The pairs of known teams among ``rows``, and a warning per unknown team.

    A row is a match of two or three teams: it gives each of its pairs (ADR 005), the
    same rule as ``lireAffiches`` in the page.
    """
    pairs: set[frozenset[str]] = set()
    unknown: list[str] = []
    for row in rows:
        names = [str(name).strip() for name in row if str(name).strip()]
        for name in names:
            if name not in teams and name not in unknown:
                unknown.append(name)
        for a, b in itertools.combinations(names, 2):
            if a in teams and b in teams and a != b:
                pairs.add(frozenset((a, b)))
    warnings = []
    for name in unknown:
        message = f"Saison précédente : équipe inconnue « {name} », ses rencontres sont ignorées."
        suggestion = closest(name, list(teams))
        if suggestion:
            message += f" Vouliez-vous dire « {suggestion} » ?"
        warnings.append(message)
    return pairs, warnings


def _with_pairs(
    season: Season, forbidden: list[tuple[str, str]], required: list[tuple[str, str]]
) -> Season:
    """Store forbidden pairs, required pairs and fixed-match teams in canonical order."""
    fixed = tuple(
        FixedMatch(m.date, tuple(sorted(m.teams, key=season.teams.index)), m.helper)
        for m in season.fixed_matches
    )
    return replace(
        season,
        forbidden_pairs=frozenset(season.pair(a, b) for a, b in forbidden),
        required_pairs=frozenset(season.pair(a, b) for a, b in required),
        fixed_matches=fixed,
    )
