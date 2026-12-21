import shutil
from pathlib import Path

import pytest

from planificateur import cli
from planificateur.cli import IMPOSSIBLE, INVALID_CONFIG, OK, OUTPUT_ERROR, main

ROOT = Path(__file__).parent.parent
SMALL = """\
saison: Petite saison
equipes: [A, B, C, D, E]
parametres:
  matchs_par_equipe: 2
  charge_matchs: {maximum: 2, jours: 31}
  charge_engagements: {maximum: 3, jours: 7}
dates: [01/09/2025, 08/09/2025, 15/09/2025, 22/09/2025, 29/09/2025]
"""


@pytest.fixture
def small(tmp_path):
    path = tmp_path / "petite.yaml"
    path.write_text(SMALL, encoding="utf-8")
    return path


def test_help_exits_cleanly():
    with pytest.raises(SystemExit) as exc:
        main(["--help"])
    assert exc.value.code == 0


def test_writes_schedule_next_to_the_config(small, capsys):
    assert main([str(small), "-t", "5"]) == OK
    assert (small.parent / "petite-calendrier.md").exists()
    assert (small.parent / "petite-calendrier.csv").exists()
    out = capsys.readouterr().out
    assert "| Date | Lieu | Équipe 1 | Équipe 2 | Équipe aide |" in out
    assert "(optimal)" in out


def test_output_directory_option(small, tmp_path):
    out = tmp_path / "sortie"
    assert main([str(small), "-t", "5", "--sortie", str(out)]) == OK
    assert (out / "petite-calendrier.csv").exists()


def test_never_overwrites_season_notes(small):
    notes = small.parent / "petite-calendrier.md"
    notes.write_text("Mes notes\n", encoding="utf-8")
    assert main([str(small), "-t", "5"]) == OUTPUT_ERROR
    assert notes.read_text(encoding="utf-8") == "Mes notes\n"


def test_invalid_config(small, capsys):
    small.write_text(SMALL + "indisponibilites:\n  01/09/2025: [a]\n", encoding="utf-8")
    assert main([str(small)]) == INVALID_CONFIG
    err = capsys.readouterr().err
    assert "Configuration invalide" in err
    assert "Vouliez-vous dire « A » ?" in err


def test_impossible_season_writes_a_provisional_schedule(small, capsys):
    small.write_text(SMALL + "indisponibilites:\n  01/09/2025: [C, D, E]\n", encoding="utf-8")
    assert main([str(small), "-t", "5"]) == IMPOSSIBLE
    out = capsys.readouterr().out
    assert "Aucun calendrier ne respecte toutes les contraintes." in out
    provisional = small.parent / "petite-calendrier-provisoire.md"
    assert "calendrier provisoire" in provisional.read_text(encoding="utf-8")
    csv_lines = provisional.with_suffix(".csv").read_text(encoding="utf-8-sig").splitlines()
    assert csv_lines[0].startswith("CALENDRIER PROVISOIRE")
    assert "Étape 1/" in out  # progress is shown while solving


def test_a_success_removes_the_provisional_schedule_and_a_failure_flags_the_old_one(small, capsys):
    good = small.read_text(encoding="utf-8")
    small.write_text(good + "indisponibilites:\n  01/09/2025: [C, D, E]\n", encoding="utf-8")
    assert main([str(small), "-t", "5"]) == IMPOSSIBLE
    assert (small.parent / "petite-calendrier-provisoire.csv").exists()
    small.write_text(good, encoding="utf-8")
    assert main([str(small), "-t", "5"]) == OK
    assert not (small.parent / "petite-calendrier-provisoire.csv").exists()
    capsys.readouterr()
    small.write_text(good + "indisponibilites:\n  01/09/2025: [C, D, E]\n", encoding="utf-8")
    assert main([str(small), "-t", "5"]) == IMPOSSIBLE
    assert "exécution précédente" in capsys.readouterr().err


def test_unreadable_files_give_clear_errors_and_codes(small, tmp_path, capsys):
    latin = tmp_path / "latin.yaml"
    latin.write_bytes(SMALL.replace("Petite", "Été").encode("latin-1"))
    assert main([str(latin)]) == INVALID_CONFIG
    assert "UTF-8" in capsys.readouterr().err
    assert main([str(tmp_path)]) == INVALID_CONFIG  # a folder
    output = tmp_path / "pas-un-dossier"
    output.write_text("x", encoding="utf-8")
    assert main([str(small), "-t", "5", "--sortie", str(output)]) == OUTPUT_ERROR


def test_a_csv_resaved_by_a_spreadsheet_can_be_regenerated(small):
    assert main([str(small), "-t", "5"]) == OK
    path = small.parent / "petite-calendrier.csv"
    text = path.read_text(encoding="utf-8-sig")
    path.write_bytes(text.encode("cp1252"))  # Excel, "CSV (séparateur : point-virgule)"
    assert main([str(small), "-t", "5"]) == OK


@pytest.mark.lent
def test_example_season(tmp_path):
    """The anonymized example: the CLI re-checks the schedule with the independent validator.

    Slow: with 2 s per stage, CP-SAT sometimes found nothing on a loaded machine.
    """
    config = tmp_path / "saison-exemple.yaml"
    shutil.copy(ROOT / "exemples" / "saison-exemple.yaml", config)
    assert main([str(config), "-t", "20"]) == OK
    csv = (tmp_path / "saison-exemple-calendrier.csv").read_text(encoding="utf-8-sig")
    assert len(csv.splitlines()) == 23


def test_solver_option(small, capsys, monkeypatch):
    seen = []
    real_solve = cli.solve
    monkeypatch.setattr(cli, "solve", lambda s, o, *rest: seen.append(o) or real_solve(s, o))
    assert main([str(small), "-t", "5", "--solveur", "highs"]) == OK
    assert [o.solver for o in seen] == ["highs"]
    assert "(optimal)" in capsys.readouterr().out


def test_default_solver_is_cp_sat(small, monkeypatch):
    seen = []
    real_solve = cli.solve
    monkeypatch.setattr(cli, "solve", lambda s, o, *rest: seen.append(o) or real_solve(s, o))
    assert main([str(small), "-t", "5"]) == OK
    assert [o.solver for o in seen] == ["cp-sat"]


def test_unknown_solver_option(small, capsys):
    with pytest.raises(SystemExit) as exc:
        main([str(small), "--solveur", "gurobi"])
    assert exc.value.code == 2
    err = capsys.readouterr().err
    assert "gurobi" in err and "cp-sat" in err and "highs" in err


def test_previous_season_warnings_are_printed(small, capsys):
    (small.parent / "precedente.csv").write_text(
        "Date;Équipe 1;Équipe 2;Équipe organisatrice\n01/09/2024;A;Partie;B\n", encoding="utf-8"
    )
    small.write_text(SMALL + "saison_precedente: precedente.csv\n", encoding="utf-8")
    assert main([str(small), "-t", "5"]) == OK
    out = capsys.readouterr().out
    assert "Partie" in out
