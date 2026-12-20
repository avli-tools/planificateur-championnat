import datetime as dt
from pathlib import Path

import pytest
from conftest import d, make_data, make_season

from planificateur import config

ROOT = Path(__file__).parent.parent


def errors_of(data) -> list[str]:
    with pytest.raises(config.ConfigError) as exc:
        config.parse(data)
    return exc.value.errors


def test_example_file_loads():
    season = config.load(ROOT / "exemples" / "saison-exemple.yaml")
    assert len(season.teams) == 11
    assert len(season.dates) == 22
    assert season.matches_per_team == 4
    assert season.helps_per_team == 2
    assert season.match_load == config.Load(2, 31)
    assert season.engagement_load == config.Load(3, 7)
    assert ("Équipe A", d("27/11/2025")) in season.unavailable
    assert ("Équipe C", d("29/01/2026")) in season.forced


def test_minimal_season_and_defaults():
    season = make_season()
    assert season.matches_on(season.dates[0]) == 1
    # Removed on purpose: every caller must ask matches_on(date).
    assert not hasattr(season, "matches_per_date")
    assert season.helps_per_team == 1  # 5 dates / 5 teams
    assert season.length_days == 28


def test_unknown_team_suggests_closest_name():
    data = make_data(equipes=["La Fanfare", "B", "C", "D", "E"])
    data["indisponibilites"] = {"01/09/2025": ["la fanfare"]}
    (error,) = errors_of(data)
    assert "« la fanfare »" in error
    assert "Vouliez-vous dire « La Fanfare » ?" in error
    assert "indisponibilites › 01/09/2025" in error


def test_unknown_team_in_every_section():
    data = make_data(
        presences_imposees={"01/09/2025": ["Z"]},
        rencontres_interdites=[["A", "Y"]],
        matchs_fixes=[{"date": "08/09/2025", "equipes": ["X", "B"]}],
    )
    errors = errors_of(data)
    assert len(errors) == 3
    assert all("Équipe inconnue" in e for e in errors)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("1/9/2025", "Date mal formée « 1/9/2025 »"),
        ("31/02/2025", "Date inexistante « 31/02/2025 »"),
        ("02/09/2025", "ne fait pas partie des dates de la saison"),
    ],
)
def test_bad_dates(value, expected):
    (error,) = errors_of(make_data(indisponibilites={value: ["A"]}))
    assert expected in error


def test_iso_date_gets_a_hint():
    data = make_data()
    data["dates"][0] = dt.date(2025, 9, 1)  # what YAML gives for an unquoted 2025-09-01
    errors = errors_of(data)
    assert any("format JJ/MM/AAAA" in e and "« 01/09/2025 »" in e for e in errors)


def test_duplicate_date_and_team():
    data = make_data(equipes=["A", "B", "C", "D", "E", "A"])
    data["dates"].append("01/09/2025")
    errors = errors_of(data)
    assert any("Équipe « A » déclarée deux fois" in e for e in errors)
    assert any("présente deux fois" in e for e in errors)


def test_unknown_key_suggests_closest():
    data = make_data()
    data["indisponibilités"] = {}
    (error,) = errors_of(data)
    assert "Vouliez-vous dire « indisponibilites » ?" in error


def test_missing_sections_and_parameters():
    errors = errors_of({"equipes": ["A", "B", "C"]})
    assert "Section obligatoire manquante : « parametres »." in errors
    assert "Section obligatoire manquante : « dates »." in errors
    errors = errors_of(make_data(parametres={"matchs_par_equipe": 2}))
    assert any("charge_matchs" in e for e in errors)


def test_inconsistent_parameters():
    (error,) = errors_of(make_data({"matchs_par_equipe": 3}))
    assert "Paramètres incohérents" in error
    (error,) = errors_of(make_data({"aides_par_equipe": 2}))
    assert "aides" in error


def test_load_must_be_complete():
    (error,) = errors_of(make_data({"charge_matchs": {"maximum": 2}}))
    assert "charge_matchs › jours" in error


def test_fixed_match_errors():
    errors = errors_of(
        make_data(
            matchs_fixes=[
                {"date": "01/09/2025", "equipes": ["A", "A"]},
                {"date": "08/09/2025", "equipes": ["A", "B"], "aide": "B"},
                {"date": "15/09/2025", "equipes": ["C", "D"]},
                {"date": "22/09/2025", "equipes": ["D", "C"]},
            ]
        )
    )
    assert any("s'affronter elle-même" in e for e in errors)
    assert any("ne peut pas jouer ce match" in e for e in errors)
    assert any("fixé deux fois" in e for e in errors)


