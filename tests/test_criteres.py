"""The v2 objectives and the venue rule, solved by each solver (docs/specification-v2.md).

Every schedule is re-checked by the independent validator, and every stage value is
compared with the validator's own score of that schedule.
"""

import pytest
from conftest import DAILY, RESERVE, d, make_season

from planificateur import diagnostic
from planificateur.objectifs import active
from planificateur.resolution import is_feasible, solve
from planificateur.validateur import check, score


def solved(season, fast):
    result = solve(season, fast)
    assert result.status == "optimal", result.status
    assert check(season, result.fixtures) == []
    values = score(season, result.fixtures)
    names = [stage.name for stage in result.stages]
    assert names == list(active(season))
    for stage in result.stages:
        assert stage.value == pytest.approx(values[stage.name]), stage
        # The solver's own objective, in the same unit: catches a wrong model whose
        # schedule happens to be measured right (spec, « valeur du solveur »).
        assert stage.proven
        assert stage.solver_value == pytest.approx(stage.value), stage
    return result


def value(result, name):
    return next(stage.value for stage in result.stages if stage.name == name)


# Order of the objectives -----------------------------------------------------------------


def test_default_order_skips_objectives_without_data(fast):
    result = solved(make_season(), fast)
    assert [stage.name for stage in result.stages] == [
        "ecart_matchs",
        "ecart_matchs_equipes",
        "jours",
        "regularite",
        "ecart_engagements",
        "ecart_engagements_equipes",
    ]


def test_custom_order(fast):
    season = make_season(objectifs=["ecart_engagements", "regularite"])
    result = solved(season, fast)
    assert [stage.name for stage in result.stages] == ["ecart_engagements", "regularite"]
    # Engagement gap first, as in version 1: 7 days with weekly dates.
    assert value(result, "ecart_engagements") == 7


def test_no_objective_still_gives_a_valid_schedule(fast):
    result = solved(make_season(objectifs=[]), fast)
    assert result.stages == []
    assert len(result.fixtures) == 5


def test_objective_without_data_is_skipped_even_when_listed(fast):
    result = solved(make_season(objectifs=["deplacements", "jours"]), fast)
    assert [stage.name for stage in result.stages] == ["jours"]


# Two orders with disjoint optimums (checked by enumeration): Salle B on the first two
# dates, A and B must avoid it. Each order must reach its own optimum.
ORDER_CASE = {
    "lieux": {"dates": {"01/09/2025": "Salle B", "08/09/2025": "Salle B"}},
    "deplacements_longs": {"Salle B": ["A", "B"]},
}


def test_gaps_before_trips(fast):
    result = solved(make_season(objectifs=["ecart_matchs", "deplacements"], **ORDER_CASE), fast)
    assert value(result, "ecart_matchs") == 14
    assert value(result, "deplacements") == 1


def test_trips_before_gaps(fast):
    result = solved(make_season(objectifs=["deplacements", "ecart_matchs"], **ORDER_CASE), fast)
    assert value(result, "deplacements") == 0
    assert value(result, "ecart_matchs") == 7


# (#2) Gap cap ----------------------------------------------------------------------------


def test_gap_above_the_cap_earns_nothing(fast):
    capped = solved(make_season({"plafond_ecart_matchs": 7}), fast)
    assert value(capped, "ecart_matchs") == 7
    assert value(capped, "ecart_matchs_equipes") == 35  # 5 teams × 7


# Irregular dates where the cap changes what the next objectives can reach (enumerated).
IRREGULAR = ["01/09/2025", "05/09/2025", "15/09/2025", "17/09/2025", "01/10/2025"]


def test_cap_leaves_room_for_the_next_objectives(fast):
    capped = solved(make_season({"plafond_ecart_matchs": 10}, dates=IRREGULAR), fast)
    assert value(capped, "ecart_matchs") == 10
    assert value(capped, "ecart_matchs_equipes") == 50
    assert value(capped, "ecart_engagements_equipes") == 44


