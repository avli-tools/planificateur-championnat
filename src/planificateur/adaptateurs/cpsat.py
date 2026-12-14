"""CP-SAT adapter (OR-Tools): outside the browser only.

CP-SAT takes the same linear model as HiGHS; it was measured faster on it than on the
version 1 native model (ADR 002). Every column is an integer, every coefficient too.
"""

import math

from ortools.sat.python import cp_model

from planificateur.lineaire import Lin
from planificateur.solveur import Outcome

_BIG = 2**40  # stands for an infinite bound: far beyond any count of the model


def _bound(value: float) -> int:
    return int(math.copysign(_BIG, value)) if math.isinf(value) else _int(value)


def _int(value: float) -> int:
    rounded = round(value)
    if abs(rounded - value) > 1e-9:
        raise ValueError(f"CP-SAT n'accepte que des coefficients entiers (reçu {value}).")
    return rounded


class CpSatBackend:
    def __init__(self) -> None:
        self.model = cp_model.CpModel()
        self.columns: list[cp_model.IntVar] = []
        self._solver: cp_model.CpSolver | None = None

    def new_var(self, low: float, high: float, integer: bool = True) -> int:
        # A continuous column of the model is always integral at the optimum (an equality
        # with a sum of binaries): an integer column is exact here.
        self.columns.append(self.model.new_int_var(_bound(low), _bound(high), ""))
        return len(self.columns) - 1

    def _expr(self, expr: Lin):
        items = [(self.columns[c], _int(v)) for c, v in expr.terms.items() if v]
        linear = cp_model.LinearExpr.weighted_sum([i[0] for i in items], [i[1] for i in items])
        return linear + _int(expr.const)

    def add(self, expr: Lin, low: float, high: float) -> None:
        linear = self._expr(expr)
        if math.isinf(low) and math.isinf(high):
            return  # no bound at all
        if math.isinf(low):
            self.model.add(linear <= _int(high))
        elif math.isinf(high):
            self.model.add(linear >= _int(low))
        elif low == high:
            self.model.add(linear == _int(low))
        else:
            self.model.add_linear_constraint(linear, _int(low), _int(high))

    def hint(self, values: dict[int, float]) -> None:
        self.model.clear_hints()
        for column, value in values.items():
            self.model.add_hint(self.columns[column], round(value))

    def solve(
        self, objective: Lin | None, maximize: bool, options, on_tick=None, on_solution=None
    ) -> Outcome:
        # The callbacks only serve the web page, which runs HiGHS (ADR 003).
        self._solver = None
        model = self.model
        if objective is None:
            model.clear_objective()
        elif maximize:
            model.maximize(self._expr(objective))
        else:
            model.minimize(self._expr(objective))
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = float(options.time_limit)
        solver.parameters.random_seed = int(options.seed)
        solver.parameters.num_workers = int(options.workers)
        status = solver.solve(model)
        if status == cp_model.INFEASIBLE:
            return Outcome("impossible")
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return Outcome("inconnu")
        self._solver = solver
        value = None if objective is None else solver.objective_value
        return Outcome("optimal" if status == cp_model.OPTIMAL else "faisable", value)

    def value(self, column: int) -> float:
        if self._solver is None:
            raise RuntimeError("Aucune solution : le dernier appel à solve n'en a pas trouvé.")
        return float(self._solver.value(self.columns[column]))