def test_pairs_are_stored_in_declaration_order():
    season = make_season(
        rencontres_interdites=[["C", "A"]],
        matchs_fixes=[{"date": "01/09/2025", "equipes": ["E", "B"]}],
    )
    assert season.forbidden_pairs == {("A", "C")}
    assert season.fixed_matches[0].teams == ("B", "E")


def test_yaml_file_errors(tmp_path):
    with pytest.raises(config.ConfigError, match="introuvable"):
        config.load(tmp_path / "absent.yaml")
    bad = tmp_path / "bad.yaml"
    bad.write_text("equipes: [A, B\n", encoding="utf-8")
    with pytest.raises(config.ConfigError, match="illisible"):
        config.load(bad)


def test_duplicate_yaml_key_is_an_error(tmp_path):
    path = tmp_path / "saison.yaml"
    path.write_text("indisponibilites:\n  01/09/2025: [A]\n  01/09/2025: [B]\n", encoding="utf-8")
    with pytest.raises(config.ConfigError, match="répétée"):
        config.load(path)


def test_required_pairs():
    season = make_season(rencontres_imposees=[["C", "A"]])
    assert season.required_pairs == {("A", "C")}
    data = make_data(rencontres_imposees=[["A", "Équipe Z"]])
    (error,) = errors_of(data)
    assert "« rencontres_imposees » (n° 1)" in error


# v2: objectives, gap cap, venues, previous season (docs/specification-v2.md) -------------

DEFAULT_OBJECTIVES = (
    "matchs_bonus",
    "ecart_matchs",
    "ecart_matchs_equipes",
    "varier_adversaires",
    "deplacements",
    "jours",
    "nouvelles_affiches",
    "regularite",
    "ecart_engagements",
    "ecart_engagements_equipes",
)


def test_v2_defaults():
    season = make_season()
    assert season.objectives == DEFAULT_OBJECTIVES
    assert season.match_gap_cap == 21
    assert all(season.venue(date) == "Cazard" for date in season.dates)
    assert season.long_trips == frozenset()
    assert season.home_teams == {}
    assert season.previous_pairs == frozenset()
    assert season.warnings == ()


def test_objectives_order_and_subset():
    season = make_season(objectifs=["regularite", "ecart_matchs"])
    assert season.objectives == ("regularite", "ecart_matchs")
    assert make_season(objectifs=[]).objectives == ()


def test_unknown_or_repeated_objective():
    (error,) = errors_of(make_data(objectifs=["ecart_match"]))
    assert "Objectif inconnu « ecart_match »" in error
    assert "Vouliez-vous dire « ecart_matchs » ?" in error
    (error,) = errors_of(make_data(objectifs=["jours", "jours"]))
    assert "« jours » apparaît deux fois" in error


@pytest.mark.parametrize("value", [0, -3, "21", True, 2.5])
def test_gap_cap_must_be_a_positive_integer(value):
    (error,) = errors_of(make_data({"plafond_ecart_matchs": value}))
    assert "plafond_ecart_matchs" in error
    assert "entier strictement positif" in error


def test_gap_cap():
    assert make_season({"plafond_ecart_matchs": 10}).match_gap_cap == 10


VENUES = {
    "lieux": {"par_defaut": "Salle A", "dates": {"15/09/2025": "Salle B"}},
    "deplacements_longs": {"Salle B": ["D", "E"]},
    "equipes_du_lieu": {"Salle B": ["A", "B"]},
}


def test_venues():
    season = make_season(**VENUES)
    assert season.venue(d("15/09/2025")) == "Salle B"
    assert season.venue(d("01/09/2025")) == "Salle A"
    assert season.long_trips == {("D", "Salle B"), ("E", "Salle B")}
    assert season.home_teams == {"Salle B": frozenset({"A", "B"})}


def test_default_venue_without_lieux_section_name():
    season = make_season(lieux={"dates": {"15/09/2025": "Salle B"}})
    assert season.venue(d("08/09/2025")) == "Cazard"


