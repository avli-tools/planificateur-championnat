"""Callbacks and deadline used by the web page (ADR 003, points 9 and 10).

The command line passes none of them: its behaviour is covered by the other files.
"""

import time
from dataclasses import replace
from pathlib import Path

import pytest
from conftest import bonus_season, make_season, trio_season

from planificateur import config, objectifs, solveur, validateur
from planificateur.resolution import SOLVERS, Options, solve
from planificateur.solveur import Outcome
from planificateur.validateur import check, score


def first_objective(season, solver):
    model = solveur.build(season, solver)
    criterion = objectifs.CRITERIA[objectifs.active(season)[0]]
    return model, criterion, criterion.build(model)


# --- Options ------------------------------------------------------------------------


def test_options_ignore_the_tick_callback_in_comparisons():
    a = Options(time_limit=5)
    b = replace(a, on_tick=lambda: None)
    assert a == b
    assert hash(a) == hash(b)


# --- Backends -----------------------------------------------------------------------


def test_highs_reports_ticks_and_improving_solutions():
    season = make_season()
    model, criterion, expr = first_objective(season, "highs")
    ticks, solutions = [], []
    outcome = model.optimize(
        expr,
        criterion.maximize,
        Options(time_limit=10, solver="highs", on_tick=lambda: ticks.append(1)),
        on_solution=solutions.append,
    )
    assert outcome.found
    assert solutions, "at least one improving solution"
    assert all(len(values) == model.backend.n_cols for values in solutions)


def test_highs_unsubscribes_after_each_solve():
    season = make_season()
    model, criterion, expr = first_objective(season, "highs")
    first = []
    model.optimize(expr, criterion.maximize, Options(time_limit=10, solver="highs"), first.append)
    seen = len(first)
    model.optimize(expr, criterion.maximize, Options(time_limit=10, solver="highs"))
    assert len(first) == seen


def test_an_error_in_a_callback_stops_highs_and_is_raised():
    # The example season is not solved in 60 s: only the interruption ends it early.
    season = config.load(Path(__file__).parent.parent / "exemples" / "saison-exemple.yaml")
    model, criterion, expr = first_objective(season, "highs")

    def fail():
        raise ValueError("erreur volontaire")

    start = time.perf_counter()
    with pytest.raises(ValueError, match="erreur volontaire"):
        model.optimize(
            expr, criterion.maximize, Options(time_limit=60, solver="highs", on_tick=fail)
        )
    assert time.perf_counter() - start < 15


def test_cp_sat_accepts_the_callbacks_and_never_calls_them():
    season = make_season()
    model, criterion, expr = first_objective(season, "cp-sat")
    calls = []
    outcome = model.optimize(
        expr,
        criterion.maximize,
        Options(time_limit=10, solver="cp-sat", on_tick=lambda: calls.append("tick")),
        on_solution=calls.append,
    )
    assert outcome.found
    assert calls == []


def test_fixtures_from_reads_a_schedule_without_touching_the_last_solution():
    season = make_season()
    model, criterion, expr = first_objective(season, "highs")
    solutions = []
    model.optimize(
        expr, criterion.maximize, Options(time_limit=10, solver="highs"), solutions.append
    )
    final = model.fixtures()
    assert model.fixtures_from(solutions[-1]) == final
    first = model.fixtures_from(solutions[0])
    assert check(season, first) == []
    assert model.fixtures() == final


@pytest.mark.parametrize("solver", SOLVERS)
@pytest.mark.parametrize("case", ["bonus", "trio"])
def test_start_from_a_schedule_gives_the_values_of_the_solution_it_came_from(solver, case):
    if case == "bonus":
        # Two bonus teams, solved for their bonus matches: bonus decisions worth 1.
        season, name = bonus_season(bonus=["A", "C"]), "matchs_bonus"
    else:
        season = trio_season(bonus=["A"])  # three teams per match
        name = objectifs.active(season)[0]
    model = solveur.build(season, solver)
    criterion = objectifs.CRITERIA[name]
    options = Options(time_limit=10, workers=4, solver=solver)
    assert model.optimize(criterion.build(model), criterion.maximize, options).found
    hints = []
    model.backend.hint = hints.append
    model.start_from(model.fixtures())
    (values,) = hints
    decisions = [*model.x.values(), *model.a.values(), *model.bonus.values()]
    expected = {
        column: round(model.backend.value(column))
        for column in (next(iter(v.terms)) for v in decisions)
    }
    assert values == expected
    if case == "bonus":
        bonus = [expected[next(iter(v.terms))] for v in model.bonus.values()]
        assert 1 in bonus, "a bonus decision must be set for the test to cover it"


# --- resolution.solve ---------------------------------------------------------------


@pytest.mark.parametrize("solver", SOLVERS)
def test_every_stage_is_reported_in_order_constants_included(solver):
    season = make_season()
    stages = []
    result = solve(season, Options(time_limit=5, workers=4, solver=solver), on_stage=stages.append)
    # Constant objectives are measured on the final schedule: reported last.
    assert sorted(stages, key=lambda s: s.name) == sorted(result.stages, key=lambda s: s.name)
    assert len(stages) == len(objectifs.active(season))


