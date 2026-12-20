"""The independent checker must itself catch every kind of broken rule."""

from dataclasses import replace

import pytest
from conftest import NO_HELPER, bonus_season, d, make_season, variable_season

from planificateur import config
from planificateur.calendrier import Fixture
from planificateur.validateur import check, score, summarize

# A valid hand-made schedule for the base season (5 teams, 2 matches, 1 help each).
VALID = [
    Fixture(d("01/09/2025"), "A", "B", "E"),
    Fixture(d("08/09/2025"), "C", "D", "A"),
    Fixture(d("15/09/2025"), "A", "E", "B"),
    Fixture(d("22/09/2025"), "B", "C", "D"),
    Fixture(d("29/09/2025"), "D", "E", "C"),
]


def with_line(index: int, **changes) -> list[Fixture]:
    fixtures = list(VALID)
    fixtures[index] = replace(fixtures[index], **changes)
    return fixtures


def test_valid_schedule_passes():
    assert check(make_season(), VALID) == []


def test_summary():
    summary = summarize(make_season(), VALID)
    a = summary.teams[0]
    assert a.matches == [d("01/09/2025"), d("15/09/2025")]
    assert a.helped == [d("08/09/2025")]
    assert a.engagement_gap == 7
    assert a.match_gap == 14
    assert summary.engagement_gap == 7
    assert summary.match_gap == 14
    # Season of 28 days, 2 matches: ideal positions at 28/3 and 56/3 days.
    assert a.regularity == pytest.approx(abs(0 - 28 / 3) + abs(14 - 56 / 3))


@pytest.mark.parametrize(
    ("fixtures", "expected"),
    [
        (with_line(0, helper="A"), "A aide et joue le même soir"),
        (with_line(0, team2="Z"), "équipe inconnue « Z »"),
        (with_line(0, date=d("02/09/2025")), "ne fait pas partie de la saison"),
        (VALID[:4], "0 match(s) au lieu de 1"),
        (with_line(4, team1="A", team2="B"), "A et B se rencontrent 2 fois"),
        (with_line(4, team1="A", team2="B"), "A joue 3 match(s) au lieu de 2"),
        (with_line(4, helper="E"), "E aide et joue le même soir"),
        (with_line(4, helper="A"), "A aide 2 fois au lieu de 1"),
    ],
)
def test_structural_violations(fixtures, expected):
    assert any(expected in p for p in check(make_season(), fixtures)), check(
        make_season(), fixtures
    )


def test_unavailability_violation():
    season = make_season(indisponibilites={"08/09/2025": ["A"]})  # A helps that day
    assert check(season, VALID) == ["A est engagée le 08/09/2025 alors qu'elle est indisponible."]


def test_forced_presence_violation():
    season = make_season(presences_imposees={"08/09/2025": ["E"]})
    assert check(season, VALID) == ["E devait jouer le 08/09/2025."]


def test_forbidden_pair_violation():
    season = make_season(rencontres_interdites=[["B", "A"]])
    assert check(season, VALID) == ["A et B s'affrontent alors que c'est interdit."]


def test_fixed_match_violations():
    season = make_season(
        matchs_fixes=[
            {"date": "01/09/2025", "equipes": ["A", "C"]},
            {"date": "08/09/2025", "equipes": ["C", "D"], "aide": "B"},
        ]
    )
    problems = check(season, VALID)
    assert "Le match fixé A – C du 01/09/2025 n'y est pas." in problems
    assert "B devait aider le 08/09/2025." in problems


def test_match_load_violation():
    season = make_season({"charge_matchs": {"maximum": 1, "jours": 15}})
    problems = check(season, VALID)
    # A plays on 01/09 and 15/09 (14 days apart): two matches in fewer than 15 days.
    assert "A joue 2 matchs en moins de 15 jours : 01/09/2025, 15/09/2025." in problems


def test_engagement_load_violation():
    season = make_season({"charge_engagements": {"maximum": 1, "jours": 8}})
    problems = check(season, VALID)
    assert "A a 2 engagements en moins de 8 jours : 01/09/2025, 08/09/2025." in problems
    assert check(make_season({"charge_engagements": {"maximum": 1, "jours": 7}}), VALID) == []