def test_venue_errors():
    errors = errors_of(
        make_data(
            lieux={"dates": {"02/09/2025": "Salle B", "15/09/2025": "Salle B"}},
            deplacements_longs={"Salle C": ["A"]},
            equipes_du_lieu={"Salle B": ["Z"]},
        )
    )
    assert any("02/09/2025" in e and "ne fait pas partie des dates" in e for e in errors)
    assert any("Lieu inconnu « Salle C »" in e for e in errors)
    assert any("Équipe inconnue « Z »" in e and "equipes_du_lieu" in e for e in errors)


def test_unknown_venue_suggests_closest():
    data = make_data(
        lieux={"dates": {"15/09/2025": "Salle des Remparts"}},
        deplacements_longs={"salle des remparts": ["A"]},
    )
    (error,) = errors_of(data)
    assert "Vouliez-vous dire « Salle des Remparts » ?" in error


PREVIOUS_CSV = (
    "﻿Date;Équipe 1;Équipe 2;Équipe organisatrice\n"
    "01/09/2024;A;B;C\n"
    "08/09/2024;C;Ancienne équipe;D\n"
    "15/09/2024;E;D;A\n"
)


def write_season(tmp_path, csv_text, name="precedente.csv", **sections):
    import yaml

    (tmp_path / name).write_text(csv_text, encoding="utf-8")
    path = tmp_path / "saison.yaml"
    data = make_data(saison_precedente=name, **sections)
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    return path


def test_previous_season_pairs(tmp_path):
    season = config.load(write_season(tmp_path, PREVIOUS_CSV))
    assert season.previous_pairs == {frozenset("AB"), frozenset("DE")}
    (warning,) = season.warnings
    assert "Ancienne équipe" in warning


def test_previous_season_with_venue_column(tmp_path):
    text = "Date;Lieu;Équipe 1;Équipe 2;Équipe organisatrice\n01/09/2024;Cazard;A;B;C\n"
    season = config.load(write_season(tmp_path, text))
    assert season.previous_pairs == {frozenset("AB")}


def test_previous_season_errors(tmp_path):
    path = write_season(tmp_path, PREVIOUS_CSV)
    (tmp_path / "precedente.csv").unlink()
    with pytest.raises(config.ConfigError, match=r"precedente\.csv"):
        config.load(path)
    path = write_season(tmp_path, "pas un calendrier\n")
    with pytest.raises(config.ConfigError, match="Équipe 1"):
        config.load(path)
    comma = PREVIOUS_CSV.replace(";", ",")
    with pytest.raises(config.ConfigError, match="séparateur"):
        config.load(write_season(tmp_path, comma))


# Other leagues: no helper team, matches per date ---------------------------------------


def test_no_helpers():
    from conftest import no_helper_data

    season = config.parse(no_helper_data())
    assert season.helps_per_team == 0
    assert not season.has_helpers
    assert season.engagement_load is None
    assert make_season().has_helpers


def test_no_helpers_needs_only_two_teams_per_match():
    from conftest import no_helper_data

    # Four teams, two matches on each of three dates: everybody plays every date.
    data = no_helper_data(["01/09/2025", "08/09/2025", "15/09/2025"])
    data["parametres"]["matchs_par_date"] = 2
    data["parametres"]["matchs_par_equipe"] = 3
    assert config.parse(data).matches_on(d("01/09/2025")) == 2


def test_no_helpers_rejects_a_fixed_helper():
    from conftest import no_helper_data

    data = no_helper_data()
    data["matchs_fixes"] = [{"date": "01/09/2025", "equipes": ["A", "B"], "aide": "C"}]
    (error,) = errors_of(data)
    assert "aide" in error
    assert "aides_par_equipe" in error


def test_matches_per_date_can_vary():
    from conftest import VARIABLE_DATES, no_helper_data

    season = config.parse(no_helper_data(VARIABLE_DATES))
    assert season.dates == (d("01/09/2025"), d("08/09/2025"), d("15/09/2025"))
    assert season.matches_on(d("01/09/2025")) == 2
    assert season.matches_on(d("08/09/2025")) == 1
    assert make_season().matches_on(d("01/09/2025")) == 1


@pytest.mark.parametrize("count", [0, -1, "deux", True, 1.5])
def test_matches_on_a_date_must_be_a_positive_integer(count):
    from conftest import no_helper_data

    errors = errors_of(no_helper_data([{"01/09/2025": count}, "08/09/2025", "15/09/2025"]))
    assert any("01/09/2025" in e and "entier strictement positif" in e for e in errors), errors


