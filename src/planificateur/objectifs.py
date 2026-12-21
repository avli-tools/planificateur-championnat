"""The objectives of version 2 (docs/specification-v2.md): one registry, no hierarchy.

Each objective is an instance of ``Criterion``. Its value shown to the user is always
measured on the schedule by ``validateur.score`` (ADR 001); ``build`` gives the
solver's expression of the same quantity, in units of ``divisor``.
Adding an objective: one entry here, one value in ``validateur.score``, tests.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from planificateur.config import Season
from planificateur.lineaire import Lin, total

if TYPE_CHECKING:
    from planificateur.modele import SeasonModel


@dataclass(frozen=True)
class Criterion:
    name: str
    label: str
    maximize: bool
    has_data: Callable[[Season], bool]
    build: Callable[["SeasonModel"], Lin]
    scaled: bool = False  # the solver's expression is the value × (matches per team + 1)

    def divisor(self, season: Season) -> int:
        return season.matches_per_team + 1 if self.scaled else 1


def _bonus_possible(season: Season) -> bool:
    """The number of bonus participations is a choice: more than one match count fits."""
    reach = season.matches_range()
    return season.has_reserve and reach is not None and reach[0] < reach[1]


def _gaps(kind: str, per_team: bool) -> Callable[["SeasonModel"], Lin]:
    def build(model: "SeasonModel") -> Lin:
        overall, teams = model.gaps(kind)
        return total(teams) if per_team else overall

    return build


def _trips(model: "SeasonModel") -> Lin:
    season = model.season
    return total(
        model.engagement(model.team_index[team], d)
        for team, venue in sorted(season.long_trips)
        for d, date in enumerate(season.dates)
        if season.venue(date) == venue
    )


def _weekdays(model: "SeasonModel") -> Lin:
    """Σ_t y[t], y[t] at least the number of engagements of t on each weekday."""

    def build() -> Lin:
        season = model.season
        weekdays = sorted({date.weekday() for date in season.dates})
        peaks = []
        for t in range(model.n_teams):
            low, high = model.engagement_bounds(t)
            y = model.new_var(-(-low // len(weekdays)), high)
            for w in weekdays:
                on_w = total(
                    model.engagement(t, d)
                    for d, date in enumerate(season.dates)
                    if date.weekday() == w
                )
                model.add(y - on_w, 0, float("inf"))
            peaks.append(y)
        return total(peaks)

    return model.memo("jours", build)


def _repeated_pairs(model: "SeasonModel") -> Lin:
    season = model.season
    index = model.team_index
    return total(
        model.meets(model.pair_index[tuple(sorted(index[name] for name in pair))])
        for pair in season.previous_pairs
        if all(name in index for name in pair)
    )


def _repeats(model: "SeasonModel") -> Lin:
    """Σ_p r[p], r[p] ≥ meets(p) − 1: the repeated meetings of each pair (ADR 005).

    r[p] is continuous on [0, m] (a pair of bonus teams meets at most m + 1 times): left
    to ``new_var``'s default bounds, it would be binary and silently forbid a pair to
    meet three times. The minimization makes it integral.
    """

    def build() -> Lin:
        m = model.season.matches_per_team
        repeats = []
        for p in range(len(model.pairs)):
            r = model.new_var(0, m, integer=False)
            model.add(r - model.meets(p), -1, float("inf"))
            repeats.append(r)
        return total(repeats)

    return model.memo("varier_adversaires", build)


def _pairs_can_meet_again(season: Season) -> bool:
    """Three-team matches, and a team playing at least twice (two bonus teams suffice)."""
    return season.match_size == 3 and (season.matches_per_team >= 2 or len(season.bonus) >= 2)


def _has_gap(season: Season) -> bool:
    return season.matches_per_team >= 2


CRITERIA: dict[str, Criterion] = {
    c.name: c
    for c in (
        Criterion(
            "matchs_bonus",
            "Participations bonus (dates en trop remplies)",
            True,
            _bonus_possible,
            lambda model: total(model.bonus.values()),
        ),
        Criterion(
            "ecart_matchs",
            "Écart minimal entre deux matchs, plafonné (jours)",
            True,
            _has_gap,
            _gaps("matchs", per_team=False),
        ),
        Criterion(
            "ecart_matchs_equipes",
            "Somme des écarts minimaux entre matchs, par équipe, plafonnés (jours)",
            True,
            _has_gap,
            _gaps("matchs", per_team=True),
        ),
        Criterion(
            "varier_adversaires",
            "Rencontres répétées d'une même paire",
            False,
            _pairs_can_meet_again,
            _repeats,
        ),
        Criterion(
            "deplacements",
            "Engagements dans un lieu à éviter",
            False,
            lambda season: bool(season.long_trips),
            _trips,
        ),
        Criterion(
            "jours",
            "Jour de semaine le plus fréquent, cumulé sur les équipes",
            False,
            lambda season: True,
            _weekdays,
        ),
        Criterion(
            "nouvelles_affiches",
            "Rencontres déjà jouées la saison précédente",
            False,
            lambda season: bool(season.previous_pairs),
            _repeated_pairs,
        ),
        Criterion(
            "regularite",
            "Écart total à la répartition idéale (jours)",
            False,
            lambda season: True,
            lambda model: model.ranks(),
            scaled=True,
        ),
        Criterion(
            "ecart_engagements",
            "Écart minimal entre deux engagements (jours)",
            True,
            lambda season: season.has_helpers and _has_gap(season),
            _gaps("engagements", per_team=False),
        ),
        Criterion(
            "ecart_engagements_equipes",
            "Somme des écarts minimaux entre engagements, par équipe (jours)",
            True,
            lambda season: season.has_helpers and _has_gap(season),
            _gaps("engagements", per_team=True),
        ),
    )
}


def active(season: Season) -> tuple[str, ...]:
    """The season's objectives, in its order, without those that have no data."""
    return tuple(name for name in season.objectives if CRITERIA[name].has_data(season))
