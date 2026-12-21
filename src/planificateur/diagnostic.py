"""Explain why no schedule exists, and what to drop to get one.

Three levels, from the most precise to the most general:

1. quick checks that need no solver (a date without enough available teams…);
2. relaxation: local constraints (unavailability, forced presence, forbidden or
   required pair, fixed match, home-team rule of a date) may be dropped, and the
   solver drops as few as possible. Other sets of the same size are then searched,
   to offer alternatives;
3. if nothing local helps, the season parameters themselves are too strict:
   the load limits are loosened one step at a time.
"""

import itertools
import math
from dataclasses import dataclass, field, replace

from planificateur import solveur
from planificateur.config import Load, Season, format_date
from planificateur.lineaire import total
from planificateur.resolution import Options, Progress, Result, is_feasible, solve
from planificateur.solveur import SoftConstraint


@dataclass
class Diagnosis:
    checks: list[str] = field(default_factory=list)
    # Each option is a list of local constraints whose removal makes the season feasible;
    # minimal when ``proven``, otherwise the smallest found in the time limit.
    options: list[list[SoftConstraint]] = field(default_factory=list)
    proven: bool = True
    structural: list[str] = field(default_factory=list)
    structural_unknown: bool = False  # some loosened limit got no answer in time
    fallback: Result | None = None  # best schedule once the first option is applied
    unknown: bool = False  # the time limit was reached before any answer