def test_matches_per_date_must_add_up():
    from conftest import no_helper_data

    (error,) = errors_of(no_helper_data([{"01/09/2025": 1}, "08/09/2025", "15/09/2025"]))
    assert "Paramètres incohérents" in error


def test_a_busy_date_needs_enough_teams():
    # Five teams, four matches each: ten matches on five dates, two per date.
    # With a helper team, a date of two matches needs five teams: just enough.
    data = make_data({"matchs_par_equipe": 4, "matchs_par_date": 2})
    assert config.parse(data).matches_on(d("01/09/2025")) == 2
    data["dates"] = [{"01/09/2025": 3}, "08/09/2025", "15/09/2025", "22/09/2025", {"29/09/2025": 1}]
    errors = errors_of(data)
    assert any("01/09/2025" in e and "au moins 7 équipes" in e for e in errors), errors


def test_long_trips_to_the_default_venue_need_no_venue_section():
    # GIN comes from Yverdon: Cazard is far for them, with no « lieux » section at all.
    season = make_season(deplacements_longs={"Cazard": ["A"]})
    assert season.long_trips == frozenset({("A", "Cazard")})


def test_unknown_team_in_long_trips():
    errors = errors_of(make_data(deplacements_longs={"Cazard": ["Z"]}))
    assert any("Équipe inconnue « Z »" in e and "deplacements_longs" in e for e in errors)


def test_unknown_venue_in_home_teams_gets_a_suggestion():
    data = make_data(lieux={"dates": {"15/09/2025": "Salle B"}}, equipes_du_lieu={"Sale B": ["A"]})
    (error,) = errors_of(data)
    assert "Lieu inconnu « Sale B »" in error
    assert "Salle B" in error


# Version 1 names still accepted -----------------------------------------------------------


def test_version_1_helper_names_are_accepted_with_a_warning():
    data = make_data(
        {"organisations_par_equipe": 1},
        matchs_fixes=[{"date": "01/09/2025", "equipes": ["A", "B"], "organisatrice": "E"}],
    )
    season = config.parse(data)
    assert season.helps_per_team == 1
    assert season.fixed_matches[0].helper == "E"
    assert any("aides_par_equipe" in w for w in season.warnings)
    assert any("« aide »" in w for w in season.warnings)


def test_old_and_new_helper_names_together_are_an_error():
    (error,) = errors_of(make_data({"organisations_par_equipe": 1, "aides_par_equipe": 1}))
    assert "organisations_par_equipe" in error and "aides_par_equipe" in error


# Surplus dates and bonus matches ----------------------------------------------------------

RESERVE = ["06/10/2025"]


def test_reserve_dates_are_allowed():
    season = make_season(dates_de_reserve=RESERVE)
    assert season.bonus == frozenset()
    assert len(season.dates) == 6
    assert season.reserve == frozenset({d("06/10/2025")})


def test_surplus_dates_must_be_declared_as_reserve():
    # Six mandatory dates for five matches: one would stay empty without being a reserve date.
    (error,) = errors_of(make_data(dates=[*make_data()["dates"], *RESERVE]))
    assert "dates_de_reserve" in error


def test_helps_must_leave_room_for_the_matches_on_busy_reserve_dates():
    # Six teams, one help each: six dates played. Two of them hold two matches, the four
    # reserve ones at least one each: eight matches, but there are only six to place.
    weeks = ["01/09/2025", "08/09/2025", "15/09/2025", "22/09/2025", "29/09/2025", "06/10/2025"]
    data = make_data(
        {"aides_par_equipe": 1, "charge_engagements": {"maximum": 3, "jours": 1}},
        equipes=["A", "B", "C", "D", "E", "F"],
        dates=[{date: 2} for date in weeks[:2]],
        dates_de_reserve=[{date: 2} for date in weeks[2:]],
    )
    (error,) = errors_of(data)
    assert "Paramètres incohérents" in error and "6 dates jouées" in error


def test_a_reserve_date_is_not_also_a_mandatory_date():
    errors = errors_of(make_data(dates_de_reserve=["01/09/2025"]))
    assert any("01/09/2025" in e and "dates_de_reserve" in e for e in errors)


def test_bonus_teams():
    season = make_season(dates_de_reserve=RESERVE, bonus=["A", "B"])
    assert season.bonus == frozenset({"A", "B"})
    errors = errors_of(make_data(dates_de_reserve=RESERVE, bonus=["Z"]))
    assert any("Équipe inconnue « Z »" in e and "bonus" in e for e in errors)


