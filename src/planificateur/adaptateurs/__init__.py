"""Solver adapters (ADR 002): the only code specific to each solver.

Never imports ``cpsat`` here: the Pyodide path must not load OR-Tools. ``solveur.build``
imports the adapter it needs, when it needs it.
"""

from collections.abc import Callable
from typing import Protocol

from planificateur.lineaire import Lin


class Backend(Protocol):
    def new_var(self, low: float, high: float, integer: bool = True) -> int:
        """A new column; returns its index."""

    def add(self, expr: Lin, low: float, high: float) -> None:
        """``low ≤ expr ≤ high`` (``expr`` is never constant: the model filters those)."""

    def hint(self, values: dict[int, float]) -> None:
        """Starting point of the next solve; replaces the previous one."""

    def solve(
        self,
        objective: Lin | None,
        maximize: bool,
        options,
        on_tick: Callable[[], None] | None = None,
        on_solution: Callable[[list[float]], None] | None = None,
    ) -> object:
        """An ``Outcome``; its value includes the objective's constant.

        ``on_tick`` is called regularly while the solver works, ``on_solution`` with every
        improving solution (all columns), for this solve only (ADR 003). A backend may
        never call them; an exception raised by one stops the solve and is raised again.
        """

    def value(self, column: int) -> float:
        """Value of a column in the last solution found."""