def _least_matches(season: Season) -> dict:
    """Fewest matches each date must hold: its capacity when mandatory; for a reserve date,
    what the other dates cannot hold."""
    needed = (season.matches_range() or (-(-season.places // season.match_size), 0))[0]
    full = sum(season.matches_on(d) for d in season.dates)
    return {
        date: season.matches_on(date)
        if date not in season.reserve
        else max(0, needed - (full - season.matches_on(date)))
        for date in season.dates
    }


def quick_checks(season: Season) -> list[str]:
    """Contradictions that are certain and can be found without the solver."""
    problems = []
    unavailable = season.unavailable
    helpers = season.has_helpers
    least = _least_matches(season)
    m = season.matches_per_team
    q = season.match_size
    per_match = "deux par match" if q == 2 else "trois par match"

    def available(team, date):
        return (team, date) not in unavailable

    def teams_needed(date) -> int:
        return q * least[date] + (helpers and least[date] > 0)

    for date in season.dates:
        free = [t for t in season.teams if available(t, date)]
        needed = teams_needed(date)
        if len(free) < needed:
            why = f"{per_match} et une équipe aide" if helpers else per_match
            problems.append(
                f"Le {format_date(date)}, seules {len(free)} équipes sont disponibles ; "
                f"il en faut {needed} ({why})."
            )
        forced = [t for t, d in season.forced if d == date]
        if len(forced) > q * season.matches_on(date):
            problems.append(
                f"Le {format_date(date)}, {len(forced)} équipes doivent jouer, "
                f"mais il n'y a que {q * season.matches_on(date)} places."
            )
        venue = season.venue(date)
        home = season.home_teams.get(venue)
        if home and (venue, date) not in season.home_exempt:
            free_home = [t for t in home if available(t, date)]
            if len(free_home) < least[date]:
                problems.append(
                    f"Le {format_date(date)} ({venue}), {len(free_home)} équipe(s) du lieu "
                    f"disponible(s) parmi {', '.join(sorted(home))}, pour {least[date]} "
                    "match(s) : il en faut une par match."
                )

    problems += _home_once_checks(season, available)

    low_helps = season.helps_bounds()[0] if helpers else 0
    engagements = m + low_helps
    what = "matchs et aides" if helpers else "matchs"
    for team in season.teams:
        free = [d for d in season.dates if available(team, d)]
        if len(free) < engagements:
            problems.append(
                f"{team} n'est disponible qu'à {len(free)} dates, mais a "
                f"{engagements} engagements ({what})."
            )
        forced = sorted(d for t, d in season.forced if t == team)
        most = m + (team in season.bonus)
        if len(forced) > most:
            problems.append(f"{team} doit jouer à {len(forced)} dates, plus que ses {most} matchs.")
        for date in forced:
            if not available(team, date):
                problems.append(
                    f"{team} doit jouer le {format_date(date)}, mais y est indisponible."
                )

    for fixed in season.fixed_matches:
        when = format_date(fixed.date)
        match = " – ".join(fixed.teams)
        for team in (*fixed.teams, fixed.helper):
            if team and not available(team, fixed.date):
                problems.append(f"Match fixé le {when} : {team} est indisponible ce jour-là.")
        inside = [season.pair(a, b) for a, b in itertools.combinations(fixed.teams, 2)]
        for a, b in inside:
            if (a, b) not in season.forbidden_pairs:
                continue
            if q == 2:
                problems.append(f"Le match fixé {match} ({when}) est une rencontre interdite.")
            else:
                problems.append(
                    f"Le match fixé {match} ({when}) contient la rencontre interdite {a} – {b}."
                )
        for team, date in season.forced:
            if date == fixed.date and season.matches_on(date) == 1 and team not in fixed.teams:
                problems.append(
                    f"{team} doit jouer le {when}, mais le match fixé ce jour-là est {match}."
                )

    for a, b in sorted(season.required_pairs & season.forbidden_pairs):
        if season.match_size == 2:
            problems.append(f"{a} et {b} doivent s'affronter, mais cette rencontre est interdite.")
        else:
            problems.append(f"{a} et {b} doivent jouer dans un même match, mais c'est interdit.")
    for team in season.teams:
        required = [p for p in season.required_pairs if team in p]
        most = m + (team in season.bonus)
        if q == 2 and len(required) > most:
            problems.append(
                f"{team} a {len(required)} rencontres imposées, plus que ses {most} matchs."
            )
        elif q > 2 and len(required) > (q - 1) * most:
            # A match covers q − 1 pairs of the team (ADR 005).
            problems.append(
                f"{team} a {len(required)} rencontres imposées, plus que ses {most} matchs à "
                f"trois équipes n'en couvrent ({(q - 1) * most})."
            )

    if season.engagement_load is not None:
        problems += _window_checks(season, season.engagement_load, teams_needed, "engagements")
    problems += _window_checks(season, season.match_load, lambda d: q * least[d], "matchs")
    return problems


def _window_checks(season: Season, load: Load, places, what: str) -> list[str]:
    """Dates packed in fewer than ``load.days`` days need more places than the teams can give."""
    problems, reported = [], []
    dates = season.dates
    for i, start in enumerate(dates):
        window = [d for d in dates[i:] if (d - start).days < load.days]
        if len(window) < 2 or any(set(window) <= set(r) for r in reported):
            continue
        needed = sum(places(d) for d in window)
        capacity = sum(
            min(load.maximum, sum((team, d) not in season.unavailable for d in window))
            for team in season.teams
        )
        if needed > capacity:
            reported.append(window)
            problems.append(
                f"Les {len(window)} dates du {format_date(window[0])} au {format_date(window[-1])} "
                f"(moins de {load.days} jours) demandent {needed} {what}, mais les équipes ne peuvent "
                f"en assurer que {capacity} (au plus {load.maximum} chacune sur {load.days} jours, "
                "compte tenu des indisponibilités)."
            )
    return problems


def _home_once_checks(season: Season, available) -> list[str]:
    """ADR 006: certain contradictions of matchs_dans_le_lieu."""
    problems = []
    couples = season.home_once_couples()
    for team, venue in couples:
        dates = season.venue_dates_of(venue)
        must = f"{team} doit jouer au moins un match à {venue}, mais"
        if not dates:
            problems.append(f"{must} aucune date n'y a lieu.")
        elif not any(available(team, date) for date in dates):
            listed = ", ".join(format_date(date) for date in dates)
            problems.append(f"{must} y est indisponible à toutes les dates ({listed}).")
    for team in season.teams:
        venues = [v for t, v in couples if t == team]
        most = season.matches_per_team + (team in season.bonus)
        if len(venues) > most:
            problems.append(
                f"{team} doit jouer dans {len(venues)} lieux, mais joue au plus {most} matchs."
            )
    for venue in dict.fromkeys(v for _, v in couples):
        teams = [t for t, v in couples if v == venue]
        places = season.match_size * sum(season.matches_on(d) for d in season.venue_dates_of(venue))
        if places and len(teams) > places:
            problems.append(
                f"{venue} n'a que {places} places, mais {len(teams)} équipes doivent y jouer."
            )
    return problems


def without(season: Season, dropped: list[SoftConstraint]) -> Season:
    """The season without the given local constraints."""
    keys = {s.key for s in dropped}
    return replace(
        season,
        unavailable=frozenset(x for x in season.unavailable if ("indisponibilite", x) not in keys),
        forced=frozenset(x for x in season.forced if ("presence", x) not in keys),
        forbidden_pairs=frozenset(
            x for x in season.forbidden_pairs if ("rencontre_interdite", x) not in keys
        ),
        required_pairs=frozenset(
            x for x in season.required_pairs if ("rencontre_imposee", x) not in keys
        ),
        fixed_matches=tuple(x for x in season.fixed_matches if ("match_fixe", x) not in keys),
        home_exempt=season.home_exempt
        | frozenset(item for kind, item in keys if kind == "equipe_du_lieu"),
        home_once_exempt=season.home_once_exempt
        | frozenset(item for kind, item in keys if kind == "match_dans_le_lieu"),
    )


@dataclass
class Relaxations:
    options: list[list[SoftConstraint]]
    proven: bool  # the size of the options is proven minimal


def minimal_relaxations(
    season: Season, options: Options, max_options: int = 3
) -> Relaxations | None:
    """Smallest sets of local constraints to drop, best first.

    No option if dropping all of them is not enough, None if the time limit was reached
    before any answer.
    """
    model = solveur.build(season, options.solver, relax_local=True)
    if not model.soft:
        return Relaxations([], proven=True)
    dropped_count = total(1 - model.kept[s.key] for s in model.soft)
    outcome = model.optimize(dropped_count, False, options)
    if outcome.status == "inconnu":
        return None
    if not outcome.found:
        return Relaxations([], proven=True)
    size = round(outcome.value)
    model.add(dropped_count, size, size)

    results = []
    while True:
        dropped = model.dropped()
        results.append(dropped)
        if len(results) >= max_options:
            break
        # Look for another set of the same size: keep at least one of these constraints.
        model.add(total(model.kept[s.key] for s in dropped), 1, math.inf)
        if not model.optimize(None, True, options).found:
            break
    return Relaxations(results, proven=outcome.status == "optimal")


def _structural(season: Season, options: Options) -> tuple[list[str], bool]:
    """Which loosened load limit would make the season feasible (local constraints
    ignored), and whether some attempt got no answer in the time limit."""
    bare = without(season, solveur.local_constraints(season))
    findings, unknown = [], False
    for attribute, label in (
        ("engagement_load", "charge_engagements"),
        ("match_load", "charge_matchs"),
    ):
        load: Load | None = getattr(season, attribute)
        if load is None:
            continue
        for extra in (1, 2, 3):
            looser = replace(bare, **{attribute: Load(load.maximum + extra, load.days)})
            feasible = is_feasible(looser, options)
            if feasible is None:
                unknown = True
            if feasible:
                findings.append(
                    f"Possible avec « {label} › maximum » = {load.maximum + extra} "
                    f"au lieu de {load.maximum} (sur {load.days} jours)."
                )
                break
    return findings, unknown


def diagnose(
    season: Season, options: Options | None = None, on_progress: Progress | None = None
) -> Diagnosis:
    """``on_progress`` follows the solving of the provisional schedule."""
    options = options or Options()
    diagnosis = Diagnosis(checks=quick_checks(season))
    relaxations = minimal_relaxations(season, options)
    if relaxations is None:
        diagnosis.unknown = True
        return diagnosis
    diagnosis.options, diagnosis.proven = relaxations.options, relaxations.proven
    if diagnosis.options:
        diagnosis.fallback = solve(without(season, diagnosis.options[0]), options, on_progress)
    else:
        diagnosis.structural, diagnosis.structural_unknown = _structural(season, options)
    return diagnosis


def report(diagnosis: Diagnosis) -> str:
    lines = ["Aucun calendrier ne respecte toutes les contraintes.", ""]
    if diagnosis.checks:
        lines.append("Problèmes détectés :")
        lines += [f"  - {c}" for c in diagnosis.checks]
        lines.append("")
    if diagnosis.options:
        size = len(diagnosis.options[0])
        noun = "contrainte" if size == 1 else "contraintes"
        how_many = f"{size} {noun}" if diagnosis.proven else f"au plus {size} {noun}"
        lines.append(
            f"Il suffit d'ignorer {how_many}. "
            + ("Une possibilité :" if len(diagnosis.options) == 1 else "Possibilités :")
        )
        for i, option in enumerate(diagnosis.options, start=1):
            lines.append(f"  {i}. " + " ; ".join(s.description for s in option))
        lines.append("")
        if diagnosis.fallback and diagnosis.fallback.found:
            lines.append("Un calendrier provisoire est proposé avec la possibilité 1.")
    elif diagnosis.unknown:
        lines.append(
            "Le temps imparti n'a pas suffi pour trouver les contraintes en cause. "
            "Réessayez avec un --temps-max plus grand."
        )
    else:
        lines.append(
            "Même en ignorant toutes les indisponibilités, présences imposées, rencontres "
            "interdites ou imposées, matchs fixés et règles d'équipes du lieu, aucun "
            "calendrier n'existe : les paramètres de la saison sont trop contraignants "
            "(nombre de dates, matchs par date, dates de réserve, équipes bonus, aides "
            "par équipe ou charges)."
        )
        lines += [f"  - {s}" for s in diagnosis.structural]
        if diagnosis.structural_unknown:
            lines.append(
                "  - Certaines charges assouplies n'ont pas pu être testées dans le temps "
                "imparti : réessayez avec un --temps-max plus grand."
            )
    return "\n".join(lines)