def test_too_few_dates_is_still_an_error():
    (error,) = errors_of(make_data(dates=make_data()["dates"][:4]))
    assert "Paramètres incohérents" in error


def test_odd_total_needs_a_bonus_team():
    # Five teams, three matches each: 15 places, which no set of whole matches fills.
    dates = [f"{day:02d}/09/2025" for day in (1, 3, 5, 8, 10, 12, 15, 17)]
    data = make_data({"matchs_par_equipe": 3, "aides_par_equipe": 0}, dates=dates)
    del data["parametres"]["charge_engagements"]
    (error,) = errors_of(data)
    assert "impair" in error and "bonus" in error
    data["bonus"] = ["A"]
    assert config.parse(data).bonus == frozenset({"A"})


def test_fixed_matches_follow_the_capacity_of_their_date():
    from conftest import VARIABLE_DATES, no_helper_data

    data = no_helper_data(VARIABLE_DATES)
    data["matchs_fixes"] = [
        {"date": "01/09/2025", "equipes": ["A", "B"]},
        {"date": "01/09/2025", "equipes": ["C", "D"]},
    ]
    assert len(config.parse(data).fixed_matches) == 2
    data["matchs_fixes"] = [
        {"date": "08/09/2025", "equipes": ["A", "C"]},
        {"date": "08/09/2025", "equipes": ["B", "D"]},
    ]
    assert any("08/09/2025" in e for e in errors_of(data))


def test_engagement_load_is_required_with_helpers():
    data = make_data()
    del data["parametres"]["charge_engagements"]
    assert any("charge_engagements" in e for e in errors_of(data))


@pytest.mark.parametrize("section", ["parametres", "dates", "equipes"])
def test_an_empty_required_section_is_an_error(section):
    data = make_data()
    data[section] = None
    errors = errors_of(data)
    assert any(f"Section obligatoire vide : « {section} »" in e for e in errors)
    data[section] = []
    assert any("vide" in e for e in errors_of(data))


def test_one_team_and_zero_matches_are_errors_with_their_own_message():
    (error,) = errors_of(make_data(equipes=["A"]))
    assert "au moins deux équipes" in error
    errors = errors_of(make_data({"matchs_par_equipe": 0}))
    assert errors == ["« parametres › matchs_par_equipe » doit être un entier ≥ 1 (reçu « 0 »)."]


def test_too_few_teams_is_said_once_per_capacity():
    errors = errors_of(make_data(equipes=["A", "B"]))
    assert len(errors) == 1 and "Aux 5 dates" in errors[0]


def test_legacy_names_are_never_suggested_and_are_quoted_as_written():
    (error,) = errors_of(make_data({"aides_par_equip": 1}))
    assert "aides_par_equipe" in error and "organisations" not in error
    errors = errors_of(make_data({"organisations_par_equipe": -1}))
    assert any("« parametres › organisations_par_equipe »" in e for e in errors)


def test_empty_lists_are_reported_as_warnings():
    season = make_season(
        indisponibilites={"01/09/2025": None},
        matchs_fixes=[{"date": "01/09/2025", "equipes": ["A", "B"], "aide": None}],
    )
    assert any("indisponibilites › 01/09/2025" in w and "vide" in w for w in season.warnings)
    assert any("« aide » est vide" in w for w in season.warnings)


def test_previous_season_from_excel(tmp_path):
    text = "sep=;\nDate;Lieu;Équipe 1;Équipe 2;Équipe aide;Remarque\n01/09/2024;Cazard;A;B;C;x;y\n"
    season = config.load(write_season(tmp_path, text))
    assert season.previous_pairs == {frozenset("AB")}
    (tmp_path / "precedente.csv").write_bytes("Date;Équipe 1;Équipe 2\n".encode("cp1252"))
    with pytest.raises(config.ConfigError) as exc:
        config.load(tmp_path / "saison.yaml")
    assert "UTF-8" in str(exc.value)


def test_default_objectives_are_exactly_the_registered_criteria():
    from planificateur.objectifs import CRITERIA

    assert set(config.DEFAULT_OBJECTIVES) == set(CRITERIA)


# Three-team matches (ADR 005) ----------------------------------------------------------

TRIO_DATES_FIRST_FOUR = [{"06/09/2025": 2}, "20/09/2025", "04/10/2025", "18/10/2025"]


def test_two_teams_per_match_by_default():
    assert make_season().match_size == 2


