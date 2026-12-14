"""MILP model of a season for HiGHS (no OR-Tools: runs in Pyodide).

Same problem as ``modele.py``, with linear constraints only; the formulation and the
reasons behind it are in ``docs/conception/formulation-milp.md``.

Notation: ``t`` indexes teams, ``d`` dates, ``p`` unordered pairs of teams, ``k`` ranks.
"""

import itertools
from collections.abc import Callable

import highspy
import numpy as np

from planificateur.calendrier import Fixture
from planificateur.config import Load, Season
from planificateur.solveur import Outcome, SoftConstraint, local_constraints

_Status = highspy.HighsModelStatus
_FEASIBLE_POINT = 2  # HighsInfo.primal_solution_status when a feasible solution is known
qsum = highspy.Highs.qsum


def status_of(model_status, has_solution: bool) -> str:
    """Our status from HiGHS's model status and whether a feasible solution is known."""
    if model_status == _Status.kOptimal:
        return "optimal"
    if model_status in (_Status.kInfeasible, _Status.kUnboundedOrInfeasible):
        return "impossible"
    return "faisable" if has_solution else "inconnu"


def _is_expr(value) -> bool:
    """False for plain numbers, such as an empty ``sum``."""
    return not isinstance(value, int | float)


class HighsModel:
    """The HiGHS model behind the common interface (see solveur.SolverModel)."""

    def __init__(self, season: Season, relax_local: bool = False):
        self.season = season
        h = self.highs = highspy.Highs()
        h.silent()
        h.setOptionValue("threads", 1)  # set once per process by HiGHS; Pyodide has none
        h.setOptionValue("mip_rel_gap", 0.0)
        h.setOptionValue("mip_abs_gap", 0.99)  # every objective is an integer
        h.setOptionValue("mip_heuristic_effort", 0.3)

        teams, dates = season.teams, season.dates
        self.n_teams, self.n_dates = len(teams), len(dates)
        self.days = [(date - dates[0]).days for date in dates]
        self.pairs = list(itertools.combinations(range(self.n_teams), 2))
        team_index = {name: t for t, name in enumerate(teams)}
        date_index = {date: d for d, date in enumerate(dates)}
        pair_index = {pair: p for p, pair in enumerate(self.pairs)}
        T, D, P = range(self.n_teams), range(self.n_dates), range(len(self.pairs))

        self.match = {(p, d): h.addBinary() for p in P for d in D}
        self.organizes = {(t, d): h.addBinary() for t in T for d in D}
        own = [[p for p, pair in enumerate(self.pairs) if t in pair] for t in T]
        self.plays = {(t, d): qsum([self.match[p, d] for p in own[t]]) for t in T for d in D}

        for d in D:
            h.addConstr(qsum([self.match[p, d] for p in P]) == season.matches_per_date)
            h.addConstr(qsum([self.organizes[t, d] for t in T]) == 1)
            for t in T:
                # Organize or play, not both; at most one match.
                h.addConstr(self.engagement(t, d) <= 1)
        for t in T:
            h.addConstr(qsum([self.plays[t, d] for d in D]) == season.matches_per_team)
            h.addConstr(qsum([self.organizes[t, d] for d in D]) == season.organizations_per_team)
            self._load(season.engagement_load, lambda d, t=t: self.engagement(t, d))
            self._load(season.match_load, lambda d, t=t: self.plays[t, d])
        for p in P:
            h.addConstr(qsum([self.match[p, d] for d in D]) <= 1)

        # Local constraints: each holds while its "kept" variable k is 1 (k = 1 when hard).
        self.soft: list[SoftConstraint] = []
        self.kept: dict[tuple[str, object], highspy.highs.highs_var] = {}
        for constraint in local_constraints(season):
            if relax_local:
                k = h.addBinary()
                self.soft.append(constraint)
                self.kept[constraint.key] = k
            else:
                k = 1
            kind, item = constraint.kind, constraint.item
            if kind == "indisponibilite":
                t, d = team_index[item[0]], date_index[item[1]]
                h.addConstr(self.engagement(t, d) <= 1 - k)
            elif kind == "presence":
                t, d = team_index[item[0]], date_index[item[1]]
                h.addConstr(self.plays[t, d] >= k)
            elif kind in ("rencontre_interdite", "rencontre_imposee"):
                p = pair_index[team_index[item[0]], team_index[item[1]]]
                meetings = qsum([self.match[p, d] for d in D])
                h.addConstr(meetings <= 1 - k if kind == "rencontre_interdite" else meetings >= k)
            elif kind == "match_fixe":
                a, b = item.teams
                p, d = pair_index[team_index[a], team_index[b]], date_index[item.date]
                h.addConstr(self.match[p, d] >= k)
                if item.organizer:
                    h.addConstr(self.organizes[team_index[item.organizer], d] >= k)

        self._objectives: dict[str, object] = {}
        self._values: list[float] | None = None  # last solution, every column
        self._start: tuple[np.ndarray, np.ndarray] | None = None  # sparse start on x and o

    # Building blocks ---------------------------------------------------------------------

    def engagement(self, t: int, d: int):
        return self.plays[t, d] + self.organizes[t, d]

    def _windows(self, length: int) -> list[list[int]]:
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

    def _load(self, load: Load, event: Callable[[int], object]) -> None:
        """At most ``load.maximum`` events in any period of ``load.days`` days."""
        for window in self._windows(load.days):
            if len(window) > load.maximum:
                self.highs.addConstr(qsum([event(d) for d in window]) <= load.maximum)

    def _gaps(self, kind: str) -> tuple[object, list[object]]:
        """Smallest gap between two events of a team, overall and per team (thresholds)."""
        season, h = self.season, self.highs
        if kind == "engagement":
            count, load = season.engagements_per_team, season.engagement_load

            def event(t, d):
                return self.engagement(t, d)
        else:
            count, load = season.matches_per_team, season.match_load

            def event(t, d):
                return self.plays[t, d]

        if count < 2:
            return 0, [0] * self.n_teams
        cap = self.days[-1] // (count - 1)  # count events cannot be spread further apart
        thresholds = sorted(
            {b - a for a, b in itertools.combinations(self.days, 2) if 0 < b - a <= cap}
        )
        steps = [v - u for u, v in zip([0, *thresholds], thresholds, strict=False)]
        T, V = range(self.n_teams), range(len(thresholds))
        z = {(t, i): h.addBinary() for t in T for i in V}  # "every gap of t is >= v_i"
        overall_z = [h.addBinary() for _ in V]

        # For each window, the smallest threshold it must respect (larger ones follow).
        windows: dict[tuple[int, ...], int] = {}
        for i, v in enumerate(thresholds):
            for window in self._windows(v):
                windows.setdefault(tuple(window), i)
        for window, i in windows.items():
            span = self.days[window[-1]] - self.days[window[0]]
            capacity = min(len(window), count)
            if span < load.days:
                capacity = min(capacity, load.maximum)
            if capacity <= 1:
                continue  # at most one event there anyway
            for t in T:
                h.addConstr(
                    qsum([event(t, d) for d in window]) + (capacity - 1) * z[t, i] <= capacity
                )
        for t in T:
            for i in V[1:]:
                h.addConstr(z[t, i] <= z[t, i - 1])
            for i in V:
                h.addConstr(overall_z[i] <= z[t, i])
        per_team = [qsum([steps[i] * z[t, i] for i in V]) for t in T]
        overall = qsum([steps[i] * overall_z[i] for i in V])
        return overall, per_team

    def _regularity(self):
        """Distance of each match to its ideal position, scaled by N + 1 to stay integral."""
        season, h = self.season, self.highs
        n, length = season.matches_per_team, season.length_days
        T, D = range(self.n_teams), range(self.n_dates)
        cost = []
        for t in T:
            rank = {}  # (d, k): d holds the k-th match of t (0-based)
            for d in D:
                for k in range(max(0, n - (self.n_dates - d)), min(n, d + 1)):
                    rank[d, k] = h.addBinary()
            for d in D:
                here = [rank[d, k] for k in range(n) if (d, k) in rank]
                h.addConstr(qsum(here) == self.plays[t, d])
            for k in range(n):
                h.addConstr(qsum([rank[d, k] for d in D if (d, k) in rank]) == 1)
            # The (k+1)-th match comes after the k-th.
            for k in range(n - 1):
                for d in D:
                    later = [rank[e, k + 1] for e in range(d + 1) if (e, k + 1) in rank]
                    if not later:
                        continue
                    earlier = [rank[e, k] for e in range(d) if (e, k) in rank]
                    h.addConstr(qsum(later) - qsum(earlier) <= 0 if earlier else qsum(later) <= 0)
            for (d, k), var in rank.items():
                coefficient = abs((n + 1) * self.days[d] - (k + 1) * length)
                if coefficient:
                    cost.append(coefficient * var)
        return qsum(cost) if cost else 0

    # Interface ---------------------------------------------------------------------------

    def add(self, constraint) -> None:
        if isinstance(constraint, bool):  # comparison of two plain numbers
            if not constraint:
                raise ValueError("Contrainte constante toujours fausse.")
            return
        self.highs.addConstr(constraint)

    def objective(self, name: str):
        if name not in self._objectives:
            if name in ("engagement_gap", "engagement_gap_sum"):
                overall, per_team = self._gaps("engagement")
                self._objectives["engagement_gap"] = overall
                self._objectives["engagement_gap_sum"] = qsum(per_team) if _is_expr(overall) else 0
            elif name in ("match_gap", "match_gap_sum"):
                overall, per_team = self._gaps("match")
                self._objectives["match_gap"] = overall
                self._objectives["match_gap_sum"] = qsum(per_team) if _is_expr(overall) else 0
            elif name == "regularity":
                self._objectives["regularity"] = self._regularity()
            else:
                raise ValueError(f"Objectif inconnu : {name}")
        return self._objectives[name]

    def optimize(self, expr, maximize: bool, options) -> Outcome:
        h = self.highs
        h.setOptionValue("time_limit", float(options.time_limit))
        h.setOptionValue("random_seed", int(options.seed))
        n_cols = h.getNumCol()
        # The objective first: setting it rewrites every cost and drops a start already given.
        if expr is None or not _is_expr(expr):
            h.changeColsCost(n_cols, np.arange(n_cols, dtype=np.int32), np.zeros(n_cols))
            h.changeObjectiveOffset(0.0)
            h.changeObjectiveSense(highspy.ObjSense.kMinimize)
        else:
            sense = highspy.ObjSense.kMaximize if maximize else highspy.ObjSense.kMinimize
            h.setObjective(expr, sense)
        if self._start is not None:
            indices, values = self._start
            h.setSolution(len(indices), indices, values)
        h.run()

        has_solution = h.getInfo().primal_solution_status == _FEASIBLE_POINT
        status = status_of(h.getModelStatus(), has_solution)
        if status not in ("optimal", "faisable"):
            return Outcome(status)
        self._values = list(h.getSolution().col_value)
        # Next solve starts from this schedule; HiGHS completes the other columns.
        columns = [v.index for v in [*self.match.values(), *self.organizes.values()]]
        self._start = (
            np.array(columns, dtype=np.int32),
            np.array([round(self._values[c]) for c in columns], dtype=np.float64),
        )
        value = None if expr is None else h.getInfo().objective_function_value
        return Outcome(status, value)

    def _on(self, var) -> bool:
        return self._values[var.index] > 0.5

    def fixtures(self) -> list[Fixture]:
        season = self.season
        result = []
        for d, date in enumerate(season.dates):
            organizer = next(
                season.teams[t] for t in range(self.n_teams) if self._on(self.organizes[t, d])
            )
            for p, (a, b) in enumerate(self.pairs):
                if self._on(self.match[p, d]):
                    result.append(Fixture(date, season.teams[a], season.teams[b], organizer))
        return result

    def dropped(self) -> list[SoftConstraint]:
        return [s for s in self.soft if not self._on(self.kept[s.key])]