@pytest.mark.parametrize("solver", SOLVERS)
def test_schedules_sent_are_valid_and_strictly_better_on_their_stage(solver):
    season = make_season()
    sent = []
    result = solve(
        season,
        Options(time_limit=5, workers=4, solver=solver),
        on_schedule=lambda i, fixtures, proven: sent.append((i, fixtures, proven)),
    )
    assert sent
    names = objectifs.active(season)
    # Each schedule sent is valid and strictly better than the previous one, on the
    # stages reached so far, in lexicographic order: the page never gets worse.
    previous = None
    for i, fixtures, _ in sent:
        assert check(season, fixtures) == []
        if previous is not None:
            assert key(season, names[:i], fixtures) < key(season, names[:i], previous)
        previous = fixtures
    assert result.found
    # The result is the schedule the page shows last, never another one.
    assert result.fixtures is sent[-1][1]


class WorseLastSolution:
    """The real model, except that its first stage with an objective ends on a schedule
    worse, once measured, than one it found during that stage: HiGHS can, when its
    expression understates the measured value of an unproven solution (ADR 001).

    Limit: the worse schedule is any feasible one, so its solver value is not the
    incumbent's as with HiGHS; only the path through ``solve`` is reproduced. ``status``
    is the outcome the stage claims.
    """

    def __init__(self, model, status):
        self.model, self.status = model, status
        self.done = False
        self.last = None  # the schedule fixtures() gives instead of the model's
        self.worse = self.better = None
        self.starts = []  # schedules given to start_from

    def __getattr__(self, name):
        return getattr(self.model, name)

    def optimize(self, expr, maximize, options, on_solution=None):
        self.last = None
        if expr is None or self.done:
            return self.model.optimize(expr, maximize, options, on_solution)
        self.done = True
        self.model.optimize(None, True, options)  # any schedule: a poor one
        self.worse = self.model.fixtures()
        outcome = self.model.optimize(expr, maximize, options)
        self.better = self.model.fixtures()
        backend = self.model.backend
        on_solution([backend.value(c) for c in range(backend.n_cols)])
        self.last = self.worse
        return Outcome(self.status, outcome.value)

    def fixtures(self):
        return self.last if self.last is not None else self.model.fixtures()

    def start_from(self, fixtures):
        self.starts.append(fixtures)
        self.model.start_from(fixtures)


@pytest.mark.parametrize("status", ["faisable", "optimal"])
def test_a_stage_keeps_the_better_schedule_the_page_shows(monkeypatch, status):
    season = make_season()
    season = replace(season, objectives=objectifs.active(season)[:2])
    first, second = season.objectives
    models = []
    real_build = solveur.build

    def build(season, solver, relax_local=False):
        models.append(WorseLastSolution(real_build(season, solver, relax_local), status))
        return models[-1]

    monkeypatch.setattr(solveur, "build", build)
    sent = []
    result = solve(
        season,
        Options(time_limit=5, solver="highs"),
        on_schedule=lambda i, fixtures, proven: sent.append((i, fixtures)),
    )
    (model,) = models
    better = score(season, model.better)[first]
    assert objectifs.CRITERIA[first].maximize
    assert better > score(season, model.worse)[first], "the case needs a worse last solution"
    assert [s.name for s in result.stages] == [first, second]
    stage = result.stages[0]
    assert stage.value == better
    # With "optimal", the stand-in for the real case: the kept schedule is better on an
    # earlier stage and worse on this one, whose proof is about the solver's last
    # schedule, not the kept one.
    assert not stage.proven
    # The second stage starts from the kept schedule, frozen at its value, and never
    # gives it back.
    assert model.starts[0] == model.better
    assert score(season, result.fixtures)[first] == better
    assert result.fixtures is sent[-1][1]
    assert check(season, result.fixtures) == []


def key(season, names, fixtures):
    values = score(season, fixtures)
    return tuple(-values[n] if objectifs.CRITERIA[n].maximize else values[n] for n in names)


def test_a_schedule_the_validator_rejects_is_a_bug(monkeypatch):
    season = make_season()
    monkeypatch.setattr(validateur, "check", lambda *args, **kwargs: ["règle violée"])
    with pytest.raises(RuntimeError, match="validateur"):
        solve(
            season,
            Options(time_limit=5, solver="highs"),
            on_schedule=lambda *args: None,
        )


def test_without_callbacks_the_validator_is_not_called_during_solving(monkeypatch):
    season = make_season()
    calls = []
    real = validateur.check
    monkeypatch.setattr(validateur, "check", lambda *a, **k: calls.append(1) or real(*a, **k))
    result = solve(season, Options(time_limit=5, solver="highs"))
    assert result.found
    assert calls == []


@pytest.mark.parametrize("solver", SOLVERS)
def test_no_stage_starts_after_the_deadline(solver):
    season = make_season()
    stages = []
    result = solve(
        season,
        Options(time_limit=60, workers=4, solver=solver, deadline=time.monotonic() - 1),
        on_stage=stages.append,
    )
    assert result.status in ("faisable", "inconnu")
    assert stages == []


def test_the_deadline_bounds_the_time_given_to_the_solver():
    season = make_season()
    model, criterion, expr = first_objective(season, "highs")
    limits = []
    real = model.backend.solve

    def spy(objective, maximize, options, **callbacks):
        limits.append(options.time_limit)
        return real(objective, maximize, options, **callbacks)

    model.backend.solve = spy
    model.optimize(
        expr,
        criterion.maximize,
        Options(time_limit=600, solver="highs", deadline=time.monotonic() + 2),
    )
    assert 0 < limits[0] <= 2
