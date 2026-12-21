"""The linear model: unchanged for two-team matches, groups of three for the Poussins
(ADR 005)."""

import hashlib
from dataclasses import replace
from pathlib import Path

from planificateur import config
from planificateur.modele import SeasonModel
from planificateur.objectifs import CRITERIA

ROOT = Path(__file__).parent.parent

# Recorded before the model moved from pairs to groups (ADR 005, section 3): any change
# of the two-team model — a column, a bound, a coefficient, the order — changes it.
TWO_TEAM_FINGERPRINT = "1eb27824e110bb90db47ed0b6d89abcd058442f8024d7c0f880ec625e712c1aa"


class Recorder:
    """A backend that writes down every column and constraint, in order."""

    def __init__(self):
        self.lines: list[tuple] = []
        self.columns = 0

    def new_var(self, low, high, integer=True):
        self.lines.append(("col", low, high, integer))
        self.columns += 1
        return self.columns - 1

    def add(self, expr, low, high):
        self.lines.append(("row", tuple(sorted(expr.terms.items())), expr.const, low, high))

    def hint(self, values):
        pass


def _fingerprint(season: config.Season) -> str:
    recorder = Recorder()
    model = SeasonModel(season, recorder, relax_local=True)
    for name in sorted(CRITERIA):
        if name == "varier_adversaires":
            continue  # added with three-team matches, after the fingerprint was recorded
        expr = CRITERIA[name].build(model)
        recorder.lines.append(("obj", name, tuple(sorted(expr.terms.items())), expr.const))
    return hashlib.sha256(repr(recorder.lines).encode()).hexdigest()


def _example_with_every_local_constraint() -> config.Season:
    season = config.load(ROOT / "exemples" / "saison-exemple.yaml")
    a, b, c, d, e = season.teams[:5]
    return replace(
        season,
        forbidden_pairs=frozenset({(a, b)}),
        required_pairs=frozenset({(c, d)}),
        fixed_matches=(config.FixedMatch(season.dates[3], (a, e), c),),
        previous_pairs=frozenset({frozenset((a, c)), frozenset((b, e))}),
    )


def test_two_team_model_is_unchanged():
    assert _fingerprint(_example_with_every_local_constraint()) == TWO_TEAM_FINGERPRINT


# Three-team matches -------------------------------------------------------------------


def _groups(fixtures) -> list[frozenset]:
    return [frozenset(f.teams) for f in fixtures]


def test_three_team_season_is_solved(fast):
    from conftest import trio_season

    from planificateur.resolution import solve
    from planificateur.validateur import check

    season = trio_season()
    result = solve(season, fast)
    assert result.found
    assert check(season, result.fixtures) == []
    assert all(len(f.teams) == 3 and f.helper is None for f in result.fixtures)
    assert len(set(_groups(result.fixtures))) == len(result.fixtures) == 9


def test_fully_fixed_three_team_calendar_is_feasible(fast):
    from conftest import TRIO_VALID, trio_season

    from planificateur.resolution import solve

    fixed = tuple(config.FixedMatch(f.date, f.teams) for f in TRIO_VALID)
    season = replace(trio_season(), fixed_matches=fixed)
    result = solve(season, fast)
    assert result.found
    assert sorted(_groups(result.fixtures), key=sorted) == sorted(_groups(TRIO_VALID), key=sorted)


# Six teams, three matches each; A and B play their three matches together, so the pair
# A–B meets three times: the remaining matches are forced to F–C–D, F–C–E, F–D–E.
PAIR_THRICE_DATES = [
    "01/09/2025",
    "06/10/2025",
    "10/11/2025",
    "15/12/2025",
    "19/01/2026",
    "23/02/2026",
]


def pair_thrice_season() -> config.Season:
    from conftest import trio_data

    data = trio_data(teams=6, dates=PAIR_THRICE_DATES)
    data["matchs_fixes"] = [
        {"date": "01/09/2025", "equipes": ["A", "B", "C"]},
        {"date": "06/10/2025", "equipes": ["A", "B", "D"]},
        {"date": "10/11/2025", "equipes": ["A", "B", "E"]},
    ]
    return config.parse(data)


def test_a_pair_may_meet_three_times(fast):
    from planificateur.resolution import solve
    from planificateur.validateur import check

    season = pair_thrice_season()
    result = solve(season, fast)
    assert result.found
    assert check(season, result.fixtures) == []
    assert set(_groups(result.fixtures)[3:]) == {
        frozenset("FCD"),
        frozenset("FCE"),
        frozenset("FDE"),
    }


def test_a_relaxed_forbidden_pair_is_really_free(fast):
    from conftest import trio_data

    from planificateur import diagnostic

    # A and B are forbidden together, yet two fixed trios put them together: dropping
    # the forbidden pair alone is enough (with the pair capped at one meeting once
    # relaxed, both fixed matches would have to go too).
    data = trio_data(teams=6, dates=PAIR_THRICE_DATES)
    data["matchs_fixes"] = [
        {"date": "01/09/2025", "equipes": ["A", "B", "C"]},
        {"date": "06/10/2025", "equipes": ["A", "B", "D"]},
    ]
    data["rencontres_interdites"] = [["A", "B"]]
    options = diagnostic.minimal_relaxations(config.parse(data), fast).options
    assert [s.description for s in options[0]] == [
        "A et B ne doivent jamais être dans un même match"
    ]


def test_three_team_home_rule_and_required_pair(fast):
    from conftest import trio_season

    from planificateur.resolution import solve
    from planificateur.validateur import check

    season = trio_season(
        lieux={"dates": {"20/09/2025": "Salle B"}},
        equipes_du_lieu={"Salle B": ["A"]},
        rencontres_imposees=[["A", "B"], ["A", "C"], ["A", "D"], ["A", "E"]],
        rencontres_interdites=[["B", "C"]],
    )
    result = solve(season, fast)
    assert result.found
    assert check(season, result.fixtures) == []


def test_varier_adversaires_lets_a_pair_meet_three_times(fast):
    from planificateur.resolution import solve
    from planificateur.validateur import score

    # A–B meets 3 times (2 repeats), F–C, F–D and F–E twice each (1 repeat each).
    season = replace(pair_thrice_season(), objectives=("varier_adversaires",))
    result = solve(season, fast)
    assert result.found
    (stage,) = result.stages
    assert stage.value == score(season, result.fixtures)["varier_adversaires"] == 5
    assert stage.solver_value == 5
