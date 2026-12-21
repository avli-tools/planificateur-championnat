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
# (stage, schedule, proven): a valid schedule, strictly better on that stage (ADR 003)
ScheduleCallback = Callable[[int, list[Fixture], bool], None]
_MIN_SOLVE_TIME = 1.0  # seconds left to the solver when building took the whole budget


@dataclass(frozen=True)
class Stage:
    name: str
    label: str
    value: float  # measured on the schedule by the validator (ADR 001)
    # The model's objective on the solver's last solution, same unit; equal to value
    # when proven. Not the kept schedule's when the page's is kept (ADR 003, point 9).
    solver_value: float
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
    # Web page only (ADR 003): an instant of time.monotonic() no solve goes past, and a
    # callback called regularly while a solver works.
    deadline: float | None = None
    on_tick: Callable[[], None] | None = field(default=None, compare=False, repr=False)

    def __post_init__(self) -> None:
        if self.solver not in SOLVERS:
            raise ValueError(
                f"Solveur inconnu : « {self.solver} ». Solveurs possibles : {', '.join(SOLVERS)}."
            )


def _past(options: Options) -> bool:
    return options.deadline is not None and time.monotonic() >= options.deadline


class _Reporter:
    """Sends each schedule that is valid and strictly better on the current stage.

    Only used with ``on_schedule`` (the web page): the command line skips these checks.
    """

    def __init__(self, season: Season, rules: Season, send: ScheduleCallback):
        self.season, self.rules, self.send = season, rules, send
        self.criteria: list = []
        self.best: tuple[float, ...] | None = None
        self.sent: list[Fixture] | None = None  # the page's schedule: the reference

    def _key(self, fixtures: list[Fixture]) -> tuple[float, ...]:
        """Measured values of the stages so far, smaller is better, in stage order.

        Compared as a whole: freezing a stage bounds the solver's expression, which
        may underestimate the measured value (ADR 001).
        """
        values = validateur.score(self.season, fixtures)
        return tuple(-values[c.name] if c.maximize else values[c.name] for c in self.criteria)

    def start(self, criteria: list) -> None:
        """A new stage: compare with the schedule the page shows, not with the solver's.

        The solver's schedule may be worse when measured (ADR 001) and then was not sent.
        """
        self.criteria = criteria
        self.best = self._key(self.sent) if self.sent else None

    def _check(self, fixtures: list[Fixture]) -> None:
        errors = validateur.check(self.rules, fixtures)
        if errors:
            raise RuntimeError(
                "Calendrier du modèle refusé par le validateur : " + " ; ".join(errors[:3])
            )

    def final(self, i: int, fixtures: list[Fixture], proven: bool) -> None:
        """The schedule of a solve without objective: always sent."""
        self._check(fixtures)
        self.sent = fixtures
        self.send(i, fixtures, proven)

    def offer(self, i: int, fixtures: list[Fixture], proven: bool) -> bool:
        """Send the schedule if it is strictly better; True when it was sent."""
        self._check(fixtures)
        key = self._key(fixtures)
        if self.best is None or key < self.best:
            self.best, self.sent = key, fixtures
            self.send(i, fixtures, proven)
            return True
        return False


def _measure(season: Season, name: str, divisor: int, fixtures: list[Fixture]) -> float:
    """The objective measured on the schedule: a solver's objective may understate an
    unproven solution (ADR 001). Rounded to an integer in the solver's units."""
    value = validateur.score(season, fixtures)[name]
    return round(value * divisor) / divisor


def solve(
    season: Season,
    options: Options | None = None,
    on_progress: Progress | None = None,
    on_schedule: ScheduleCallback | None = None,
    on_stage: Callable[[Stage], None] | None = None,
    rules: Season | None = None,
) -> Result:
    """Find the best schedule, optimizing the season's objectives one after the other.

    The web page (ADR 003) also passes ``on_schedule``, which receives every valid
    schedule strictly better on the current stage, even within a stage, and
    ``on_stage``, which receives each stage once its value is known. ``rules`` is the
    season the schedules are checked against (the full season for a provisional one).
    """
    options = options or Options()
    progress = on_progress or (lambda i, n, label, left: None)
    stage_done = on_stage or (lambda stage: None)
    reporter = _Reporter(season, rules or season, on_schedule) if on_schedule else None
    names = active(season)
    n = len(names)
    model = solveur.build(season, options.solver)
    result = Result(status="optimal")
    constant: dict[str, Lin] = {}  # objectives whose expression is constant: no solve
    reached: list[str] = []
    carry = 0.0

    for i, name in enumerate(names, start=1):
        if _past(options):
            result.status = "faisable"  # the deadline came: keep what was found
            break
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
        on_solution = None
        if reporter:
            reporter.start([CRITERIA[n] for n in [*reached, name]])

            def on_solution(values, i=i):
                reporter.offer(i, model.fixtures_from(values), proven=False)

        outcome = model.optimize(
            expr, criterion.maximize, replace(options, time_limit=left), on_solution
        )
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
        proven = outcome.status == "optimal"
        divisor = criterion.divisor(season)
        value = _measure(season, name, divisor, fixtures)
        if reporter and not reporter.offer(i, fixtures, proven):
            # The solver's last schedule is not strictly better than the one the page
            # shows: often equal, sometimes worse once measured (ADR 001). Keep the
            # page's: the result is the schedule shown, the stage is frozen at its value
            # and the next stage starts from it.
            fixtures = reporter.sent
            kept = _measure(season, name, divisor, fixtures)
            proven = proven and kept == value  # the proof is about the solver's last one
            value = kept
            model.start_from(fixtures)
        carry = max(0.0, budget - elapsed) if proven else 0.0
        if not proven:
            result.status = "faisable"
        result.stages.append(
            Stage(name, criterion.label, value, round(outcome.value) / divisor, proven)
        )
        reached.append(name)
        result.fixtures = fixtures
        stage_done(result.stages[-1])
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
        if reporter:
            reporter.final(len(reached), result.fixtures, outcome.status == "optimal")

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
        for name in constant:
            stage_done(stages[name])
    progress(n, n, "Terminé", 0.0)
    return result


def is_feasible(season: Season, options: Options | None = None) -> bool | None:
    """True / False, or None when the time limit is reached without an answer."""
    options = options or Options()
    outcome = solveur.build(season, options.solver).optimize(None, True, options)
    if outcome.found:
        return True
    return False if outcome.status == "impossible" else None
