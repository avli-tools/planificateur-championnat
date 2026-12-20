from dataclasses import replace
from pathlib import Path

from conftest import DAILY, NO_HELPER, make_season, no_helper_data, variable_season

from planificateur import config, diagnostic
from planificateur.resolution import solve
from planificateur.validateur import check

ROOT = Path(__file__).parent.parent


def test_quick_checks_on_a_feasible_season():
    assert diagnostic.quick_checks(make_season()) == []


def test_quick_checks_find_local_contradictions():
    season = make_season(
        indisponibilites={
            "01/09/2025": ["C", "D", "E"],
            "08/09/2025": ["B"],
            "15/09/2025": ["B"],
            "22/09/2025": ["B"],
        },
        presences_imposees={"08/09/2025": ["B"]},
        matchs_fixes=[{"date": "29/09/2025", "equipes": ["A", "C"]}],
        rencontres_interdites=[["A", "C"]],
    )
    checks = diagnostic.quick_checks(season)
    assert any("Le 01/09/2025, seules 2 équipes sont disponibles" in c for c in checks)
    assert any("B n'est disponible qu'à 2 dates" in c for c in checks)
    assert any("B doit jouer le 08/09/2025, mais y est indisponible" in c for c in checks)
    assert any("est une rencontre interdite" in c for c in checks)


def test_quick_checks_find_packed_dates():
    # The anonymized example with the old "one engagement per 7 days" rule: the four dates
    # from 29/01 to 03/02/2026 need 12 engagements but there are only 11 teams.
    season = config.load(ROOT / "exemples" / "saison-exemple.yaml")
    strict = replace(season, engagement_load=config.Load(1, 7))
    checks = diagnostic.quick_checks(strict)
    assert any("du 29/01/2026 au 03/02/2026" in c and "12 engagements" in c for c in checks)


def test_minimal_relaxation_finds_the_culprits(fast):
    # Only A and B are free on 01/09: freeing any one of C, D, E is enough.
    season = make_season(indisponibilites={"01/09/2025": ["C", "D", "E"], "15/09/2025": ["A"]})
    options = diagnostic.minimal_relaxations(season, fast).options
    assert len(options) == 3
    assert all(len(option) == 1 for option in options)
    culprits = {option[0].description for option in options}
    assert culprits == {f"{t} indisponible le 01/09/2025" for t in "CDE"}


def test_diagnose_gives_a_valid_fallback(fast):
    season = make_season(indisponibilites={"01/09/2025": ["C", "D", "E"]})
    diagnosis = diagnostic.diagnose(season, fast)
    assert diagnosis.fallback is not None and diagnosis.fallback.found
    relaxed = diagnostic.without(season, diagnosis.options[0])
    assert check(relaxed, diagnosis.fallback.fixtures) == []
    text = diagnostic.report(diagnosis)
    assert "Il suffit d'ignorer 1 contrainte." in text
    assert "indisponible le 01/09/2025" in text


def test_structural_problem(fast):
    # Five consecutive days and at most two engagements per week: no local constraint to drop.
    season = make_season({"charge_engagements": {"maximum": 2, "jours": 7}}, dates=DAILY)
    diagnosis = diagnostic.diagnose(season, fast)
    assert diagnosis.options == []
    assert diagnosis.structural == [
        "Possible avec « charge_engagements › maximum » = 3 au lieu de 2 (sur 7 jours)."
    ]
    assert "trop contraignants" in diagnostic.report(diagnosis)


def test_required_pair_contradictions(fast):
    season = make_season(
        rencontres_imposees=[["A", "B"], ["A", "C"], ["A", "D"]],
        rencontres_interdites=[["A", "B"]],
    )
    checks = diagnostic.quick_checks(season)
    assert "A et B doivent s'affronter, mais cette rencontre est interdite." in checks
    assert "A a 3 rencontres imposées, plus que ses 2 matchs." in checks
    options = diagnostic.minimal_relaxations(season, fast).options
    # Dropping the required A–B meeting solves both problems at once.
    assert [s.description for s in options[0]] == ["A et B doivent s'affronter"]


def test_out_of_time_is_not_reported_as_too_strict(monkeypatch, fast):
    """No answer within the time limit: say so, instead of blaming the season parameters."""
    from planificateur import solveur

    real_build = solveur.build

    def build(season, solver, relax_local=False):
        model = real_build(season, solver, relax_local)
        model.optimize = lambda expr, maximize, options: solveur.Outcome("inconnu", None)
        return model

    monkeypatch.setattr(solveur, "build", build)
    season = make_season(indisponibilites={"01/09/2025": ["C", "D", "E"]})
    diagnosis = diagnostic.diagnose(season, fast)
    assert diagnosis.unknown
    assert diagnosis.options == [] and diagnosis.structural == []
    text = diagnostic.report(diagnosis)
    assert "trop contraignants" not in text
    assert "--temps-max" in text


# Other leagues -----------------------------------------------------------------------------


def test_quick_checks_without_helpers():
    # One match per date and no helper team: two free teams are enough.
    season = config.parse(no_helper_data() | {"indisponibilites": {"08/09/2025": ["C", "D"]}})
    assert diagnostic.quick_checks(season) == []


def test_quick_checks_use_the_capacity_of_each_date():
    season = variable_season(indisponibilites={"01/09/2025": ["A"]})
    checks = diagnostic.quick_checks(season)
    assert any("01/09/2025" in c and "3 équipes" in c and "4" in c for c in checks), checks
    assert not any("aide" in c for c in checks)


