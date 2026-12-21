"""Two rules for home teams (ADR 006): ``equipes_du_lieu``, every match at the venue has
one of them; ``matchs_dans_le_lieu``, each of them plays at least one match there."""

from dataclasses import replace

import pytest
from conftest import d, make_data, make_season, no_helper_data, trio_season
from test_validateur import VALID

from planificateur import config, diagnostic
from planificateur.resolution import solve
from planificateur.solveur import local_constraints
from planificateur.validateur import check, violations

TWO_AT_B = {"dates": {"15/09/2025": "Salle B", "22/09/2025": "Salle B"}}


# --- Configuration --------------------------------------------------------------------------


def test_the_new_key_is_read_by_venue():
    season = make_season(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["A", "C"]})
    assert season.home_once == {"Salle B": frozenset({"A", "C"})}
    assert season.home_teams == {}


def test_without_the_key_nobody_has_to_play_anywhere():
    assert make_season().home_once == {}


def test_unknown_team_or_venue_in_the_new_key():
    with pytest.raises(config.ConfigError) as error:
        config.parse(make_data(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["Z"]}))
    assert any("« Z »" in e and "matchs_dans_le_lieu" in e for e in error.value.errors)
    with pytest.raises(config.ConfigError) as error:
        config.parse(make_data(lieux=TWO_AT_B, matchs_dans_le_lieu={"Sale B": ["A"]}))
    assert any("Sale B" in e and "Salle B" in e for e in error.value.errors)


def test_dates_of_a_venue():
    season = make_season(lieux=TWO_AT_B)
    assert season.venue_dates_of("Salle B") == (d("15/09/2025"), d("22/09/2025"))
    assert season.venue_dates_of("Cazard") == (d("01/09/2025"), d("08/09/2025"), d("29/09/2025"))


# --- Validator ------------------------------------------------------------------------------
# VALID: 01/09 A–B, 08/09 C–D, 15/09 A–E (B helps), 22/09 B–C, 29/09 D–E.


def test_each_listed_team_plays_at_the_venue():
    season = make_season(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["A", "C"]})
    assert check(season, VALID) == []


def test_a_team_that_never_plays_there_is_reported_with_the_dates_of_the_venue():
    season = make_season(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["D"]})
    (v,) = violations(season, VALID)
    assert v.message == "D ne joue aucun match à Salle B."
    assert v.teams == ("D",)
    assert v.dates == (d("15/09/2025"), d("22/09/2025"))


def test_helping_there_is_not_playing_there():
    # B helps on 15/09 and plays on 01/09 and 22/09: with Salle B on 15/09 only, B never
    # plays there.
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}}, matchs_dans_le_lieu={"Salle B": ["B"]}
    )
    assert check(season, VALID) == ["B ne joue aucun match à Salle B."]


def test_the_rule_does_not_ask_every_match_to_have_a_home_team():
    # A plays at Salle B on 15/09; the match of 22/09 (B–C) has no listed team: fine.
    season = make_season(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["A"]})
    assert check(season, VALID) == []


def test_the_new_rule_comes_after_the_old_one():
    season = make_season(
        lieux=TWO_AT_B,
        equipes_du_lieu={"Salle B": ["D"]},
        matchs_dans_le_lieu={"Salle B": ["D"]},
    )
    messages = check(season, VALID)
    assert messages[-1] == "D ne joue aucun match à Salle B."
    assert all("équipe du lieu" in m for m in messages[:-1]) and len(messages) == 3


def test_a_relaxed_couple_is_not_checked():
    season = make_season(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["D"]})
    relaxed = replace(season, home_once_exempt=frozenset({("D", "Salle B")}))
    assert check(relaxed, VALID) == []


def test_at_three_being_one_of_the_three_is_enough():
    from conftest import TRIO_VALID

    # TRIO_VALID plays G – H – I on 20/09.
    season = trio_season(
        lieux={"dates": {"20/09/2025": "Salle B"}}, matchs_dans_le_lieu={"Salle B": ["H"]}
    )
    assert check(season, TRIO_VALID) == []
    season = trio_season(
        lieux={"dates": {"20/09/2025": "Salle B"}}, matchs_dans_le_lieu={"Salle B": ["A"]}
    )
    assert check(season, TRIO_VALID) == ["A ne joue aucun match à Salle B."]


# --- Model ----------------------------------------------------------------------------------


def test_the_solver_sends_each_listed_team_to_the_venue(fast):
    season = make_season(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["D", "E"]})
    result = solve(season, fast)
    assert result.found and check(season, result.fixtures) == []
    for team in ("D", "E"):
        assert any(season.venue(f.date) == "Salle B" and team in f.teams for f in result.fixtures)


def test_the_solver_sends_a_team_to_a_three_team_match_at_the_venue(fast):
    season = trio_season(
        lieux={"dates": {"20/09/2025": "Salle B"}}, matchs_dans_le_lieu={"Salle B": ["A"]}
    )
    result = solve(season, fast)
    assert result.found and check(season, result.fixtures) == []


