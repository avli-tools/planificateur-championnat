"""Lexicographic solving: each objective is optimized, then frozen, before the next one.

Solver-independent: the model comes from ``solveur.build`` (CP-SAT or HiGHS).
"""

from dataclasses import dataclass, field

from planificateur import solveur, validateur
from planificateur.calendrier import Fixture
from planificateur.config import Season
from planificateur.solveur import SOLVERS

__all__ = ["SOLVERS", "Options", "Result", "Stage", "is_feasible", "solve"]


@dataclass(frozen=True)
class Stage:
    label: str
    value: float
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
    time_limit: float = 30.0  # seconds, per stage
    seed: int = 0
    workers: int = 0  # 0: all available cores (CP-SAT only; HiGHS always uses one)
    solver: str = "cp-sat"

    def __post_init__(self) -> None:
        if self.solver not in SOLVERS:
            raise ValueError(
                f"Solveur inconnu : « {self.solver} ». Solveurs possibles : {', '.join(SOLVERS)}."
            )


def solve(season: Season, options: Options | None = None) -> Result:
    """Find the best schedule, optimizing the objectives one after the other (see README)."""
    options = options or Options()
    model = solveur.build(season, options.solver)
    result = Result(status="optimal")
    for spec in solveur.STAGES:
        expr = model.objective(spec.name)
        outcome = model.optimize(expr, spec.maximize, options)
        if outcome.status == "impossible":
            return Result(status="impossible")
        if not outcome.found:
            if not result.fixtures:
                return Result(status="inconnu")
            result.status = "faisable"  # keep the previous stage's schedule
            break
        fixtures = model.fixtures()
        # Measured on the schedule: a solver's objective may understate an unproven solution.
        divisor = spec.divisor(season)
        value = spec.measure(validateur.summarize(season, fixtures))
        value = round(value * divisor) / divisor  # an integer in the solver's units
        proven = outcome.status == "optimal"
        if not proven:
            result.status = "faisable"
        result.stages.append(Stage(spec.label, value, proven))
        result.fixtures = fixtures
        # Freeze this objective before optimizing the next one.
        bound = round(value * divisor)
        model.add(expr >= bound if spec.maximize else expr <= bound)
    return result


def is_feasible(season: Season, options: Options | None = None) -> bool | None:
    """True / False, or None when the time limit is reached without an answer."""
    options = options or Options()
    outcome = solveur.build(season, options.solver).optimize(None, True, options)
    if outcome.found:
        return True
    return False if outcome.status == "impossible" else None
