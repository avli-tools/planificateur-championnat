"""Independent checker: verifies a schedule against a season without using the solver.

It only relies on the configuration and the list of fixtures, so it can catch
modelling mistakes in ``modele.py`` and check a schedule edited by hand. It also
measures every objective (``score``): the values shown to the user always come
from here, never from the solver (ADR 001).
"""

import datetime as dt
import itertools
from collections import Counter, defaultdict
from dataclasses import dataclass

from planificateur.calendrier import Fixture
from planificateur.config import Load, Season, format_date


@dataclass(frozen=True)
class TeamSummary:
    team: str
    matches: list[dt.date]
    helped: list[dt.date]
    engagement_gap: int | None  # smallest gap between two engagements, in days
    match_gap: int | None  # raw, not capped
    regularity: float  # distance in days from the ideal position of each match

    @property
    def engagements(self) -> list[dt.date]:
        return sorted(set(self.matches) | set(self.helped))


@dataclass(frozen=True)
class Summary:
    teams: list[TeamSummary]

    @property
    def engagement_gap(self) -> int | None:
        return min(
            (t.engagement_gap for t in self.teams if t.engagement_gap is not None), default=None
        )

    @property
    def match_gap(self) -> int | None:
        return min((t.match_gap for t in self.teams if t.match_gap is not None), default=None)

    @property
    def regularity(self) -> float:
        return sum(t.regularity for t in self.teams)


def _smallest_gap(dates: list[dt.date]) -> int | None:
    return min(((b - a).days for a, b in itertools.pairwise(sorted(dates))), default=None)


def _load_violations(dates: list[dt.date], load: Load) -> list[list[dt.date]]:
    """Groups of ``maximum + 1`` events within fewer than ``days`` days."""
    dates = sorted(dates)
    size = load.maximum + 1
    return [
        dates[i : i + size]
        for i in range(len(dates) - size + 1)
        if (dates[i + size - 1] - dates[i]).days < load.days
    ]


def regularity(season: Season, played: list[dt.date]) -> float:
    """Distance from the ideal positions: k·L/(m+1) for the first m matches, L for a bonus one."""
    start, length, m = season.dates[0], season.length_days, season.matches_per_team
    total = 0.0
    for k, date in enumerate(sorted(played), start=1):
        ideal = k * length / (m + 1) if k <= m else length
        total += abs((date - start).days - ideal)
    return total


def summarize(season: Season, fixtures: list[Fixture]) -> Summary:
    matches, helped = defaultdict(set), defaultdict(set)
    for f in fixtures:
        for team in f.teams:
            matches[team].add(f.date)
        if f.helper is not None:
            helped[f.helper].add(f.date)

    teams = []
    for team in season.teams:
        played = sorted(matches[team])
        helps = sorted(helped[team])
        teams.append(
            TeamSummary(
                team=team,
                matches=played,
                helped=helps,
                engagement_gap=_smallest_gap(sorted(set(played) | set(helps))),
                match_gap=_smallest_gap(played),
                regularity=regularity(season, played),
            )
        )
    return Summary(teams)


def bonus_matches(season: Season, fixtures: list[Fixture]) -> dict[str, Fixture]:
    """The bonus match of each team playing one more match: its last one, by date."""
    result = {}
    for team in season.teams:
        own = sorted((f for f in fixtures if team in f.teams), key=lambda f: f.date)
        if len(own) > season.matches_per_team:
            result[team] = own[-1]
    return result


@dataclass(frozen=True)
class Violation:
    """A broken rule: its French message, and the teams and dates it concerns.

    ``teams`` may name a team unknown to the season (the message reports it);
    ``teams`` or ``dates`` is empty when the rule is about the whole season.
    """

    message: str
    teams: tuple[str, ...] = ()
    dates: tuple[dt.date, ...] = ()


def check(season: Season, fixtures: list[Fixture]) -> list[str]:
    """Return every rule broken by ``fixtures``, as French messages (empty if valid)."""
    return [v.message for v in violations(season, fixtures)]