def test_local_constraints_list_each_couple_after_the_home_team_rule():
    season = make_season(
        lieux=TWO_AT_B,
        equipes_du_lieu={"Salle B": ["A"]},
        matchs_dans_le_lieu={"Salle B": ["E", "C"]},
    )
    kinds = [(c.kind, c.item) for c in local_constraints(season)]
    once = [item for kind, item in kinds if kind == "match_dans_le_lieu"]
    assert once == [("C", "Salle B"), ("E", "Salle B")]  # order of the teams
    assert kinds.index(("match_dans_le_lieu", ("C", "Salle B"))) > max(
        i for i, (kind, _) in enumerate(kinds) if kind == "equipe_du_lieu"
    )
    (c,) = [c for c in local_constraints(season) if c.item == ("C", "Salle B")]
    assert c.description == "C joue au moins un match à Salle B"


# --- Quick checks ---------------------------------------------------------------------------


def test_quick_checks_pass_on_a_feasible_season():
    season = make_season(lieux=TWO_AT_B, matchs_dans_le_lieu={"Salle B": ["A", "C"]})
    assert diagnostic.quick_checks(season) == []


def test_a_venue_without_any_date():
    all_at_b = {"dates": {t: "Salle B" for t in make_data()["dates"]}}
    season = make_season(lieux=all_at_b, matchs_dans_le_lieu={"Cazard": ["A"]})
    assert diagnostic.quick_checks(season) == [
        "A doit jouer au moins un match à Cazard, mais aucune date n'y a lieu."
    ]


def test_a_team_unavailable_at_every_date_of_the_venue():
    season = make_season(
        lieux=TWO_AT_B,
        matchs_dans_le_lieu={"Salle B": ["A"]},
        indisponibilites={"15/09/2025": ["A"], "22/09/2025": ["A"]},
    )
    assert (
        "A doit jouer au moins un match à Salle B, mais y est indisponible à toutes les "
        "dates (15/09/2025, 22/09/2025)." in diagnostic.quick_checks(season)
    )


def test_more_venues_than_matches():
    season = make_season(
        lieux={"dates": {"01/09/2025": "S1", "08/09/2025": "S2", "15/09/2025": "S3"}},
        matchs_dans_le_lieu={"S1": ["A"], "S2": ["A"], "S3": ["A"]},
    )
    assert "A doit jouer dans 3 lieux, mais joue au plus 2 matchs." in diagnostic.quick_checks(
        season
    )


def test_more_teams_than_places_at_the_venue():
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}},
        matchs_dans_le_lieu={"Salle B": ["A", "B", "C"]},
    )
    assert "Salle B n'a que 2 places, mais 3 équipes doivent y jouer." in (
        diagnostic.quick_checks(season)
    )


def test_quick_checks_skip_relaxed_couples():
    season = make_season(
        lieux=TWO_AT_B,
        matchs_dans_le_lieu={"Salle B": ["A"]},
        indisponibilites={"15/09/2025": ["A"], "22/09/2025": ["A"]},
    )
    relaxed = replace(season, home_once_exempt=frozenset({("A", "Salle B")}))
    assert diagnostic.quick_checks(relaxed) == []


# --- Diagnostic -----------------------------------------------------------------------------


def test_the_diagnostic_may_drop_the_rule_for_one_team(fast):
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}},
        matchs_dans_le_lieu={"Salle B": ["A"]},
        indisponibilites={"15/09/2025": ["A"]},
    )
    assert not solve(season, fast).found
    options = diagnostic.minimal_relaxations(season, fast).options
    (option,) = [o for o in options if o[0].kind == "match_dans_le_lieu"]
    assert [c.description for c in option] == ["A joue au moins un match à Salle B"]
    relaxed = diagnostic.without(season, option)
    assert relaxed.home_once_exempt == {("A", "Salle B")}
    result = solve(relaxed, fast)
    assert result.found and check(relaxed, result.fixtures) == []


# --- Reserve dates and bonus teams (ADR 006, section 1) -----------------------------------


def _bonus_data(**sections):
    """Four teams, two matches each, a reserve date and two bonus teams, no helper."""
    data = no_helper_data()
    data["parametres"]["charge_matchs"] = {"maximum": 3, "jours": 31}
    data.update(dates_de_reserve=["29/09/2025"], bonus=["A", "B"], **sections)
    return data


def test_a_bonus_match_on_a_reserve_date_of_the_venue_counts(fast):
    season = config.parse(
        _bonus_data(
            lieux={"dates": {"29/09/2025": "Salle R"}}, matchs_dans_le_lieu={"Salle R": ["A"]}
        )
    )
    result = solve(season, fast)
    assert result.found and check(season, result.fixtures) == []
    assert any(f.date == d("29/09/2025") and "A" in f.teams for f in result.fixtures)


def test_a_bonus_team_may_visit_one_venue_more_than_its_matches(fast):
    places = {"01/09/2025": "S1", "08/09/2025": "S2", "29/09/2025": "S3"}
    once = {"S1": ["A"], "S2": ["A"], "S3": ["A"]}
    season = config.parse(_bonus_data(lieux={"dates": places}, matchs_dans_le_lieu=once))
    assert diagnostic.quick_checks(season) == []
    result = solve(season, fast)
    assert result.found and check(season, result.fixtures) == []