def test_required_pair_violation():
    season = make_season(rencontres_imposees=[["C", "A"], ["A", "B"]])
    assert check(season, VALID) == ["A et C devaient s'affronter."]


# v2 (docs/specification-v2.md) ----------------------------------------------------------

VENUE_B = {
    "lieux": {"dates": {"15/09/2025": "Salle B"}},
    "deplacements_longs": {"Salle B": ["D", "E"]},
}


def test_score_of_every_objective():
    # VALID: every date is a Monday; match gaps A 14, B 21, C 14, D 21, E 14;
    # engagement gaps A 7, B 7, C 7, D 7, E 14.
    values = score(make_season(), VALID)
    assert values["ecart_matchs"] == 14
    assert values["ecart_matchs_equipes"] == 84
    assert values["deplacements"] == 0
    assert values["jours"] == 15  # each team: 3 engagements, all on Mondays
    assert values["nouvelles_affiches"] == 0
    assert values["regularite"] == pytest.approx(summarize(make_season(), VALID).regularity)
    assert values["ecart_engagements"] == 7
    assert values["ecart_engagements_equipes"] == 42


def test_score_caps_match_gaps():
    values = score(make_season({"plafond_ecart_matchs": 10}), VALID)
    assert values["ecart_matchs"] == 10
    assert values["ecart_matchs_equipes"] == 50
    # The cap applies to matches only: E keeps its 14 days between engagements.
    assert values["ecart_engagements"] == 7
    assert values["ecart_engagements_equipes"] == 42


def test_score_counts_long_trips_including_helpers():
    # 15/09 at Salle B: A–E play, B helps; E has to avoid Salle B (D is not there).
    assert score(make_season(**VENUE_B), VALID)["deplacements"] == 1
    season = make_season(
        lieux={"dates": {"08/09/2025": "Salle B"}}, **{"deplacements_longs": {"Salle B": ["A"]}}
    )
    assert score(season, VALID)["deplacements"] == 1  # A helps on 08/09


def test_score_counts_repeated_pairs():
    season = replace(make_season(), previous_pairs=frozenset({frozenset("AB"), frozenset("AC")}))
    assert score(season, VALID)["nouvelles_affiches"] == 1  # A–B on 01/09; A–C not played


def test_score_counts_the_most_frequent_weekday():
    # Same teams, but 08/09 moved to Tuesday 09/09.
    season = make_season(
        dates=["01/09/2025", "09/09/2025", "15/09/2025", "22/09/2025", "29/09/2025"]
    )
    fixtures = with_line(1, date=d("09/09/2025"))
    # C, D play and A helps on a Tuesday: each keeps 2 Mondays out of 3.
    assert score(season, fixtures)["jours"] == 2 + 3 + 2 + 2 + 3


def test_home_team_violation():
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}}, equipes_du_lieu={"Salle B": ["C", "D"]}
    )
    problems = check(season, VALID)
    assert len(problems) == 1
    assert "15/09/2025" in problems[0] and "Salle B" in problems[0]
    assert "C, D" in problems[0]
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}}, equipes_du_lieu={"Salle B": ["E"]}
    )
    assert check(season, VALID) == []
    # B only helps on 15/09: a helper does not count as a home team.
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}}, equipes_du_lieu={"Salle B": ["B"]}
    )
    assert len(check(season, VALID)) == 1


# Other leagues -----------------------------------------------------------------------------


def test_variable_dates_without_helpers_pass():
    season = variable_season()
    assert check(season, NO_HELPER) == []


def test_a_helper_where_there_is_none_is_reported():
    fixtures = list(NO_HELPER)
    fixtures[2] = replace(fixtures[2], helper="B")
    (problem,) = check(variable_season(), fixtures)
    assert "08/09/2025" in problem
    assert "aide" in problem


def test_wrong_number_of_matches_on_a_busy_date_is_reported():
    fixtures = [*NO_HELPER[:1], *NO_HELPER[2:], Fixture(d("08/09/2025"), "B", "D", None)]
    problems = check(variable_season(), fixtures)
    assert any("01/09/2025" in p and "au lieu de 2" in p for p in problems), problems


