import pytest
from conftest import NO_HELPER, bonus_season, make_season, variable_season
from test_validateur import VALID

from planificateur import export
from planificateur.calendrier import Fixture
from planificateur.validateur import summarize


def test_markdown_table_and_summary():
    season = make_season()
    text = export.markdown(season, VALID, summarize(season, VALID))
    assert text.startswith("# Calendrier — Test")
    assert "| Date | Lieu | Équipe 1 | Équipe 2 | Équipe aide |" in text
    assert "| lun. 01/09/2025 | Cazard | A | B | E |" in text
    assert "| A | 01/09/2025, 15/09/2025 | 08/09/2025 | 7 j | 14 j |" in text
    assert "Calendrier provisoire" not in text


def test_markdown_warnings():
    season = make_season()
    text = export.markdown(season, VALID, summarize(season, VALID), ["Ignoré : X."])
    assert "calendrier provisoire" in text
    assert "> - Ignoré : X." in text


def test_markdown_of_a_schedule_corrected_by_hand():
    season = make_season()
    summary = summarize(season, VALID)
    text = export.markdown(season, VALID, summary, corrected=True)
    assert text.startswith("# Calendrier — Test")
    assert "> **Corrigé à la main** : toutes les règles obligatoires sont respectées." in text
    assert "provisoire" not in text
    text = export.markdown(season, VALID, summary, ["A joue 3 matchs."], corrected=True)
    assert "> **Corrigé à la main** : il ne respecte pas toutes les contraintes." in text
    assert "> - A joue 3 matchs." in text
    assert "provisoire" not in text


def test_csv():
    season = make_season(lieux={"dates": {"08/09/2025": "Salle B"}})
    lines = export.csv_text(season, VALID).splitlines()
    assert lines[0] == "Date;Lieu;Équipe 1;Équipe 2;Équipe aide"
    assert lines[1] == "01/09/2025;Cazard;A;B;E"
    assert lines[2] == "08/09/2025;Salle B;C;D;A"
    assert len(lines) == 6


def test_markdown_summary_of_v2_objectives():
    season = make_season(
        lieux={"dates": {"15/09/2025": "Salle B"}}, deplacements_longs={"Salle B": ["E"]}
    )
    text = export.markdown(season, VALID, summarize(season, VALID))
    assert "| lun. 15/09/2025 | Salle B | A | E | B |" in text
    assert "Engagements dans un lieu à éviter : 1" in text
    assert "Jour de semaine le plus fréquent, cumulé sur les équipes : 15" in text
    # No previous season: nothing to report about repeated pairs.
    assert "saison précédente" not in text


def test_markdown_summary_without_venue_data_and_with_a_previous_season():
    from dataclasses import replace

    season = make_season()
    text = export.markdown(season, VALID, summarize(season, VALID))
    assert "lieu à éviter" not in text
    season = replace(season, previous_pairs=frozenset({frozenset("AB")}))
    text = export.markdown(season, VALID, summarize(season, VALID))
    assert "Rencontres déjà jouées la saison précédente : 1" in text


def test_regenerates_a_csv_written_by_version_1(tmp_path):
    season = make_season()
    old = tmp_path / "test-calendrier.csv"
    old.write_text("Date;Équipe 1;Équipe 2;Équipe organisatrice\n", encoding="utf-8-sig")
    export.write(tmp_path, "test-calendrier", season, VALID, summarize(season, VALID))
    assert old.read_text(encoding="utf-8-sig").startswith("Date;Lieu;")


def test_write_files_with_bom_and_overwrite_own_files(tmp_path):
    season = make_season()
    summary = summarize(season, VALID)
    md, csv = export.write(tmp_path, "test-calendrier", season, VALID, summary)
    assert csv.read_bytes().startswith(b"\xef\xbb\xbf")  # UTF-8 BOM for Excel
    assert md.read_text(encoding="utf-8").startswith("# Calendrier")
    export.write(tmp_path, "test-calendrier", season, VALID, summary)  # regenerating is fine


def test_never_overwrites_a_foreign_file(tmp_path):
    season = make_season()
    foreign = tmp_path / "saison.md"
    foreign.write_text("# Mes notes de saison\n", encoding="utf-8")
    with pytest.raises(export.OverwriteError):
        export.write(tmp_path, "saison", season, VALID, summarize(season, VALID))
    assert foreign.read_text(encoding="utf-8") == "# Mes notes de saison\n"
    assert not (tmp_path / "saison.csv").exists()


