"""Objectives: the solver must reach the same optimum as an exhaustive search."""

import functools
import itertools
from dataclasses import replace

import pytest
from conftest import make_data, make_season

from planificateur import config
from planificateur.calendrier import Fixture
from planificateur.objectifs import CRITERIA, active
from planificateur.resolution import solve
from planificateur.validateur import check, score

# Four teams, two matches each, four dates: 12^4 = 20 736 schedules to enumerate.
# 01/09 is a Monday, 03/09 a Wednesday, 20/09 a Saturday, 30/09 a Tuesday.
TINY = {
    "params": {"matchs_par_equipe": 2},
    "equipes": ["A", "B", "C", "D"],
    "dates": ["01/09/2025", "03/09/2025", "20/09/2025", "30/09/2025"],
}


def key(season, fixtures):
    """The active objectives in priority order, as numbers to maximize."""
    values = score(season, fixtures)
    return tuple(
        values[name] if CRITERIA[name].maximize else -values[name] for name in active(season)
    )


@functools.cache  # shared by both solvers' runs; Season is frozen, hence hashable
def brute_force_best(season):
    choices = [
        (a, b, o)
        for a, b in itertools.combinations(season.teams, 2)
        for o in season.teams
        if o not in (a, b)
    ]
    best = None
    for combination in itertools.product(choices, repeat=len(season.dates)):
        fixtures = [
            Fixture(date, a, b, o)
            for date, (a, b, o) in zip(season.dates, combination, strict=True)
        ]
        if check(season, fixtures):
            continue
        k = key(season, fixtures)
        if best is None or k > best:
            best = k
    return best


def tiny(**extra):
    params = {**TINY["params"], **extra.pop("params", {})}
    previous = extra.pop("previous", None)
    season = make_season(params, **{k: v for k, v in TINY.items() if k != "params"}, **extra)
    if previous:
        season = replace(season, previous_pairs=frozenset(frozenset(p) for p in previous))
    return season


CASES = {
    "libre": {},
    "indisponibilite": {"indisponibilites": {"03/09/2025": ["A"]}},
    "presences": {"presences_imposees": {"01/09/2025": ["A"], "03/09/2025": ["B"]}},
    "plafond": {"params": {"plafond_ecart_matchs": 10}},
    "lieux": {
        "lieux": {"dates": {"20/09/2025": "Salle B"}},
        "deplacements_longs": {"Salle B": ["A", "B"]},
        "equipes_du_lieu": {"Salle B": ["C"]},
    },
    "saison_precedente": {"previous": ["AB", "CD", "AC"]},
    "ordre_v1": {
        "objectifs": [
            "ecart_engagements",
            "ecart_matchs",
            "ecart_engagements_equipes",
            "ecart_matchs_equipes",
            "regularite",
        ],
        "params": {"plafond_ecart_matchs": 1000},
    },
}


@pytest.mark.parametrize("extra", CASES.values(), ids=CASES.keys())
def test_solver_matches_exhaustive_search(extra, fast):
    season = tiny(**extra)
    best = brute_force_best(season)

    result = solve(season, fast)
    assert result.status == "optimal"
    assert check(season, result.fixtures) == []
    assert [stage.name for stage in result.stages] == list(active(season))
    assert key(season, result.fixtures) == pytest.approx(best)
    signed = tuple(s.value if CRITERIA[s.name].maximize else -s.value for s in result.stages)
    assert signed == pytest.approx(best)


# Version 2 forms: reserve dates, bonus teams, helps omitted or none, two matches a date.
# Schedules are enumerated date by date: on a reserve date, 0 to C matches.


@functools.cache
def brute_force_best_v2(season):
    pairs = list(itertools.combinations(season.teams, 2))
    best = None

    def visit(i, fixtures, played, used):
        nonlocal best
        if i == len(season.dates):
            if not check(season, fixtures):
                k = key(season, fixtures)
                best = k if best is None or k > best else best
            return
        date = season.dates[i]
        capacity = season.matches_on(date)
        sizes = range(capacity + 1) if date in season.reserve else [capacity]
        for size in sizes:
            for combo in itertools.combinations([p for p in pairs if p not in used], size):
                teams = [t for p in combo for t in p]
                most = season.matches_per_team
                if len(set(teams)) < len(teams) or any(
                    played[t] >= most + (t in season.bonus) for t in teams
                ):
                    continue
                helpers = [None]
                if season.has_helpers and size:
                    helpers = [t for t in season.teams if t not in teams]
                for helper in helpers:
                    for t in teams:
                        played[t] += 1
                    here = [Fixture(date, a, b, helper) for a, b in combo]
                    visit(i + 1, fixtures + here, played, used | set(combo))
                    for t in teams:
                        played[t] -= 1

    visit(0, [], dict.fromkeys(season.teams, 0), frozenset())
    return best


LOOSE = {"charge_matchs": {"maximum": 3, "jours": 31}}
WEEKS = ["01/09/2025", "03/09/2025", "10/09/2025", "20/09/2025", "30/09/2025"]


def four_teams(helps):
    params = {**LOOSE, **({} if helps is None else {"aides_par_equipe": helps})}
    data = make_data(
        params, equipes=["A", "B", "C", "D"], dates=WEEKS[:3], dates_de_reserve=WEEKS[3:]
    )
    data["bonus"] = ["A", "B"]
    if helps == 0:
        del data["parametres"]["charge_engagements"]
    return config.parse(data)


V2_CASES = {
    "aides_omises": lambda: four_teams(None),
    "sans_aide": lambda: four_teams(0),
    "une_aide": lambda: four_teams(1),
    "deux_matchs_par_date": lambda: config.parse(
        make_data(
            LOOSE,
            dates=[{"01/09/2025": 2}, "08/09/2025"],
            dates_de_reserve=[{"15/09/2025": 2}, "29/09/2025"],
            bonus=["A", "B"],
        )
    ),
}


@pytest.mark.parametrize("build", V2_CASES.values(), ids=V2_CASES.keys())
def test_solver_matches_exhaustive_search_on_version_2_forms(build, fast):
    season = build()
    best = brute_force_best_v2(season)

    result = solve(season, fast)
    assert result.status == "optimal"
    assert check(season, result.fixtures) == []
    assert key(season, result.fixtures) == pytest.approx(best)
    for stage in result.stages:
        assert stage.solver_value == pytest.approx(stage.value), stage.name


def test_stage_values_agree_with_independent_score(fast):
    season = make_season()
    result = solve(season, fast)
    values = score(season, result.fixtures)
    assert [stage.name for stage in result.stages] == list(active(season))
    for stage in result.stages:
        assert stage.value == pytest.approx(values[stage.name]), stage.name
        if stage.proven:
            assert stage.solver_value == pytest.approx(stage.value), stage.name


def test_labels_are_french_sentences(fast):
    result = solve(make_season(), fast)
    assert all(stage.label and stage.label[0].isupper() for stage in result.stages)
    assert len({stage.label for stage in result.stages}) == len(result.stages)


def test_every_criterion_has_an_independent_score():
    from test_validateur import VALID

    from planificateur.objectifs import CRITERIA
    from planificateur.validateur import score

    assert set(score(make_season(), VALID)) == set(CRITERIA)