# Surplus dates and bonus matches ----------------------------------------------------------


BONUS = [*VALID, Fixture(d("06/10/2025"), "A", "C", "E")]


def test_bonus_match_passes():
    season = bonus_season(bonus=["A", "C"])
    assert check(season, BONUS) == []
    assert score(season, BONUS)["matchs_bonus"] == 2
    assert check(season, VALID) == []  # the surplus date may stay empty


def test_extra_match_without_bonus_is_reported():
    problems = check(bonus_season(bonus=["A"]), BONUS)
    assert any("C" in p and "3 matchs au lieu de 2" in p for p in problems), problems


# A helper on a date with two matches is counted once ------------------------------------

TWO_ON_FIRST = [
    Fixture(d("01/09/2025"), "A", "B", "E"),
    Fixture(d("01/09/2025"), "C", "D", "E"),
    Fixture(d("08/09/2025"), "A", "E", "B"),
    Fixture(d("15/09/2025"), "C", "E", "D"),
    Fixture(d("22/09/2025"), "B", "D", "A"),
]


def two_on_first(**sections):
    # Six places for five matches: 29/09 is a reserve date and stays empty.
    dates = [{"01/09/2025": 2}, "08/09/2025", "15/09/2025", "22/09/2025"]
    return make_season(dates=dates, dates_de_reserve=["29/09/2025"], **sections)


def test_helper_of_a_busy_date_counts_once():
    season = two_on_first(
        lieux={"dates": {"01/09/2025": "Salle B"}}, deplacements_longs={"Salle B": ["E"]}
    )
    assert check(season, TWO_ON_FIRST) == []
    values = score(season, TWO_ON_FIRST)
    assert values["deplacements"] == 1
    # All Mondays: A, B, D and E have three engagements each (E helps once for both
    # matches of 01/09), C plays twice and never helps.
    assert values["jours"] == 3 + 3 + 2 + 3 + 3


def test_engagement_load_applies_to_matches_without_helpers():
    season = variable_season()
    season = replace(season, engagement_load=config.Load(1, 8))
    problems = check(season, NO_HELPER)
    assert any("A" in p and "01/09/2025" in p for p in problems), problems


# Home teams on a date with two matches --------------------------------------------------


def test_every_match_at_the_venue_needs_a_home_team():
    season = variable_season(
        lieux={"dates": {"01/09/2025": "Salle B"}}, equipes_du_lieu={"Salle B": ["A"]}
    )
    (problem,) = check(season, NO_HELPER)
    assert "C" in problem and "D" in problem and "Salle B" in problem


# Three-team matches (ADR 005) ----------------------------------------------------------


def test_fixture_teams_has_two_or_three_names():
    from conftest import trio

    assert Fixture(d("01/09/2025"), "A", "B", "C").teams == ("A", "B")
    assert trio("01/09/2025", "A", "B", "C").teams == ("A", "B", "C")
    with pytest.raises(TypeError):
        Fixture(d("01/09/2025"), "A", "B", None, "C")  # team3 is keyword-only


def test_valid_three_team_schedule_passes():
    from conftest import TRIO_VALID, trio_season

    assert check(trio_season(), TRIO_VALID) == []


def test_three_team_summary_counts_the_third_team():
    from conftest import TRIO_VALID, trio_season

    summary = summarize(trio_season(), TRIO_VALID)
    assert [len(t.matches) for t in summary.teams] == [3] * 9
    assert summary.teams[2].matches == [d("06/09/2025"), d("18/10/2025"), d("15/11/2025")]


def _trio_with(index: int, **changes):
    from conftest import TRIO_VALID

    fixtures = list(TRIO_VALID)
    fixtures[index] = replace(fixtures[index], **changes)
    return fixtures


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"team3": None}, "06/09/2025 : le match A – B a 2 équipes au lieu de 3."),
        ({"team3": "A"}, "06/09/2025 : A figure deux fois dans le même match."),
        ({"team3": "Z"}, "06/09/2025 : équipe inconnue « Z »."),
        ({"helper": "D"}, "06/09/2025 : équipe aide « D » alors que les matchs à trois"),
    ],
)
def test_broken_three_team_match(changes, expected):
    from conftest import trio_season

    assert any(expected in m for m in check(trio_season(), _trio_with(0, **changes)))


