"""The two solvers: same answers, and the HiGHS path runs without OR-Tools (for Pyodide).

Most of the behaviour is covered by the other test files, which run once per solver
through the ``fast`` fixture. This file adds what only makes sense across solvers.
"""

import os
import subprocess
import sys
import textwrap
import time
from pathlib import Path

import highspy
import pytest
from conftest import DAILY, make_data, make_season

from planificateur import config
from planificateur.adaptateurs.highs import status_of
from planificateur.objectifs import CRITERIA, active
from planificateur.resolution import SOLVERS, Options, is_feasible, solve
from planificateur.validateur import check

ROOT = Path(__file__).parent.parent
EXAMPLE = ROOT / "exemples" / "saison-exemple.yaml"
EVERY_THIRD_DAY = [f"{day:02d}/09/2025" for day in range(1, 30, 3)]  # 10 dates


def test_solvers_are_cp_sat_and_highs():
    assert SOLVERS == ("cp-sat", "highs")


def test_unknown_solver_is_rejected():
    with pytest.raises(ValueError, match="cp-sat, highs"):
        Options(solver="gurobi")


def assert_consistent(result, season):
    """``optimal`` exactly when every stage was solved and proven."""
    if result.found:
        n_stages = len(active(season))
        proven = len(result.stages) == n_stages and all(s.proven for s in result.stages)
        assert (result.status == "optimal") == proven, result


# Status mapping --------------------------------------------------------------------------

S = highspy.HighsModelStatus


@pytest.mark.parametrize(
    ("model_status", "has_solution", "expected"),
    [
        (S.kOptimal, True, "optimal"),
        (S.kInfeasible, False, "impossible"),
        (S.kUnboundedOrInfeasible, False, "impossible"),
        (S.kTimeLimit, True, "faisable"),
        (S.kTimeLimit, False, "inconnu"),
        (S.kInterrupt, False, "inconnu"),
    ],
)
def test_highs_status_mapping(model_status, has_solution, expected):
    assert status_of(model_status, has_solution) == expected


# Same answers ----------------------------------------------------------------------------

AGREEMENT_CASES = {
    "base": {},
    "indisponibilites": {
        "indisponibilites": {"01/09/2025": ["A", "B"], "15/09/2025": ["C"], "29/09/2025": ["E"]}
    },
    "rencontres": {
        "rencontres_imposees": [["A", "C"]],
        "rencontres_interdites": [["B", "D"]],
    },
    "match_fixe": {"matchs_fixes": [{"date": "15/09/2025", "equipes": ["B", "E"]}]},
    "tous_contre_tous": {
        "params": {"matchs_par_equipe": 4, "charge_matchs": {"maximum": 4, "jours": 31}},
        "dates": EVERY_THIRD_DAY,
    },
    "impossible": {"indisponibilites": {"01/09/2025": ["C", "D", "E"]}},
    "lieux": {
        "lieux": {"dates": {"08/09/2025": "Salle B", "22/09/2025": "Salle B"}},
        "deplacements_longs": {"Salle B": ["C", "D"]},
        "equipes_du_lieu": {"Salle B": ["A", "E"]},
    },
    "jours_et_plafond": {
        "params": {"plafond_ecart_matchs": 10},
        "dates": ["01/09/2025", "04/09/2025", "13/09/2025", "18/09/2025", "26/09/2025"],
    },
    "ordre_v1": {
        "objectifs": ["ecart_engagements", "ecart_matchs", "regularite"],
    },
}


@pytest.mark.parametrize("case", AGREEMENT_CASES.values(), ids=AGREEMENT_CASES.keys())
def test_solvers_agree(case):
    """Both prove optimality and reach the same value at every stage."""
    case = dict(case)
    season = make_season(case.pop("params", None), **case)
    results = {
        name: solve(season, Options(time_limit=30, workers=4, solver=name)) for name in SOLVERS
    }
    cp_sat, highs = results["cp-sat"], results["highs"]
    assert highs.status == cp_sat.status
    assert cp_sat.status in ("optimal", "impossible")
    assert_consistent(highs, season)
    assert [s.name for s in highs.stages] == [s.name for s in cp_sat.stages]
    for mine, theirs in zip(highs.stages, cp_sat.stages, strict=True):
        if mine.name == "regularite":
            assert mine.value == pytest.approx(theirs.value)
        else:
            assert mine.value == theirs.value, mine.name  # integers: no tolerance
    if highs.found:
        assert check(season, highs.fixtures) == []