def violations(season: Season, fixtures: list[Fixture]) -> list[Violation]:
    """Every rule broken by ``fixtures``, located (ADR 004), in the order of ``check``."""
    problems: list[Violation] = []

    def add(message: str, teams=(), dates=()) -> None:
        problems.append(Violation(message, tuple(teams), tuple(dates)))

    known = set(season.teams)
    by_date: dict[dt.date, list[Fixture]] = defaultdict(list)
    m = season.matches_per_team

    size = season.match_size
    for f in fixtures:
        when = format_date(f.date)
        for name in (*f.teams, f.helper):
            if name is not None and name not in known:
                add(f"{when} : équipe inconnue « {name} ».", [name], [f.date])
        if f.date not in season.dates:
            add(f"{when} : cette date ne fait pas partie de la saison.", [], [f.date])
        if len(f.teams) != size:
            add(
                f"{when} : le match {_names(f.teams)} a {len(f.teams)} équipes au lieu de {size}.",
                f.teams,
                [f.date],
            )
        if len(f.teams) == 2 and f.team1 == f.team2:
            add(f"{when} : {f.team1} joue contre elle-même.", [f.team1], [f.date])
        elif len(f.teams) > 2:
            for team, count in Counter(f.teams).items():
                if count > 1:
                    add(f"{when} : {team} figure deux fois dans le même match.", [team], [f.date])
        if f.helper is not None and f.helper in f.teams:
            add(f"{when} : {f.helper} aide et joue le même soir.", [f.helper], [f.date])
        by_date[f.date].append(f)

    # Matches per date, one helper per date, nobody twice on a date.
    for date in season.dates:
        when, day = format_date(date), by_date.get(date, [])
        capacity = season.matches_on(date)
        if date in season.reserve:
            if len(day) > capacity:
                add(f"{when} : {len(day)} matchs pour {capacity} place(s).", [], [date])
        elif len(day) != capacity:
            add(f"{when} : {len(day)} match(s) au lieu de {capacity}.", [], [date])
        helpers = {f.helper for f in day}
        if not season.has_helpers:
            if helpers - {None}:
                names = sorted(helpers - {None})
                why = (
                    "la ligue n'en a pas (« aides_par_equipe: 0 »)"
                    if size == 2
                    else "les matchs à trois équipes n'en ont pas"
                )
                add(
                    f"{when} : équipe aide « {', '.join(names)} » alors que {why}.",
                    names,
                    [date],
                )
        elif day and None in helpers:
            add(f"{when} : pas d'équipe aide.", [], [date])
        elif len(helpers) > 1:
            add(f"{when} : plusieurs équipes aides.", [], [date])
        players = Counter(team for f in day for team in set(f.teams))
        for team, count in players.items():
            if count > 1:
                add(f"{when} : {team} joue {count} matchs.", [team], [date])
        # A helper playing another match of the same date (one in its own match is
        # already reported above).
        for team in sorted((helpers - {None}) & set(players)):
            if any(f.helper == team and team not in f.teams for f in day):
                add(f"{when} : {team} aide et joue le même soir.", [team], [date])

    # Every match at a venue with home teams needs one of them.
    home = season.home_teams
    for f in fixtures:
        venue = season.venue(f.date)
        exempt = (venue, f.date) in season.home_exempt
        if venue in home and not exempt and not home[venue] & set(f.teams):
            add(
                f"{format_date(f.date)} ({venue}) : le match {_names(f.teams)} "
                f"n'oppose aucune équipe du lieu ({', '.join(sorted(home[venue]))}).",
                f.teams,
                [f.date],
            )

    # ADR 006: each team of matchs_dans_le_lieu plays at least one match at the venue.
    for team, venue in season.home_once_couples():
        dates = season.venue_dates_of(venue)
        if not any(f.date in dates and team in f.teams for f in fixtures):
            add(f"{team} ne joue aucun match à {venue}.", [team], list(dates))

    # A match (a pair, or a trio) is played at most once; forbidden pairs are never in
    # the same match, required pairs at least once (ADR 005: pairs inside a trio count).
    def ordered(group: frozenset) -> list[str]:
        return sorted(group, key=season.teams.index) if group <= known else sorted(group)

    def met(pair: frozenset) -> list[dt.date]:
        return sorted(f.date for f in fixtures if pair <= set(f.teams))

    meetings = Counter(
        frozenset(p) for f in fixtures for p in itertools.combinations(set(f.teams), 2)
    )
    groups = Counter(frozenset(f.teams) for f in fixtures)
    for group, count in groups.items():
        if count < 2 or len(group) != size:
            continue  # a team twice in its match, already reported above
        names = ordered(group)
        dates = sorted(f.date for f in fixtures if frozenset(f.teams) == group)
        if size == 2:
            add(f"{names[0]} et {names[1]} se rencontrent {count} fois.", names, dates)
        else:
            together = ", ".join(names[:-1]) + f" et {names[-1]}"
            add(f"{together} jouent ensemble {count} fois.", names, dates)
    for a, b in sorted(season.forbidden_pairs):
        if meetings[frozenset((a, b))]:
            verb = "s'affrontent" if size == 2 else "sont dans un même match"
            add(f"{a} et {b} {verb} alors que c'est interdit.", [a, b], met(frozenset((a, b))))
    for a, b in sorted(season.required_pairs):
        if not meetings[frozenset((a, b))]:
            verb = "s'affronter" if size == 2 else "jouer dans un même match"
            add(f"{a} et {b} devaient {verb}.", [a, b])

    summary = summarize(season, fixtures)
    dates_played = len({f.date for f in fixtures})
    low, high = season.helps_for(dates_played)
    for t in summary.teams:
        count = len(t.matches)
        allowed = (m, m + 1) if t.team in season.bonus else (m,)
        if count not in allowed:
            if count == m + 1 and (season.has_reserve or season.match_size == 3):
                add(
                    f"{t.team} joue {count} matchs au lieu de {m} : seule une équipe de "
                    "« bonus » peut jouer un match de plus.",
                    [t.team],
                )
            else:
                add(f"{t.team} joue {count} match(s) au lieu de {m}.", [t.team])
        if season.has_helpers and not low <= len(t.helped) <= high:
            expected = str(low) if low == high else f"{low} ou {high}"
            add(f"{t.team} aide {len(t.helped)} fois au lieu de {expected}.", [t.team])
        for group in _load_violations(t.matches, season.match_load):
            add(
                f"{t.team} joue {len(group)} matchs en moins de {season.match_load.days} jours : "
                + ", ".join(map(format_date, group))
                + ".",
                [t.team],
                group,
            )
        engagements = t.engagements
        if season.engagement_load is not None:
            for group in _load_violations(engagements, season.engagement_load):
                add(
                    f"{t.team} a {len(group)} engagements en moins de "
                    f"{season.engagement_load.days} jours : "
                    + ", ".join(map(format_date, group))
                    + ".",
                    [t.team],
                    group,
                )
        for name, date in sorted(season.unavailable):
            if name == t.team and date in engagements:
                add(
                    f"{name} est engagée le {format_date(date)} alors qu'elle est indisponible.",
                    [name],
                    [date],
                )
        for name, date in sorted(season.forced):
            if name == t.team and date not in t.matches:
                add(f"{name} devait jouer le {format_date(date)}.", [name], [date])

    for fixed in season.fixed_matches:
        day = by_date.get(fixed.date, [])
        if not any(set(f.teams) == set(fixed.teams) for f in day):
            add(
                f"Le match fixé {_names(fixed.teams)} du {format_date(fixed.date)} n'y est pas.",
                fixed.teams,
                [fixed.date],
            )
        if fixed.helper and not any(f.helper == fixed.helper for f in day):
            add(
                f"{fixed.helper} devait aider le {format_date(fixed.date)}.",
                [fixed.helper],
                [fixed.date],
            )

    return problems