def test_two_team_season_rejects_a_third_team():
    problems = check(make_season(), with_line(0, team3="C"))
    assert "01/09/2025 : le match A – B – C a 3 équipes au lieu de 2." in problems


def test_same_trio_twice_is_reported_but_a_pair_may_meet_again():
    from conftest import trio, trio_season

    # A, B and C replay on 29/11 instead of A, E, I.
    twice = _trio_with(8, team2="B", team3="C")
    problems = check(trio_season(), twice)
    assert "A, B et C jouent ensemble 2 fois." in problems
    # A and B meet again, with D: not a broken rule by itself.
    again = [*_trio_with(8, team2="B", team3="D")]
    assert not any("ensemble" in p or "se rencontrent" in p for p in check(trio_season(), again))
    assert trio("01/09/2025", "A", "B", "D").teams == ("A", "B", "D")


def test_three_team_pair_rules_look_inside_each_match():
    from conftest import TRIO_VALID, trio_season

    season = trio_season(rencontres_interdites=[["C", "A"]], rencontres_imposees=[["B", "D"]])
    problems = check(season, TRIO_VALID)
    assert "A et C sont dans un même match alors que c'est interdit." in problems
    assert "B et D devaient jouer dans un même match." in problems
    met = trio_season(rencontres_imposees=[["E", "A"]])
    assert check(met, TRIO_VALID) == []


def test_three_team_fixed_match_compares_the_whole_trio():
    from conftest import TRIO_VALID, trio_season

    season = replace(
        trio_season(),
        fixed_matches=(
            config.FixedMatch(d("06/09/2025"), ("A", "B", "C")),
            config.FixedMatch(d("20/09/2025"), ("G", "H", "A")),
        ),
    )
    assert check(season, TRIO_VALID) == ["Le match fixé G – H – A du 20/09/2025 n'y est pas."]


def test_three_team_home_team_message_names_the_three_teams():
    from conftest import TRIO_VALID, trio_season

    season = trio_season(
        lieux={"dates": {"20/09/2025": "Salle B"}}, equipes_du_lieu={"Salle B": ["A"]}
    )
    assert check(season, TRIO_VALID) == [
        "20/09/2025 (Salle B) : le match G – H – I n'oppose aucune équipe du lieu (A)."
    ]


def test_three_team_score_counts_previous_pairs_and_bonus_matches():
    from conftest import TRIO_VALID, trio_season

    season = replace(
        trio_season(),
        previous_pairs=frozenset({frozenset("AB"), frozenset("BC"), frozenset("AI")}),
    )
    # A – B – C holds two previous pairs, A – E – I one.
    assert score(season, TRIO_VALID)["nouvelles_affiches"] == 3


def test_three_team_score_counts_repeated_pairs():
    from conftest import TRIO_VALID, trio, trio_season

    assert score(trio_season(), TRIO_VALID)["varier_adversaires"] == 0
    # A – E – I becomes A – B – D: A–B and A–D meet twice, one repeat each.
    changed = [*TRIO_VALID[:8], trio("29/11/2025", "A", "B", "D")]
    assert score(trio_season(), changed)["varier_adversaires"] == 2
    assert score(make_season(), VALID)["varier_adversaires"] == 0


def test_three_team_extra_match_names_the_bonus_rule_without_a_reserve_date():
    from conftest import TRIO_VALID, trio, trio_season

    # A replaces I in the 20/09 trio: A plays four matches, I two.
    fixtures = [*TRIO_VALID[:2], trio("20/09/2025", "A", "G", "H"), *TRIO_VALID[3:]]
    problems = check(trio_season(), fixtures)
    rule = "A joue 4 matchs au lieu de 3 : seule une équipe de « bonus »"
    assert any(rule in p for p in problems), problems