def test_highs_with_different_thread_counts_in_one_process():
    """HiGHS sets up its thread pool once per process: changing ``workers`` must not break."""
    season = make_season()
    for workers in (1, 2, 0):
        result = solve(season, Options(time_limit=10, workers=workers, solver="highs"))
        assert result.status == "optimal"


def test_highs_is_deterministic_with_a_seed():
    season = make_season(indisponibilites={"08/09/2025": ["A"]})
    options = Options(time_limit=10, workers=1, seed=0, solver="highs")
    assert solve(season, options).fixtures == solve(season, options).fixtures


@pytest.mark.parametrize("solver", SOLVERS)
def test_is_feasible_returns_none_without_an_answer(solver, monkeypatch):
    """Out of time before any answer: neither True nor False."""
    from planificateur import solveur

    real_build = solveur.build

    def build(season, name, relax_local=False):
        model = real_build(season, name, relax_local)
        model.optimize = lambda expr, maximize, options: solveur.Outcome("inconnu")
        return model

    monkeypatch.setattr(solveur, "build", build)
    assert is_feasible(make_season(), Options(time_limit=1, solver=solver)) is None


# Runs without OR-Tools -------------------------------------------------------------------

WITHOUT_ORTOOLS = textwrap.dedent(
    """
    import sys
    import tempfile
    from pathlib import Path

    class BlockOrTools:
        def find_spec(self, name, path=None, target=None):
            if name == "ortools" or name.startswith("ortools."):
                raise ImportError("ortools est absent, comme dans Pyodide")

    sys.meta_path.insert(0, BlockOrTools())

    from planificateur import cli, config, diagnostic
    from planificateur.resolution import Options, is_feasible, solve
    from planificateur import validateur

    options = Options(time_limit=10, solver="highs")
    feasible = config.parse({SEASON!r})
    result = solve(feasible, options)
    assert result.status == "optimal", result.status
    assert validateur.check(feasible, result.fixtures) == []

    # Local relaxation.
    impossible = config.parse({IMPOSSIBLE!r})
    assert is_feasible(impossible, options) is False
    diagnosis = diagnostic.diagnose(impossible, options)
    assert diagnosis.fallback is not None and diagnosis.fallback.found

    # Structural problem: only the load limits can help.
    structural = config.parse({STRUCTURAL!r})
    assert diagnostic.diagnose(structural, options).structural

    # Command line.
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "saison.yaml"
        path.write_text({YAML!r}, encoding="utf-8")
        assert cli.main([str(path), "-t", "10", "--solveur", "highs"]) == cli.OK

    print("ok")
    """
)

SMALL_YAML = """\
saison: Petite saison
equipes: [A, B, C, D, E]
parametres:
  matchs_par_equipe: 2
  charge_matchs: {maximum: 2, jours: 31}
  charge_engagements: {maximum: 3, jours: 7}
dates: [01/09/2025, 08/09/2025, 15/09/2025, 22/09/2025, 29/09/2025]
"""


def test_highs_path_never_imports_ortools():
    script = WITHOUT_ORTOOLS.format(
        SEASON=make_data(),
        IMPOSSIBLE=make_data(indisponibilites={"01/09/2025": ["C", "D", "E"]}),
        STRUCTURAL=make_data({"charge_engagements": {"maximum": 2, "jours": 7}}, dates=DAILY),
        YAML=SMALL_YAML,
    )
    run = subprocess.run(
        [sys.executable, "-c", script], capture_output=True, text=True, timeout=300
    )
    assert run.returncode == 0, run.stderr
    assert run.stdout.strip().endswith("ok")


# The example season ----------------------------------------------------------------------

# CP-SAT on the example with one core, as a browser tab would have (decided 2026-12-14):
# bench/reference.py, 1 worker, 60 s per objective, the default objectives of version 2,
# keyed by objective name. Measured on 2026-12-14 (361 s; stages 3, 4 and 6 unproven).
REFERENCE: dict[str, float] | None = {
    "ecart_matchs": 12,
    "ecart_matchs_equipes": 206,
    "jours": 36,
    "regularite": 608.4,
    "ecart_engagements": 5,
    "ecart_engagements_equipes": 136,
}
TOTAL_BUDGET = 90  # seconds shared by the objectives, leaving room under 2 minutes