def test_three_team_season_has_no_helper_and_needs_no_engagement_load():
    from conftest import trio_data

    season = config.parse(trio_data())
    assert season.match_size == 3
    assert season.helps_per_team == 0
    assert not season.has_helpers
    assert season.engagement_load is None
    assert season.matches_range() == (9, 9)
    assert season.played_dates_range() == (7, 7)


def test_three_team_season_accepts_an_explicit_zero_help():
    from conftest import trio_data

    data = trio_data()
    data["parametres"]["aides_par_equipe"] = 0
    assert config.parse(data).helps_per_team == 0


@pytest.mark.parametrize("key", ["aides_par_equipe", "organisations_par_equipe"])
def test_three_team_season_rejects_helps_and_quotes_the_written_key(key):
    from conftest import trio_data

    data = trio_data()
    data["parametres"][key] = 1
    (error,) = errors_of(data)
    assert "trois équipes par match" in error
    assert "pas d'équipe aide" in error
    assert f"« {key} »" in error


@pytest.mark.parametrize("value", [1, 4, "trois", True, None])
def test_teams_per_match_is_two_or_three(value):
    from conftest import trio_data

    data = trio_data()
    data["parametres"]["equipes_par_match"] = value
    errors = errors_of(data)
    assert any("equipes_par_match" in e and "2 ou 3" in e for e in errors)


def test_three_team_places_must_be_a_multiple_of_three():
    from conftest import trio_data

    # Ten teams, two matches each: 20 places; one bonus team makes 21, seven matches.
    data = trio_data(teams=10, matches=2)
    (error,) = errors_of(data)
    assert "10 équipes × 2 matchs = 20 places" in error
    assert "pas un multiple de 3" in error
    assert "au moins 1 équipe bonus, il y en a 0" in error
    data["bonus"] = ["A"]
    data["dates_de_reserve"] = data.pop("dates")[5:]
    data["dates"] = TRIO_DATES_FIRST_FOUR
    assert config.parse(data).matches_range() == (7, 7)


def test_three_team_places_two_short_need_two_bonus_teams():
    from conftest import trio_data

    # Eleven teams, two matches each: 22 places, 24 with two bonus teams.
    data = trio_data(teams=11, matches=2)
    data["bonus"] = ["A"]
    (error,) = errors_of(data)
    assert "au moins 2 équipes bonus, il y en a 1" in error


def test_three_team_dates_offer_three_places_per_match():
    from conftest import trio_data

    # Five dates of one match offer 15 places: too few for 9 teams × 3 matches.
    data = trio_data(dates=["06/09/2025", "20/09/2025", "04/10/2025", "18/10/2025", "01/11/2025"])
    (error,) = errors_of(data)
    assert "27 places" in error and "15" in error


def test_three_team_busy_date_needs_three_teams_per_match():
    from conftest import trio_data

    # Two matches on a date need six teams; five are not enough.
    data = trio_data(teams=5, dates=[{"06/09/2025": 2}, "20/09/2025", "04/10/2025"])
    errors = errors_of(data)
    assert any("demandent au moins 6 équipes" in e and "il y en a 5" in e for e in errors)


def test_match_count_range_divides_by_the_match_size():
    assert config.match_count_range(9, 3, 0, [2, 1, 1, 2, 1, 1, 1], [], match_size=3) == (9, 9)
    # 20 places and one bonus participation: exactly 7 matches.
    assert config.match_count_range(10, 2, 1, [1] * 5, [1, 1, 1], match_size=3) == (7, 7)
    # 22 places, two bonus participations at most: 8 matches, never 7 or 9.
    assert config.match_count_range(11, 2, 2, [1] * 6, [1, 1, 1], match_size=3) == (8, 8)
    assert config.match_count_range(5, 2, 0, [1] * 5, []) == (5, 5)


def test_three_team_fixed_match_is_stored_in_declaration_order():
    from conftest import trio_data

    data = trio_data()
    data["matchs_fixes"] = [{"date": "20/09/2025", "equipes": ["C", "A", "B"]}]
    (fixed,) = config.parse(data).fixed_matches
    assert fixed.teams == ("A", "B", "C")
    assert fixed.helper is None