def test_never_overwrites_a_foreign_csv(tmp_path):
    season = make_season()
    foreign = tmp_path / "saison.csv"
    foreign.write_text("Date;Montant;Payé par\n", encoding="utf-8")
    with pytest.raises(export.OverwriteError):
        export.write(tmp_path, "saison", season, VALID, summarize(season, VALID))
    assert foreign.read_text(encoding="utf-8") == "Date;Montant;Payé par\n"
    assert not (tmp_path / "saison.md").exists()


def test_exports_without_helpers():
    season = variable_season()
    lines = export.csv_text(season, NO_HELPER).splitlines()
    assert lines[0] == "Date;Lieu;Équipe 1;Équipe 2;Équipe aide"
    assert lines[1] == "01/09/2025;Cazard;A;B;"
    assert lines[2] == "01/09/2025;Cazard;C;D;"
    text = export.markdown(season, NO_HELPER, summarize(season, NO_HELPER))
    assert "| lun. 01/09/2025 | Cazard | C | D |  |" in text
    # The only mention of helping is the empty column header.
    assert text.lower().count("aide") == 1


def test_exports_skip_empty_dates_and_flag_bonus_matches():
    from test_validateur import BONUS

    season = bonus_season(bonus=["A", "C"])
    assert len(export.csv_text(season, VALID).splitlines()) == 6  # header + 5, 06/10 empty
    text = export.markdown(season, BONUS, summarize(season, BONUS))
    assert "06/10/2025" in text
    assert "match bonus" in text


def test_a_bonus_match_belongs_only_to_the_team_whose_last_match_it_is():
    # A plays its third match on 29/09; B plays on 29/09 too, but its third is on 06/10.
    season = bonus_season(bonus=["A", "B", "C"])
    pairs = ["AC", "BD", "AE", "CD", "AB", "BE"]
    fixtures = [
        Fixture(date, a, b, None) for date, (a, b) in zip((*season.dates,), pairs, strict=True)
    ]
    text = export.markdown(season, fixtures, summarize(season, fixtures))
    assert "29/09/2025, A – B : match bonus de A." in text
    assert "06/10/2025, B – E : match bonus de B." in text


def test_helper_is_repeated_on_each_match_of_a_busy_date():
    from test_validateur import TWO_ON_FIRST, two_on_first

    lines = export.csv_text(two_on_first(), TWO_ON_FIRST).splitlines()
    assert lines[1] == "01/09/2025;Cazard;A;B;E"
    assert lines[2] == "01/09/2025;Cazard;C;D;E"


def test_summary_shows_the_raw_gap_even_with_a_cap():
    season = make_season({"plafond_ecart_matchs": 10})
    text = export.markdown(season, VALID, summarize(season, VALID))
    assert "| B | 01/09/2025, 22/09/2025 | 15/09/2025 | 7 j | 21 j |" in text


# Three-team matches (ADR 005) ----------------------------------------------------------


def test_three_team_csv_has_a_third_team_column():
    from conftest import TRIO_VALID, trio_season

    text = export.csv_text(trio_season(), TRIO_VALID)
    lines = text.splitlines()
    assert lines[0] == "Date;Lieu;Équipe 1;Équipe 2;Équipe 3;Équipe aide"
    assert lines[1] == "06/09/2025;Cazard;A;B;C;"


def test_two_team_csv_is_unchanged():
    assert export.csv_text(make_season(), VALID).splitlines()[0] == (
        "Date;Lieu;Équipe 1;Équipe 2;Équipe aide"
    )


def test_three_team_markdown():
    from conftest import TRIO_VALID, trio_season

    season = trio_season()
    text = export.markdown(season, TRIO_VALID, summarize(season, TRIO_VALID))
    assert "| Date | Lieu | Équipe 1 | Équipe 2 | Équipe 3 | Équipe aide |" in text
    assert "| sam. 06/09/2025 | Cazard | A | B | C |  |" in text
    assert "- Rencontres répétées d'une même paire : 0" in text
    assert "répétées" not in export.markdown(make_season(), VALID, summarize(make_season(), VALID))


def test_three_team_bonus_match_names_the_three_teams():
    from conftest import TRIO_VALID, trio, trio_season

    season = trio_season(bonus=["A"])
    fixtures = [*TRIO_VALID, trio("29/11/2025", "A", "B", "C")]
    text = export.markdown(season, fixtures, summarize(season, fixtures))
    assert "- sam. 29/11/2025, A – B – C : match bonus de A, B et C." in text


def test_three_team_files_can_be_written_twice(tmp_path):
    from conftest import TRIO_VALID, trio_season

    season = trio_season()
    summary = summarize(season, TRIO_VALID)
    export.write(tmp_path, "poussins", season, TRIO_VALID, summary)
    export.write(tmp_path, "poussins", season, TRIO_VALID, summary)
    assert export.is_own(tmp_path / "poussins.csv")