def test_default_cap_is_21_days(fast):
    # Without a cap the sum would be 84: 79 proves that 21 applies by default.
    result = solved(make_season(dates=IRREGULAR), fast)
    assert value(result, "ecart_matchs") == 12
    assert value(result, "ecart_matchs_equipes") == 79
    assert value(result, "ecart_engagements_equipes") == 40


# (#3) Venues -----------------------------------------------------------------------------


def test_long_trips_are_avoided_when_possible(fast):
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}},
        deplacements_longs={"Salle B": ["D", "E"]},
    )
    result = solved(season, fast)
    assert value(result, "deplacements") == 0
    on_b = next(f for f in result.fixtures if f.date == d("15/09/2025"))
    assert {on_b.team1, on_b.team2, on_b.helper}.isdisjoint({"D", "E"})


def test_long_trip_kept_when_forced(fast):
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}},
        deplacements_longs={"Salle B": ["D"]},
        presences_imposees={"15/09/2025": ["D"]},
    )
    assert value(solved(season, fast), "deplacements") == 1


def test_home_teams_play_every_match_at_their_venue(fast):
    season = make_season(
        lieux={"dates": {"08/09/2025": "Salle B", "22/09/2025": "Salle B"}},
        equipes_du_lieu={"Salle B": ["A", "B"]},
    )
    result = solved(season, fast)
    for f in result.fixtures:
        if season.venue(f.date) == "Salle B":
            assert {f.team1, f.team2} & {"A", "B"}


def test_home_teams_all_unavailable_is_impossible(fast):
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}},
        equipes_du_lieu={"Salle B": ["A", "B"]},
        indisponibilites={"15/09/2025": ["A", "B"]},
    )
    assert is_feasible(season, fast) is False
    checks = diagnostic.quick_checks(season)
    assert any("15/09/2025" in c and "Salle B" in c for c in checks)
    options = diagnostic.minimal_relaxations(season, fast).options
    assert len(options[0]) == 1
    descriptions = {option[0].description for option in options}
    assert any("Salle B" in text and "15/09/2025" in text for text in descriptions)


# (#4) Weekdays ---------------------------------------------------------------------------


def test_weekdays_are_optimized(fast):
    # Mon, Thu, Sat, Thu, Fri: the optimum (enumerated) differs from the one that would
    # count matches only.
    dates = ["01/09/2025", "04/09/2025", "13/09/2025", "18/09/2025", "26/09/2025"]
    result = solved(make_season({"plafond_ecart_matchs": 10}, dates=dates), fast)
    assert value(result, "ecart_matchs") == 10
    assert value(result, "ecart_matchs_equipes") == 50
    assert value(result, "jours") == 6
    assert value(result, "regularite") == 53.0
    assert value(result, "ecart_engagements") == 3
    assert value(result, "ecart_engagements_equipes") == 34


def test_weekdays_are_spread(fast):
    # Monday to Friday: every team can have its 3 engagements on 3 different weekdays.
    season = make_season(dates=DAILY, objectifs=["jours"])
    assert value(solved(season, fast), "jours") == 5


def test_weekdays_when_every_date_is_a_monday(fast):
    assert value(solved(make_season(objectifs=["jours"]), fast), "jours") == 15


# (#5) Previous season --------------------------------------------------------------------


def test_new_pairs_preferred(fast):
    from dataclasses import replace

    # 5 teams, 2 matches each: 5 of the 10 pairs are played. If last season used the
    # 5 pairs of a cycle A-B-C-D-E-A, the other cycle A-C-E-B-D-A avoids them all.
    previous = frozenset(frozenset(p) for p in ("AB", "BC", "CD", "DE", "EA"))
    season = replace(make_season(objectifs=["nouvelles_affiches"]), previous_pairs=previous)
    result = solved(season, fast)
    assert value(result, "nouvelles_affiches") == 0
    assert all(frozenset((f.team1, f.team2)) not in previous for f in result.fixtures)


# Other leagues -----------------------------------------------------------------------------


def test_without_helpers(fast):
    from conftest import no_helper_data

    from planificateur import config

    season = config.parse(no_helper_data())
    assert "ecart_engagements" not in active(season)
    assert "ecart_engagements_equipes" not in active(season)
    result = solved(season, fast)
    assert {f.helper for f in result.fixtures} == {None}
    assert len(result.fixtures) == 4