@pytest.mark.parametrize(
    ("teams", "expected"),
    [
        (["A", "B"], "il faut exactement trois équipes"),
        (["A", "B", "C", "D"], "il faut exactement trois équipes"),
        (["A", "B", "A"], "« A » figure deux fois dans ce match"),
    ],
)
def test_three_team_fixed_match_needs_three_different_teams(teams, expected):
    from conftest import trio_data

    data = trio_data()
    data["matchs_fixes"] = [{"date": "20/09/2025", "equipes": teams}]
    (error,) = errors_of(data)
    assert expected in error and "matchs_fixes" in error


def test_three_team_fixed_trio_twice_is_an_error_but_a_shared_pair_is_not():
    from conftest import trio_data

    data = trio_data()
    data["matchs_fixes"] = [
        {"date": "20/09/2025", "equipes": ["A", "B", "C"]},
        {"date": "04/10/2025", "equipes": ["C", "B", "A"]},
    ]
    (error,) = errors_of(data)
    assert "Le match A – B – C est fixé deux fois (20/09/2025 et 04/10/2025)." in error
    data["matchs_fixes"][1]["equipes"] = ["A", "B", "D"]
    assert len(config.parse(data).fixed_matches) == 2


def test_three_team_fixed_match_has_no_helper():
    from conftest import trio_data

    data = trio_data()
    data["matchs_fixes"] = [{"date": "20/09/2025", "equipes": ["A", "B", "C"], "aide": "D"}]
    (error,) = errors_of(data)
    assert "« aide » impossible avec trois équipes par match" in error


def test_three_team_objective_list_without_varier_adversaires_gets_a_warning():
    from conftest import trio_data

    data = trio_data()
    data["objectifs"] = ["regularite"]
    (warning,) = config.parse(data).warnings
    assert "« varier_adversaires » n'est pas dans « objectifs »" in warning
    assert config.parse(trio_data()).warnings == ()
    assert make_season(objectifs=["regularite"]).warnings == ()


THREE_TEAM_CSV = (
    "Date;Lieu;Équipe 1;Équipe 2;Équipe 3;Équipe aide\n"
    "06/09/2024;Cazard;A;B;C;\n"
    "20/09/2024;Cazard;A;B;D;\n"
    "04/10/2024;Cazard;A;E;X;\n"
)


def test_three_team_previous_csv_gives_the_pairs_of_each_match():
    rows, problem = config.read_previous_csv(THREE_TEAM_CSV, "precedente.csv")
    assert problem is None
    assert rows[0] == ("A", "B", "C")
    pairs, warnings = config.previous_pairs(rows, ["A", "B", "C", "D", "E"])
    # A–B twice counts once; X is unknown: its pairs are dropped, A–E is kept.
    assert pairs == {frozenset(p) for p in ("AB", "AC", "BC", "AD", "BD", "AE")}
    (warning,) = warnings
    assert "équipe inconnue « X », ses rencontres sont ignorées" in warning


def test_three_team_previous_csv_read_by_a_two_team_season(tmp_path):
    season = config.load(write_season(tmp_path, THREE_TEAM_CSV))
    assert frozenset("AB") in season.previous_pairs
    assert frozenset("CD") not in season.previous_pairs


def test_two_team_previous_csv_read_by_a_three_team_season(tmp_path):
    import yaml
    from conftest import trio_data

    (tmp_path / "precedente.csv").write_text(PREVIOUS_CSV, encoding="utf-8")
    data = trio_data()
    data["saison_precedente"] = "precedente.csv"
    path = tmp_path / "saison.yaml"
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    assert config.load(path).previous_pairs == {frozenset("AB"), frozenset("DE")}


@pytest.mark.parametrize("value", [4, "trois"])
def test_a_wrong_teams_per_match_is_the_only_error(value):
    from conftest import trio_data

    data = trio_data()
    data["parametres"]["equipes_par_match"] = value
    (error,) = errors_of(data)
    assert "2 ou 3" in error


def test_no_varier_adversaires_warning_when_no_pair_can_meet_twice():
    from conftest import trio_data

    # Nine teams, one match each, no bonus team: no pair can meet twice.
    data = trio_data(matches=1, dates=["06/09/2025", "20/09/2025", "04/10/2025"])
    data["objectifs"] = ["regularite"]
    assert config.parse(data).warnings == ()


def test_a_wrong_teams_per_match_does_not_judge_the_fixed_matches():
    from conftest import trio_data

    data = trio_data()
    data["parametres"]["equipes_par_match"] = 4
    data["matchs_fixes"] = [{"date": "20/09/2025", "equipes": ["A", "B", "C"]}]
    (error,) = errors_of(data)
    assert "2 ou 3" in error
