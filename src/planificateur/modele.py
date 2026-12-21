"""The season as a linear model, written once for every solver (ADR 002).

The formulation and the reasons behind it are in ``docs/conception/formulation-milp.md``.
The model knows no objective: ``objectifs`` builds them from the building blocks below
(``play``, ``help``, ``engagement``, ``gaps``, ``ranks``), and ``memo`` shares the
auxiliary variables between objectives.

Notation: ``t`` indexes teams, ``d`` dates, ``p`` unordered pairs of teams, ``g`` groups
(the teams of a match: pairs, or trios in a three-team season, ADR 005), ``k`` ranks.
"""

import itertools
import math
import time
from collections.abc import Callable
from dataclasses import replace

from planificateur.adaptateurs import Backend
from planificateur.calendrier import Fixture
from planificateur.config import Load, Season
from planificateur.lineaire import Lin, total, weighted
from planificateur.solveur import Outcome, SoftConstraint, local_constraints

INF = math.inf


def _column(var: Lin) -> int:
    """The column of a variable created by ``new_var``."""
    return next(iter(var.terms))


class SeasonModel:
    def __init__(self, season: Season, backend: Backend, relax_local: bool = False):
        self.season = season
        self.backend = backend
        self._infeasible = False  # a constant constraint is false: no schedule at all
        self._memo: dict[object, object] = {}

        teams, dates = season.teams, season.dates
        self.n_teams, self.n_dates = len(teams), len(dates)
        self.days = [(date - dates[0]).days for date in dates]
        self.pairs = list(itertools.combinations(range(self.n_teams), 2))
        # In the order of itertools.combinations: with two teams per match, the groups
        # are the pairs, in the same order, and the model is the one of version 2.
        self.groups = list(itertools.combinations(range(self.n_teams), season.match_size))
        self.team_index = {name: t for t, name in enumerate(teams)}
        self.date_index = {date: d for d, date in enumerate(dates)}
        self.pair_index = {pair: p for p, pair in enumerate(self.pairs)}
        self.group_index = {group: g for g, group in enumerate(self.groups)}
        self.groups_of_pair = [
            [g for g, group in enumerate(self.groups) if a in group and b in group]
            for a, b in self.pairs
        ]
        T, D, G = range(self.n_teams), range(self.n_dates), range(len(self.groups))
        m = season.matches_per_team

        # Decisions: a match of each group on each date, the helper of each date, bonus.
        self.x = {(g, d): self.new_var() for g in G for d in D}
        self.a = {(t, d): self.new_var() for t in T for d in D} if season.has_helpers else {}
        self.bonus = {self.team_index[name]: self.new_var() for name in sorted(season.bonus)}
        own = [[g for g, group in enumerate(self.groups) if t in group] for t in T]

        # jouer[t,d]: a column, not an expression (four times fewer non-zeros, ADR 002).
        self._play: dict[tuple[int, int], Lin] = {}
        for t in T:
            for d in D:
                var = self.new_var(0, 1, integer=False)
                self.add(var - total(self.x[g, d] for g in own[t]), 0, 0)
                self._play[t, d] = var

        # Played dates: always on a mandatory date; a reserve date may stay empty.
        self.played: list[Lin] = []
        for d, date in enumerate(dates):
            matches = total(self.x[g, d] for g in G)
            capacity = season.matches_on(date)
            if date not in season.reserve:
                self.add(matches, capacity, capacity)
                self.played.append(Lin(const=1))
            else:
                self.add(matches, -INF, capacity)
                if capacity == 1:
                    self.played.append(matches)
                else:
                    j = self.new_var()
                    self.add(j - matches, -INF, 0)
                    self.played.append(j)

        for d in D:
            if season.has_helpers:
                self.add(total(self.a[t, d] for t in T) - self.played[d], 0, 0)
                for t in T:
                    # Help or play, at most one match, only on a played date.
                    self.add(self.engagement(t, d) - self.played[d], -INF, 0)
            else:
                for t in T:
                    self.add(self.play(t, d) - self.played[d], -INF, 0)

        for t in T:
            extra = self.bonus.get(t, 0)
            self.add(total(self.play(t, d) for d in D) - extra, m, m)
            if season.has_helpers:
                helps = total(self.a[t, d] for d in D)
                if season.helps_per_team is not None:
                    k = season.helps_per_team
                    self.add(helps, k, k)
                else:
                    # ⌊U/n⌋ or ⌈U/n⌉ helps, U the number of dates played.
                    n, played = self.n_teams, total(self.played)
                    self.add(helps * n - played, -(n - 1), n - 1)
            self._load(season.match_load, lambda d, t=t: self.play(t, d))
            load = season.engagement_load
            if load is not None:
                self._load(load, lambda d, t=t: self.engagement(t, d))
        for g in G:  # a match is played at most once; at three, pairs may meet again
            self.add(total(self.x[g, d] for d in D), -INF, 1)

        # Local constraints: each holds while its "kept" variable is 1 (the constant 1
        # when it cannot be dropped).
        self.soft: list[SoftConstraint] = []
        self.kept: dict[tuple[str, object], Lin] = {}
        for constraint in local_constraints(season):
            if relax_local:
                kept = self.new_var()
                self.soft.append(constraint)
                self.kept[constraint.key] = kept
            else:
                kept = Lin(const=1)
            self._local(constraint, kept)

    # Building blocks ---------------------------------------------------------------------

    def new_var(self, low: float = 0, high: float = 1, integer: bool = True) -> Lin:
        return Lin.var(self.backend.new_var(low, high, integer))

    def add(self, expr: Lin, low: float, high: float) -> None:
        """``low ≤ expr ≤ high``; a constant one is checked here, never sent to the solver."""
        if expr.is_constant():
            if not low - 1e-9 <= expr.const <= high + 1e-9:
                self._infeasible = True
            return
        self.backend.add(expr, low, high)

    def memo(self, key: object, factory: Callable[[], object]) -> object:
        if key not in self._memo:
            self._memo[key] = factory()
        return self._memo[key]

    def play(self, t: int, d: int) -> Lin:
        return self._play[t, d]

    def meets(self, p: int) -> Lin:
        """Number of matches where the pair ``p`` plays together."""
        return total(self.x[g, d] for g in self.groups_of_pair[p] for d in range(self.n_dates))

    def help(self, t: int, d: int) -> Lin:
        return self.a[t, d] if self.a else Lin()

    def engagement(self, t: int, d: int) -> Lin:
        return self.play(t, d) + self.help(t, d) if self.a else self.play(t, d)

    def match_bounds(self, t: int) -> tuple[int, int]:
        m = self.season.matches_per_team
        return m, m + (t in self.bonus)

    def engagement_bounds(self, t: int) -> tuple[int, int]:
        low, high = self.match_bounds(t)
        if not self.season.has_helpers:
            return low, high
        h_low, h_high = self.season.helps_bounds()
        return low + h_low, high + h_high

    def windows(self, length: int) -> list[list[int]]:
        """Maximal runs of consecutive dates spanning less than ``length`` days."""
        result, last_end = [], -1
        for start in range(self.n_dates):
            end = start
            while end + 1 < self.n_dates and self.days[end + 1] - self.days[start] < length:
                end += 1
            if end > start and end > last_end:  # not inside the previous window
                result.append(list(range(start, end + 1)))
            last_end = max(last_end, end)
        return result

    def _load(self, load: Load, event: Callable[[int], Lin]) -> None:
        """At most ``load.maximum`` events in any period of ``load.days`` days."""
        for window in self.windows(load.days):
            if len(window) > load.maximum:
                self.add(total(event(d) for d in window), -INF, load.maximum)

    def _local(self, constraint: SoftConstraint, kept: Lin) -> None:
        kind, item = constraint.kind, constraint.item
        D = range(self.n_dates)
        if kind == "indisponibilite":
            t, d = self.team_index[item[0]], self.date_index[item[1]]
            self.add(self.engagement(t, d) + kept, -INF, 1)
        elif kind == "presence":
            t, d = self.team_index[item[0]], self.date_index[item[1]]
            self.add(self.play(t, d) - kept, 0, INF)
        elif kind == "rencontre_interdite":
            # One row per group of the pair: exact since a group plays at most once, and
            # the pair is really free once dropped (ADR 005, no big M).
            p = self.pair_index[self.team_index[item[0]], self.team_index[item[1]]]
            for g in self.groups_of_pair[p]:
                self.add(total(self.x[g, d] for d in D) + kept, -INF, 1)
        elif kind == "rencontre_imposee":
            p = self.pair_index[self.team_index[item[0]], self.team_index[item[1]]]
            self.add(self.meets(p) - kept, 0, INF)
        elif kind == "match_fixe":
            g = self.group_index[tuple(sorted(self.team_index[name] for name in item.teams))]
            d = self.date_index[item.date]
            self.add(self.x[g, d] - kept, 0, INF)
            if item.helper:
                self.add(self.help(self.team_index[item.helper], d) - kept, 0, INF)
        elif kind == "equipe_du_lieu":
            venue, date = item
            d = self.date_index[date]
            home = {self.team_index[name] for name in self.season.home_teams[venue]}
            for g, group in enumerate(self.groups):
                if not home & set(group):
                    self.add(self.x[g, d] + kept, -INF, 1)
        elif kind == "match_dans_le_lieu":
            # ADR 006: the team plays at least one match on a date of the venue.
            team, venue = item
            t = self.team_index[team]
            dates = [self.date_index[date] for date in self.season.venue_dates_of(venue)]
            self.add(total(self.play(t, d) for d in dates) - kept, 0, INF)
        else:
            raise ValueError(f"Contrainte locale inconnue : {kind}")

    def gaps(self, kind: str) -> tuple[Lin, list[Lin]]:
        """Smallest gap between two events of a team (``matchs`` or ``engagements``):
        overall and per team, with thresholds; match gaps are capped."""
        return self.memo(("gaps", kind), lambda: self._gaps(kind))

    def _gaps(self, kind: str) -> tuple[Lin, list[Lin]]:
        season = self.season
        T = range(self.n_teams)
        if kind == "matchs":
            event, bounds, cap = self.play, self.match_bounds, season.match_gap_cap
            loads = [season.match_load]
            if not season.has_helpers and season.engagement_load is not None:
                loads.append(season.engagement_load)
        else:
            event, bounds, cap = self.engagement, self.engagement_bounds, None
            loads = [season.engagement_load] if season.engagement_load is not None else []
        least = min(bounds(t)[0] for t in T)
        if least < 2:
            return Lin(), [Lin() for _ in T]
        bound = self.days[-1] // (least - 1)  # so many events cannot be spread further
        possible = sorted({b - a for a, b in itertools.combinations(self.days, 2) if b > a})
        thresholds = [v for v in possible if v <= bound]
        if cap is not None:
            reachable = any(cap <= v for v in thresholds)
            thresholds = [v for v in thresholds if v < cap] + ([cap] if reachable else [])
        steps = [v - u for u, v in zip([0, *thresholds], thresholds, strict=False)]
        V = range(len(thresholds))
        z = {(t, i): self.new_var() for t in T for i in V}  # "every gap of t is ≥ v_i"
        overall_z = [self.new_var() for _ in V]

        # For each window, the smallest threshold it must respect (larger ones follow).
        windows: dict[tuple[int, ...], int] = {}
        for i, v in enumerate(thresholds):
            for window in self.windows(v):
                windows.setdefault(tuple(window), i)
        for window, i in windows.items():
            span = self.days[window[-1]] - self.days[window[0]]
            limit = len(window)
            for load in loads:
                if span < load.days:
                    limit = min(limit, load.maximum)
            for t in T:
                capacity = min(limit, bounds(t)[1])
                if capacity <= 1:
                    continue  # at most one event there anyway
                self.add(
                    total(event(t, d) for d in window) + z[t, i] * (capacity - 1), -INF, capacity
                )
        for t in T:
            for i in V[1:]:
                self.add(z[t, i] - z[t, i - 1], -INF, 0)
            for i in V:
                self.add(overall_z[i] - z[t, i], -INF, 0)
        per_team = [weighted((steps[i], z[t, i]) for i in V) for t in T]
        overall = weighted((steps[i], overall_z[i]) for i in V)
        return overall, per_team

    def ranks(self) -> Lin:
        """Distance of each match to its ideal position, scaled by m + 1 to stay integral.

        Rank k < m: ideal position (k+1)·L/(m+1); the bonus match (rank m, bonus teams
        only) is the last one, ideal at L.
        """
        return self.memo("ranks", self._ranks)

    def _ranks(self) -> Lin:
        m, length = self.season.matches_per_team, self.season.length_days
        D = range(self.n_dates)
        cost = []
        for t in range(self.n_teams):
            count = m + (t in self.bonus)
            rank: dict[tuple[int, int], Lin] = {}  # (d, k): d holds the k-th match of t
            for k in range(m):
                for d in range(k, self.n_dates - (m - k) + 1):
                    rank[d, k] = self.new_var()
            if count > m:
                for d in range(m, self.n_dates):
                    rank[d, m] = self.new_var()
            for d in D:
                here = total(rank[d, k] for k in range(count) if (d, k) in rank)
                self.add(here - self.play(t, d), 0, 0)
            for k in range(count):
                matches = total(rank[d, k] for d in D if (d, k) in rank)
                self.add(matches - (1 if k < m else self.bonus[t]), 0, 0)
            # The (k+1)-th match comes after the k-th: by each date, no more (k+1)-th
            # matches than k-th ones the date before. Running sums keep this linear in
            # the number of dates (prefix sums made it quadratic, half the model).
            running: list[list[Lin]] = []
            for k in range(count):
                sums, previous = [], Lin()
                for d in D:
                    if (d, k) in rank:
                        current = self.new_var(0, 1, integer=False)
                        self.add(current - previous - rank[d, k], 0, 0)
                        previous = current
                    sums.append(previous)
                running.append(sums)
            for k in range(count - 1):
                for d in D:
                    earlier = running[k][d - 1] if d else Lin()
                    self.add(running[k + 1][d] - earlier, -INF, 0)
            for (d, k), var in rank.items():
                if k < m:
                    coefficient = abs((m + 1) * self.days[d] - (k + 1) * length)
                else:
                    coefficient = (m + 1) * (length - self.days[d])
                if coefficient:
                    cost.append(var * coefficient)
        return total(cost)

    # Solving -----------------------------------------------------------------------------

    def optimize(
        self,
        expr: Lin | None,
        maximize: bool,
        options,
        on_solution: Callable[[list[float]], None] | None = None,
    ) -> Outcome:
        """Solve; ``expr`` None means: any feasible schedule.

        ``options.deadline`` (an instant of ``time.monotonic``) bounds the time limit:
        the only place where it is applied (ADR 003, point 10).
        """
        if self._infeasible:
            return Outcome("impossible")
        if options.deadline is not None:
            left = options.deadline - time.monotonic()
            if left <= 0:
                return Outcome("inconnu")
            options = replace(options, time_limit=min(options.time_limit, left))
        outcome = self.backend.solve(
            expr, maximize, options, on_tick=options.on_tick, on_solution=on_solution
        )
        if outcome.found:
            # The next solve starts from this schedule; the solver completes the rest.
            columns = [_column(v) for v in self._decisions()]
            self.backend.hint({c: round(self.backend.value(c)) for c in columns})
        return outcome

    def _decisions(self) -> list[Lin]:
        return [*self.x.values(), *self.a.values(), *self.bonus.values()]

    def start_from(self, fixtures: list[Fixture]) -> None:
        """The next solve starts from this schedule instead of the last solution.

        ``fixtures`` comes from this model (``fixtures`` or ``fixtures_from``): a schedule
        the solver found earlier, kept because it measures at least as well (ADR 003,
        point 9).
        """
        season = self.season
        group = {tuple(season.teams[t] for t in g): i for i, g in enumerate(self.groups)}
        date = {day: d for d, day in enumerate(season.dates)}
        played, helped, matches = set(), set(), dict.fromkeys(season.teams, 0)
        for f in fixtures:
            names = (f.team1, f.team2) if f.team3 is None else (f.team1, f.team2, f.team3)
            played.add((group[names], date[f.date]))
            if f.helper:
                helped.add((self.team_index[f.helper], date[f.date]))
            for name in names:
                matches[name] += 1
        values = {_column(v): int(key in played) for key, v in self.x.items()}
        values |= {_column(v): int(key in helped) for key, v in self.a.items()}
        # Each team plays m + bonus[t] matches (see the constraint in __init__).
        m = season.matches_per_team
        values |= {_column(v): matches[season.teams[t]] - m for t, v in self.bonus.items()}
        self.backend.hint(values)

    def _on(self, expr: Lin) -> bool:
        return (
            sum(coef * self.backend.value(c) for c, coef in expr.terms.items()) + expr.const > 0.5
        )

    def fixtures(self) -> list[Fixture]:
        """The schedule of the last solution found."""
        return self._fixtures(self.backend.value)

    def fixtures_from(self, values: list[float]) -> list[Fixture]:
        """The schedule of a vector of column values (an improving solution, ADR 003)."""
        return self._fixtures(values.__getitem__)

    def _fixtures(self, value: Callable[[int], float]) -> list[Fixture]:
        def on(expr: Lin) -> bool:
            return sum(coef * value(c) for c, coef in expr.terms.items()) + expr.const > 0.5

        season = self.season
        result = []
        for d, date in enumerate(season.dates):
            helper = None
            if self.a:
                helper = next(
                    (season.teams[t] for t in range(self.n_teams) if on(self.a[t, d])), None
                )
            for g, group in enumerate(self.groups):
                if on(self.x[g, d]):
                    names = [season.teams[t] for t in group]
                    third = names[2] if len(names) > 2 else None
                    result.append(Fixture(date, names[0], names[1], helper, team3=third))
        return result

    def dropped(self) -> list[SoftConstraint]:
        return [s for s in self.soft if not self._on(self.kept[s.key])]