def test_impossible_league_without_helpers_is_diagnosed(fast):
    # No « charge_engagements » at all: the diagnosis must not need it.
    season = variable_season(indisponibilites={"01/09/2025": ["A"]})
    diagnosis = diagnostic.diagnose(season, fast)
    assert diagnosis.options
    relaxed = diagnostic.without(season, diagnosis.options[0])
    assert check(relaxed, diagnosis.fallback.fixtures) == []


def test_two_matches_at_a_venue_need_two_home_teams(fast):
    season = variable_season(
        lieux={"dates": {"01/09/2025": "Salle B"}}, equipes_du_lieu={"Salle B": ["A"]}
    )
    assert check(season, NO_HELPER)  # one home team for two matches
    checks = diagnostic.quick_checks(season)
    assert any("01/09/2025" in c and "Salle B" in c for c in checks), checks


def test_home_team_rule_is_relaxed_for_the_whole_date(fast):
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}},
        equipes_du_lieu={"Salle B": ["A", "B"]},
        indisponibilites={"15/09/2025": ["A", "B"]},
    )
    options = diagnostic.minimal_relaxations(season, fast).options
    (option,) = [o for o in options if "Salle B" in o[0].description]
    relaxed = diagnostic.without(season, option)
    result = solve(relaxed, fast)
    assert result.found and check(relaxed, result.fixtures) == []


def test_a_reserve_date_may_stay_empty():
    from conftest import RESERVE

    season = make_season(
        dates_de_reserve=RESERVE, indisponibilites={"06/10/2025": ["A", "B", "C", "D"]}
    )
    assert diagnostic.quick_checks(season) == []


def test_an_unproven_relaxation_is_not_called_minimal():
    from planificateur.solveur import SoftConstraint

    dropped = SoftConstraint("indisponibilite", ("C", None), "C indisponible le 01/09/2025")
    diagnosis = diagnostic.Diagnosis(options=[[dropped]], proven=False)
    assert "Il suffit d'ignorer au plus 1 contrainte." in diagnostic.report(diagnosis)


def test_a_loosened_load_without_answer_is_reported(monkeypatch, fast):
    monkeypatch.setattr(diagnostic, "is_feasible", lambda season, options: None)
    season = make_season({"charge_engagements": {"maximum": 2, "jours": 7}}, dates=DAILY)
    diagnosis = diagnostic.diagnose(season, fast)
    assert diagnosis.structural == [] and diagnosis.structural_unknown
    assert "--temps-max" in diagnostic.report(diagnosis)


# Three-team matches (ADR 005) ----------------------------------------------------------


def _trio(**sections):
    from conftest import trio_season

    return trio_season(**sections)


def test_quick_checks_on_a_feasible_three_team_season():
    assert diagnostic.quick_checks(_trio()) == []


def test_three_team_date_needs_three_teams_per_match():
    season = _trio(indisponibilites={"06/09/2025": ["A", "B", "C", "D"]})
    checks = diagnostic.quick_checks(season)
    assert "Le 06/09/2025, seules 5 équipes sont disponibles ; il en faut 6 (trois par match)." in (
        checks
    )


def test_three_team_forced_presences_count_three_places_per_match():
    season = _trio(presences_imposees={"20/09/2025": ["A", "B", "C", "D"]})
    checks = diagnostic.quick_checks(season)
    assert any("4 équipes doivent jouer, mais il n'y a que 3 places" in c for c in checks)
    assert diagnostic.quick_checks(_trio(presences_imposees={"20/09/2025": ["A", "B", "C"]})) == []


def test_three_team_required_meetings_are_bounded_by_two_per_match():
    # A plays three trios: up to six partners. Four required meetings are feasible.
    four = [["A", t] for t in "BCDE"]
    assert diagnostic.quick_checks(_trio(rencontres_imposees=four)) == []
    seven = [["A", t] for t in "BCDEFGH"]
    (problem,) = diagnostic.quick_checks(_trio(rencontres_imposees=seven))
    assert problem == (
        "A a 7 rencontres imposées, plus que ses 3 matchs à trois équipes n'en couvrent (6)."
    )


def test_three_team_fixed_match_with_a_forbidden_pair_inside():
    season = _trio(
        matchs_fixes=[{"date": "20/09/2025", "equipes": ["A", "B", "C"]}],
        rencontres_interdites=[["C", "A"]],
    )
    assert diagnostic.quick_checks(season) == [
        "Le match fixé A – B – C (20/09/2025) contient la rencontre interdite A – C."
    ]


def test_three_team_forced_presence_against_a_fixed_trio():
    season = _trio(
        matchs_fixes=[{"date": "20/09/2025", "equipes": ["A", "B", "C"]}],
        presences_imposees={"20/09/2025": ["D"]},
    )
    assert diagnostic.quick_checks(season) == [
        "D doit jouer le 20/09/2025, mais le match fixé ce jour-là est A – B – C."
    ]


def test_three_team_packed_dates_count_three_places_per_match():
    season = _trio(parametres={**_trio_params(), "charge_matchs": {"maximum": 1, "jours": 29}})
    checks = diagnostic.quick_checks(season)
    assert any("du 06/09/2025 au 04/10/2025" in c and "demandent 12 matchs" in c for c in checks)


def _trio_params():
    from conftest import trio_data

    return trio_data()["parametres"]
