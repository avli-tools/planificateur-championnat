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
from conftest import make_data, make_season

from planificateur import config
from planificateur.modele_highs import status_of
from planificateur.resolution import SOLVERS, Options, is_feasible, solve
from planificateur.validateur import check

ROOT = Path(__file__).parent.parent
EXAMPLE = ROOT / "exemples" / "saison-exemple.yaml"
EVERY_THIRD_DAY = [f"{day:02d}/09/2025" for day in range(1, 30, 3)]  # 10 dates
DAILY = ["01/09/2025", "02/09/2025", "03/09/2025", "04/09/2025", "05/09/2025"]
N_STAGES = 5


def test_solvers_are_cp_sat_and_highs():
    assert SOLVERS == ("cp-sat", "highs")


def test_unknown_solver_is_rejected():
    with pytest.raises(ValueError, match="cp-sat, highs"):
        Options(solver="gurobi")


def assert_consistent(result):
    """``optimal`` exactly when every stage was solved and proven."""
    if result.found:
        proven = len(result.stages) == N_STAGES and all(s.proven for s in result.stages)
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
    assert_consistent(highs)
    values = [s.value for s in highs.stages]
    reference = [s.value for s in cp_sat.stages]
    assert values[:4] == reference[:4]  # integers: no tolerance
    assert values[4:] == pytest.approx(reference[4:])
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

# CP-SAT on the example with one core, as a browser tab would have: bench/reference.py,
# OR-Tools 9.15, 1 worker, 60 s per stage (299 s in all), 2026-12-14. Stages 2 to 5 are not
# proven optimal. Decided on 2026-12-14: HiGHS is compared with CP-SAT on one core.
# For the record, 8 workers gave (5, 12, 153, 259, 668.4) in 191 s.
REFERENCE = (5, 12, 128, 252, 771.6)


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
    assert elapsed < N_STAGES * 1 + 15  # five stages, plus building the model
    assert result.status != "impossible"
    assert_consistent(result)
    if result.found:
        assert check(season, result.fixtures) == []


@pytest.mark.lent
def test_highs_meets_the_acceptance_criteria(one_core):
    """At least as good as CP-SAT on one core (regularity within 10 % on a tie), under 2 min."""
    if REFERENCE is None:
        pytest.fail("Valeurs de référence pas encore mesurées")
    season = config.load(EXAMPLE)
    start = time.perf_counter()
    # 20 s per stage: at most 100 s of solving, the rest for building the model.
    result = solve(season, Options(time_limit=20, workers=1, solver="highs"))
    elapsed = time.perf_counter() - start

    assert result.found
    assert_consistent(result)
    assert check(season, result.fixtures) == []
    values = tuple(s.value for s in result.stages)
    assert len(values) == N_STAGES
    # Lexicographic: the four gap stages at least as good as the reference...
    assert values[:4] >= tuple(REFERENCE[:4])
    # ...and, when they tie, regularity within 10 %.
    if values[:4] == tuple(REFERENCE[:4]):
        assert values[4] <= 1.10 * REFERENCE[4]
    assert elapsed < 120