@pytest.fixture
def one_core():
    """Pin the process to one core, as in a browser tab."""
    before = os.sched_getaffinity(0)
    os.sched_setaffinity(0, {min(before)})
    yield
    os.sched_setaffinity(0, before)


@pytest.mark.lent
def test_highs_respects_the_time_limit(one_core):
    season = config.load(EXAMPLE)
    start = time.perf_counter()
    result = solve(season, Options(time_limit=1, workers=1, solver="highs"))
    elapsed = time.perf_counter() - start
    assert elapsed < len(active(season)) * 1 + 15  # one second per stage, plus building
    assert result.status != "impossible"
    assert_consistent(result, season)
    if result.found:
        assert check(season, result.fixtures) == []


@pytest.mark.lent
def test_highs_meets_the_acceptance_criteria(one_core):
    """At least as good as CP-SAT on one core (regularity within 10 % on a tie), under 2 min."""
    if REFERENCE is None:
        pytest.fail("Valeurs de référence de la version 2 pas encore mesurées")
    season = config.load(EXAMPLE)
    start = time.perf_counter()
    per_stage = TOTAL_BUDGET // len(active(season))
    result = solve(season, Options(time_limit=per_stage, workers=1, solver="highs"))
    elapsed = time.perf_counter() - start

    assert result.found
    assert_consistent(result, season)
    assert check(season, result.fixtures) == []
    names = active(season)
    assert [s.name for s in result.stages] == list(names)
    signed = tuple(s.value if CRITERIA[s.name].maximize else -s.value for s in result.stages)
    assert set(REFERENCE) == set(names)
    reference = tuple(REFERENCE[n] if CRITERIA[n].maximize else -REFERENCE[n] for n in names)
    # Lexicographic up to regularity, which may be 10 % worse when everything before it
    # ties; the objectives after regularity are not compared.
    assert "regularite" in names, "l'exemple doit garder l'objectif de régularité"
    at = names.index("regularite")
    assert signed[:at] >= reference[:at]
    if signed[:at] == reference[:at]:
        assert -signed[at] <= 1.10 * -reference[at]
    assert elapsed < 120


# Lexicographic solving -----------------------------------------------------------------


def spy_on_optimize(monkeypatch, answer=None):
    """Record each solve's time limit; ``answer(call, real)`` may replace its outcome."""
    from planificateur import solveur

    real_build, limits = solveur.build, []

    def build(season, name, relax_local=False):
        model = real_build(season, name, relax_local)
        real = model.optimize

        def optimize(expr, maximize, options, on_solution=None):
            limits.append(options.time_limit)
            outcome = real(expr, maximize, options, on_solution)
            return answer(len(limits), outcome) if answer else outcome

        model.optimize = optimize
        return model

    monkeypatch.setattr(solveur, "build", build)
    return limits


@pytest.mark.parametrize("solver", SOLVERS)
def test_time_left_by_a_proven_stage_goes_to_the_next(solver, monkeypatch):
    limits = spy_on_optimize(monkeypatch)
    progress = []
    result = solve(
        make_season(),
        Options(time_limit=5, workers=4, solver=solver),
        on_progress=lambda *step: progress.append(step),
    )
    assert result.status == "optimal"
    assert limits[0] <= 5 < limits[1] < 10
    n = len(active(make_season()))
    assert [step[:2] for step in progress] == [(i, n) for i in range(1, n + 1)] + [(n, n)]
    assert progress[-1][2] == "Terminé"


@pytest.mark.parametrize("solver", SOLVERS)
def test_a_stage_without_answer_keeps_the_previous_schedule(solver, monkeypatch):
    from planificateur.solveur import Outcome

    spy_on_optimize(monkeypatch, lambda call, real: real if call == 1 else Outcome("inconnu"))
    season = make_season()
    result = solve(season, Options(time_limit=5, workers=4, solver=solver))
    assert result.status == "faisable"
    assert len(result.stages) == 1
    assert check(season, result.fixtures) == []
