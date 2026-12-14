"""Lexicographic solving: each objective is optimized, then frozen, before the next one.

Solver-independent: the model comes from ``solveur.build`` (CP-SAT or HiGHS). The
objectives and their order come from the season (``objectifs.active``).
"""

import math
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace

from planificateur import solveur, validateur
from planificateur.calendrier import Fixture
from planificateur.config import Season
from planificateur.lineaire import Lin
from planificateur.objectifs import CRITERIA, active
from planificateur.solveur import SOLVERS

__all__ = ["SOLVERS", "Options", "Result", "Stage", "is_feasible", "solve"]

# (stage, stage count, label, seconds left at most in the global budget)
Progress = Callable[[int, int, str, float], None]
_MIN_SOLVE_TIME = 1.0  # seconds left to the solver when building took the whole budget


@dataclass(frozen=True)
class Stage:
    name: str
    label: str
    value: float  # measured on the schedule by the validator (ADR 001)
    solver_value: float  # the model's objective, same unit: equal to value when proven
    proven: bool  # True when the solver proved this value optimal


@dataclass
class Result:
    status: str  # "optimal", "faisable", "impossible" or "inconnu"
    fixtures: list[Fixture] = field(default_factory=list)
    stages: list[Stage] = field(default_factory=list)

    @property
    def found(self) -> bool:
        return self.status in ("optimal", "faisable")


@dataclass(frozen=True)
class Options:
    time_limit: float = 30.0  # seconds per objective; time left by a proven one carries on
    seed: int = 0
    workers: int = 0  # 0: all available cores (CP-SAT only; HiGHS always uses one)
    solver: str = "cp-sat"

    def __post_init__(self) -> None:
        if self.solver not in SOLVERS:
            raise ValueError(
                f"Solveur inconnu : « {self.solver} ». Solveurs possibles : {', '.join(SOLVERS)}."
            )


def solve(
    season: Season, options: Options | None = None, on_progress: Progress | None = None
) -> Result:
    """Find the best schedule, optimizing the season's objectives one after the other."""
    options = options or Options()
    progress = on_progress or (lambda i, n, label, left: None)
    names = active(season)
    n = len(names)
    model = solveur.build(season, options.solver)
    result = Result(status="optimal")
    constant: dict[str, Lin] = {}  # objectives whose expression is constant: no solve
    reached: list[str] = []
    carry = 0.0

    for i, name in enumerate(names, start=1):
        criterion = CRITERIA[name]
        progress(i, n, criterion.label, options.time_limit * (n - i + 1) + carry)
        budget = options.time_limit + carry
        start = time.perf_counter()  # building the objective counts in its budget
        expr = criterion.build(model)
        if expr.is_constant():
            constant[name] = expr
            reached.append(name)
            carry = max(0.0, budget - (time.perf_counter() - start))
            continue
        left = max(_MIN_SOLVE_TIME, budget - (time.perf_counter() - start))
        outcome = model.optimize(expr, criterion.maximize, replace(options, time_limit=left))
        elapsed = time.perf_counter() - start
        if outcome.status == "impossible":
            if result.fixtures:
                # Only reachable if the model and the validator disagree on a frozen value:
                # keep the schedule found, which the caller checks with the validator.
                result.status = "faisable"
                break
            progress(n, n, "Terminé", 0.0)
            return Result(status="impossible")
        if not outcome.found:
            result.status = "faisable"  # keep the previous stage's schedule
            break
        fixtures = model.fixtures()
        # Measured on the schedule: a solver's objective may understate an unproven solution.
        divisor = criterion.divisor(season)
        measured = validateur.score(season, fixtures)[name]
        value = round(measured * divisor) / divisor  # an integer in the solver's units
        proven = outcome.status == "optimal"
        carry = max(0.0, budget - elapsed) if proven else 0.0
        if not proven:
            result.status = "faisable"
        result.stages.append(
            Stage(name, criterion.label, value, round(outcome.value) / divisor, proven)
        )
        reached.append(name)
        result.fixtures = fixtures
        # Freeze this objective before optimizing the next one.
        bound = round(value * divisor)
        if criterion.maximize:
            model.add(expr, bound, math.inf)
        else:
            model.add(expr, -math.inf, bound)

    if not result.fixtures:
        # No objective called the solver, or none answered in time.
        if result.status == "faisable":
            progress(n, n, "Terminé", 0.0)
            return Result(status="inconnu")
        outcome = model.optimize(None, True, options)
        if not outcome.found:
            progress(n, n, "Terminé", 0.0)
            return Result(status="impossible" if outcome.status == "impossible" else "inconnu")
        result.fixtures = model.fixtures()
        if outcome.status != "optimal":
            result.status = "faisable"

    if constant:
        values = validateur.score(season, result.fixtures)
        stages = {s.name: s for s in result.stages}
        for name, expr in constant.items():
            criterion = CRITERIA[name]
            divisor = criterion.divisor(season)
            stages[name] = Stage(
                name, criterion.label, values[name], expr.const / divisor, proven=True
            )
        result.stages = [stages[name] for name in reached]
    progress(n, n, "Terminé", 0.0)
    return result


def is_feasible(season: Season, options: Options | None = None) -> bool | None:
    """True / False, or None when the time limit is reached without an answer."""
    options = options or Options()
    outcome = solveur.build(season, options.solver).optimize(None, True, options)
    if outcome.found:
        return True
    return False if outcome.status == "impossible" else None