def test_variable_matches_per_date(fast):
    from collections import Counter

    from conftest import VARIABLE_DATES, no_helper_data

    from planificateur import config

    season = config.parse(no_helper_data(VARIABLE_DATES))
    result = solved(season, fast)
    per_date = Counter(f.date for f in result.fixtures)
    assert per_date == {d("01/09/2025"): 2, d("08/09/2025"): 1, d("15/09/2025"): 1}
    first = [f for f in result.fixtures if f.date == d("01/09/2025")]
    assert len({t for f in first for t in (f.team1, f.team2)}) == 4


# Surplus dates and bonus matches ----------------------------------------------------------

LOOSE = {"charge_matchs": {"maximum": 3, "jours": 31}}


def test_a_surplus_date_stays_empty(fast):
    season = make_season(dates_de_reserve=RESERVE)
    assert "matchs_bonus" not in active(season)
    result = solved(season, fast)
    assert len(result.fixtures) == 5
    # Only the reserve date may stay empty: every mandatory date is played.
    assert d("06/10/2025") not in {f.date for f in result.fixtures}


def test_bonus_teams_fill_the_surplus_date(fast):
    season = make_season(LOOSE, dates_de_reserve=RESERVE, bonus=["A", "B", "C"])
    assert active(season)[0] == "matchs_bonus"
    result = solved(season, fast)
    # Six places to fill with 10 ordinary participations: two bonus ones, an even number.
    assert value(result, "matchs_bonus") == 2
    assert len(result.fixtures) == 6
    plays = {t: sum(t in (f.team1, f.team2) for f in result.fixtures) for t in "ABCDE"}
    assert plays["D"] == plays["E"] == 2
    assert sorted(plays[t] for t in "ABC") == [2, 3, 3]
    # Six dates played, five teams: each helps once or twice.
    helps = {t: sum(f.helper == t for f in result.fixtures) for t in "ABCDE"}
    assert sorted(helps.values()) == [1, 1, 1, 1, 2]


def test_bonus_comes_after_the_objectives_listed_before_it(fast):
    season = make_season(
        LOOSE, dates_de_reserve=RESERVE, bonus=["A", "B"], objectifs=["regularite"]
    )
    result = solved(season, fast)
    assert [stage.name for stage in result.stages] == ["regularite"]
    assert len(result.fixtures) in (5, 6)


def test_one_match_per_team_has_no_gap_to_optimize(fast):
    from conftest import no_helper_data

    from planificateur import config

    data = no_helper_data(["01/09/2025", "08/09/2025"])
    data["parametres"]["matchs_par_equipe"] = 1
    season = config.parse(data)
    assert "ecart_matchs" not in active(season)
    assert "ecart_matchs_equipes" not in active(season)
    solved(season, fast)


# Three-team matches (ADR 005) ----------------------------------------------------------


def test_varier_adversaires_has_data_only_when_a_pair_can_meet_again():
    from dataclasses import replace

    from conftest import trio_season

    from planificateur.objectifs import CRITERIA

    has_data = CRITERIA["varier_adversaires"].has_data
    assert has_data(trio_season())
    assert not has_data(make_season())  # two teams per match: a pair plays once
    one = replace(trio_season(), matches_per_team=1)
    assert not has_data(one)
    assert has_data(replace(one, bonus=frozenset("AB")))


def test_three_team_objectives_match_the_validator(fast):
    from dataclasses import replace

    from conftest import trio_season

    # The two objectives that count pairs inside trios; solved() compares the solver's
    # value with the validator's.
    previous = frozenset(frozenset(p) for p in ("AB", "BC", "CA", "DE"))
    season = replace(
        trio_season(objectifs=["nouvelles_affiches", "varier_adversaires"]),
        previous_pairs=previous,
    )
    result = solved(season, fast)
    assert value(result, "nouvelles_affiches") == 0
    assert value(result, "varier_adversaires") == 0
