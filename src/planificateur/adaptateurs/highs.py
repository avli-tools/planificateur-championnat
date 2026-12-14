"""HiGHS adapter (highspy): runs in Pyodide, no OR-Tools.

Columns and rows are buffered and handed to HiGHS in bulk before each solve: building
them one by one in Python weighs heavily in Pyodide (ADR 002).
"""

import highspy
import numpy as np

from planificateur.lineaire import Lin
from planificateur.solveur import Outcome

_Status = highspy.HighsModelStatus
_FEASIBLE_POINT = 2  # HighsInfo.primal_solution_status when a feasible solution is known
_INF = highspy.kHighsInf


def status_of(model_status, has_solution: bool) -> str:
    """Our status from HiGHS's model status and whether a feasible solution is known."""
    if model_status == _Status.kOptimal:
        return "optimal"
    if model_status in (_Status.kInfeasible, _Status.kUnboundedOrInfeasible):
        return "impossible"
    return "faisable" if has_solution else "inconnu"


def _bound(value: float) -> float:
    return max(-_INF, min(_INF, float(value)))


class HighsBackend:
    def __init__(self) -> None:
        h = self.highs = highspy.Highs()
        h.silent()  # HiGHS writes its log on the standard output otherwise
        h.setOptionValue("threads", 1)  # set once per process by HiGHS; Pyodide has none
        h.setOptionValue("mip_rel_gap", 0.0)
        h.setOptionValue("mip_abs_gap", 0.99)  # every objective is an integer
        h.setOptionValue("mip_heuristic_effort", 0.3)
        self.n_cols = 0
        self._cols: list[tuple[float, float, bool]] = []  # not yet given to HiGHS
        self._row_low: list[float] = []
        self._row_high: list[float] = []
        self._starts: list[int] = []
        self._indices: list[int] = []
        self._values: list[float] = []
        self._hint: tuple[np.ndarray, np.ndarray] | None = None
        self._solution: np.ndarray | None = None

    def new_var(self, low: float, high: float, integer: bool = True) -> int:
        self._cols.append((low, high, integer))
        self.n_cols += 1
        return self.n_cols - 1

    def add(self, expr: Lin, low: float, high: float) -> None:
        self._row_low.append(_bound(low - expr.const))
        self._row_high.append(_bound(high - expr.const))
        self._starts.append(len(self._indices))
        for column, coef in expr.terms.items():
            if coef:
                self._indices.append(column)
                self._values.append(coef)

    def _flush(self) -> None:
        h = self.highs
        if self._cols:
            count = len(self._cols)
            first = h.getNumCol()
            low = np.array([c[0] for c in self._cols], dtype=np.float64)
            high = np.array([c[1] for c in self._cols], dtype=np.float64)
            h.addCols(
                count,
                np.zeros(count),
                low,
                high,
                0,
                np.zeros(count, dtype=np.int32),
                np.array([], dtype=np.int32),
                np.array([], dtype=np.float64),
            )
            integer = [first + i for i, c in enumerate(self._cols) if c[2]]
            if integer:
                h.changeColsIntegrality(
                    len(integer),
                    np.array(integer, dtype=np.int32),
                    np.full(len(integer), 1, dtype=np.uint8),  # HighsVarType.kInteger
                )
            self._cols = []
        if self._starts:
            h.addRows(
                len(self._starts),
                np.array(self._row_low, dtype=np.float64),
                np.array(self._row_high, dtype=np.float64),
                len(self._indices),
                np.array(self._starts, dtype=np.int32),
                np.array(self._indices, dtype=np.int32),
                np.array(self._values, dtype=np.float64),
            )
            self._row_low, self._row_high, self._starts = [], [], []
            self._indices, self._values = [], []

    def hint(self, values: dict[int, float]) -> None:
        self._hint = (
            np.array(list(values), dtype=np.int32),
            np.array(list(values.values()), dtype=np.float64),
        )

    def solve(
        self, objective: Lin | None, maximize: bool, options, on_tick=None, on_solution=None
    ) -> Outcome:
        self._flush()
        self._solution = None
        h = self.highs
        h.setOptionValue("time_limit", float(options.time_limit))
        h.setOptionValue("random_seed", int(options.seed))
        # The objective first: changing it drops a starting point already given.
        n = h.getNumCol()
        h.changeColsCost(n, np.arange(n, dtype=np.int32), np.zeros(n))
        if objective is None:
            h.changeObjectiveOffset(0.0)
            h.changeObjectiveSense(highspy.ObjSense.kMinimize)
        else:
            columns = [c for c, v in objective.terms.items() if v]
            h.changeColsCost(
                len(columns),
                np.array(columns, dtype=np.int32),
                np.array([objective.terms[c] for c in columns], dtype=np.float64),
            )
            h.changeObjectiveOffset(float(objective.const))
            h.changeObjectiveSense(
                highspy.ObjSense.kMaximize if maximize else highspy.ObjSense.kMinimize
            )
        if self._hint is not None:
            indices, values = self._hint
            h.setSolution(len(indices), indices, values)
            self._hint = None  # for the next solve only (Backend.hint)
        self._run(on_tick, on_solution)

        has_solution = h.getInfo().primal_solution_status == _FEASIBLE_POINT
        status = status_of(h.getModelStatus(), has_solution)
        if status not in ("optimal", "faisable"):
            return Outcome(status)
        self._solution = np.array(h.getSolution().col_value)
        value = None if objective is None else h.getInfo().objective_function_value
        return Outcome(status, value)

    def _run(self, on_tick, on_solution) -> None:
        """``run()``, with the callbacks subscribed for this run only (ADR 003, point 10)."""
        h = self.highs
        if on_tick is None and on_solution is None:
            h.run()
            return
        error: list[BaseException] = []

        def interrupt(event) -> None:
            # Called several times a second during the MIP search: the place to stop.
            if error:
                event.data_in.user_interrupt = True
                return
            if on_tick is not None:
                try:
                    on_tick()
                except BaseException as exc:  # raised again after run()
                    error.append(exc)
                    event.data_in.user_interrupt = True

        def improving(event) -> None:
            if error or on_solution is None:
                return
            try:
                on_solution(list(event.data_out.mip_solution))
            except BaseException as exc:  # raised again after run()
                error.append(exc)

        h.cbMipInterrupt.subscribe(interrupt)
        h.cbMipImprovingSolution.subscribe(improving)
        try:
            h.run()
        finally:
            h.cbMipInterrupt.unsubscribe(interrupt)
            h.cbMipImprovingSolution.unsubscribe(improving)
        if error:
            raise error[0]

    def value(self, column: int) -> float:
        if self._solution is None:
            raise RuntimeError("Aucune solution : le dernier appel à solve n'en a pas trouvé.")
        return float(self._solution[column])
