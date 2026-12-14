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
        matches[f.team1].add(f.date)
        matches[f.team2].add(f.date)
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
        own = sorted((f for f in fixtures if team in (f.team1, f.team2)), key=lambda f: f.date)
        if len(own) > season.matches_per_team:
            result[team] = own[-1]
    return result


def check(season: Season, fixtures: list[Fixture]) -> list[str]:
    """Return every rule broken by ``fixtures``, as French messages (empty if valid)."""
    problems: list[str] = []
    known = set(season.teams)
    by_date: dict[dt.date, list[Fixture]] = defaultdict(list)
    m = season.matches_per_team

    for f in fixtures:
        when = format_date(f.date)
        for name in (f.team1, f.team2, f.helper):
            if name is not None and name not in known:
                problems.append(f"{when} : équipe inconnue « {name} ».")
        if f.date not in season.dates:
            problems.append(f"{when} : cette date ne fait pas partie de la saison.")
        if f.team1 == f.team2:
            problems.append(f"{when} : {f.team1} joue contre elle-même.")
        if f.helper is not None and f.helper in (f.team1, f.team2):
            problems.append(f"{when} : {f.helper} aide et joue le même soir.")
        by_date[f.date].append(f)

    # Matches per date, one helper per date, nobody twice on a date.
    for date in season.dates:
        when, day = format_date(date), by_date.get(date, [])
        capacity = season.matches_on(date)
        if date in season.reserve:
            if len(day) > capacity:
                problems.append(f"{when} : {len(day)} matchs pour {capacity} place(s).")
        elif len(day) != capacity:
            problems.append(f"{when} : {len(day)} match(s) au lieu de {capacity}.")
        helpers = {f.helper for f in day}
        if not season.has_helpers:
            if helpers - {None}:
                names = ", ".join(sorted(helpers - {None}))
                problems.append(
                    f"{when} : équipe aide « {names} » alors que la ligue n'en a pas "
                    "(« aides_par_equipe: 0 »)."
                )
        elif day and None in helpers:
            problems.append(f"{when} : pas d'équipe aide.")
        elif len(helpers) > 1:
            problems.append(f"{when} : plusieurs équipes aides.")
        players = Counter(team for f in day for team in (f.team1, f.team2))
        for team, count in players.items():
            if count > 1:
                problems.append(f"{when} : {team} joue {count} matchs.")
        # A helper playing another match of the same date (one in its own match is
        # already reported above).
        for team in sorted((helpers - {None}) & set(players)):
            if any(f.helper == team and team not in (f.team1, f.team2) for f in day):
                problems.append(f"{when} : {team} aide et joue le même soir.")

    # Every match at a venue with home teams needs one of them.
    home = season.home_teams
    for f in fixtures:
        venue = season.venue(f.date)
        exempt = (venue, f.date) in season.home_exempt
        if venue in home and not exempt and not home[venue] & {f.team1, f.team2}:
            problems.append(
                f"{format_date(f.date)} ({venue}) : le match {f.team1} – {f.team2} "
                f"n'oppose aucune équipe du lieu ({', '.join(sorted(home[venue]))})."
            )

    # Pairs meet at most once; forbidden pairs never; required pairs once.
    meetings = Counter(frozenset((f.team1, f.team2)) for f in fixtures)
    for pair, count in meetings.items():
        a, b = sorted(pair, key=season.teams.index) if pair <= known else sorted(pair)
        if count > 1:
            problems.append(f"{a} et {b} se rencontrent {count} fois.")
    for a, b in sorted(season.forbidden_pairs):
        if meetings[frozenset((a, b))]:
            problems.append(f"{a} et {b} s'affrontent alors que c'est interdit.")
    for a, b in sorted(season.required_pairs):
        if not meetings[frozenset((a, b))]:
            problems.append(f"{a} et {b} devaient s'affronter.")

    summary = summarize(season, fixtures)
    dates_played = len({f.date for f in fixtures})
    low, high = season.helps_for(dates_played)
    for t in summary.teams:
        count = len(t.matches)
        allowed = (m, m + 1) if t.team in season.bonus else (m,)
        if count not in allowed:
            if count == m + 1 and season.has_reserve:
                problems.append(
                    f"{t.team} joue {count} matchs au lieu de {m} : seule une équipe de "
                    "« bonus » peut jouer un match de plus."
                )
            else:
                problems.append(f"{t.team} joue {count} match(s) au lieu de {m}.")
        if season.has_helpers and not low <= len(t.helped) <= high:
            expected = str(low) if low == high else f"{low} ou {high}"
            problems.append(f"{t.team} aide {len(t.helped)} fois au lieu de {expected}.")
        for group in _load_violations(t.matches, season.match_load):
            problems.append(
                f"{t.team} joue {len(group)} matchs en moins de {season.match_load.days} jours : "
                + ", ".join(map(format_date, group))
                + "."
            )
        engagements = t.engagements
        if season.engagement_load is not None:
            for group in _load_violations(engagements, season.engagement_load):
                problems.append(
                    f"{t.team} a {len(group)} engagements en moins de "
                    f"{season.engagement_load.days} jours : "
                    + ", ".join(map(format_date, group))
                    + "."
                )
        for name, date in sorted(season.unavailable):
            if name == t.team and date in engagements:
                problems.append(
                    f"{name} est engagée le {format_date(date)} alors qu'elle est indisponible."
                )
        for name, date in sorted(season.forced):
            if name == t.team and date not in t.matches:
                problems.append(f"{name} devait jouer le {format_date(date)}.")

    for fixed in season.fixed_matches:
        a, b = fixed.teams
        day = by_date.get(fixed.date, [])
        if not any({f.team1, f.team2} == {a, b} for f in day):
            problems.append(f"Le match fixé {a} – {b} du {format_date(fixed.date)} n'y est pas.")
        if fixed.helper and not any(f.helper == fixed.helper for f in day):
            problems.append(f"{fixed.helper} devait aider le {format_date(fixed.date)}.")

    return problems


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
        "nouvelles_affiches": sum(
            frozenset((f.team1, f.team2)) in season.previous_pairs for f in fixtures
        ),
        "regularite": summary.regularity,
        "ecart_engagements": min(gaps, default=season.length_days),
        "ecart_engagements_equipes": sum(gaps),
    }
