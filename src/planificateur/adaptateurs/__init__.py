"""Solver adapters (ADR 002): the only code specific to each solver.

Never imports ``cpsat`` here: the Pyodide path must not load OR-Tools. ``solveur.build``
imports the adapter it needs, when it needs it.
"""

from typing import Protocol

from planificateur.lineaire import Lin


class Backend(Protocol):
    def new_var(self, low: float, high: float, integer: bool = True) -> int:
        """A new column; returns its index."""

    def add(self, expr: Lin, low: float, high: float) -> None:
        """``low ≤ expr ≤ high`` (``expr`` is never constant: the model filters those)."""

    def hint(self, values: dict[int, float]) -> None:
        """Starting point of the next solve; replaces the previous one."""

    def solve(self, objective: Lin | None, maximize: bool, options) -> object:
        """An ``Outcome``; its value includes the objective's constant."""

    def value(self, column: int) -> float:
        """Value of a column in the last solution found."""