def _names(teams) -> str:
    """« A – B », or « A – B – C »."""
    return " – ".join(teams)


def capped_match_gaps(season: Season, summary: Summary) -> list[int]:
    """Gap between matches of each team, capped; a team without two matches counts as the cap."""
    cap = season.match_gap_cap
    return [cap if t.match_gap is None else min(t.match_gap, cap) for t in summary.teams]


def engagement_gaps(season: Season, summary: Summary) -> list[int]:
    """Gap between engagements of each team; a team without two counts as the season length."""
    length = season.length_days
    return [length if t.engagement_gap is None else t.engagement_gap for t in summary.teams]


def score(season: Season, fixtures: list[Fixture]) -> dict[str, float]:
    """Value of every objective, measured on the schedule (same keys as objectifs.CRITERIA)."""
    summary = summarize(season, fixtures)
    match_gaps = capped_match_gaps(season, summary)
    gaps = engagement_gaps(season, summary)
    m = season.matches_per_team

    trips = 0
    for team, venue in season.long_trips:
        t = next(s for s in summary.teams if s.team == team)
        trips += sum(season.venue(date) == venue for date in t.engagements)

    days = 0
    for t in summary.teams:
        weekdays = Counter(date.weekday() for date in t.engagements)
        days += max(weekdays.values(), default=0)

    return {
        "matchs_bonus": sum(max(0, len(t.matches) - m) for t in summary.teams),
        "ecart_matchs": min(match_gaps, default=season.match_gap_cap),
        "ecart_matchs_equipes": sum(match_gaps),
        "deplacements": trips,
        "jours": days,
        "varier_adversaires": sum(
            max(0, count - 1)
            for count in Counter(
                frozenset(p) for f in fixtures for p in itertools.combinations(set(f.teams), 2)
            ).values()
        ),
        "nouvelles_affiches": sum(
            frozenset(p) in season.previous_pairs
            for f in fixtures
            for p in itertools.combinations(set(f.teams), 2)
        ),
        "regularite": summary.regularity,
        "ecart_engagements": min(gaps, default=season.length_days),
        "ecart_engagements_equipes": sum(gaps),
    }
