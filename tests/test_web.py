"""The bridge between the web page and the scheduler (ADR 003, points 4 to 14).

The page sends its season as JSON (``tests/pages``); ``web`` answers with plain
dictionaries, which Pyodide turns into JavaScript objects.
"""

import copy
import json
import re
from pathlib import Path

import pytest
from conftest import make_season

from planificateur import config, web
from planificateur.objectifs import CRITERIA, active

PAGES = Path(__file__).parent / "pages"


def page(**changes) -> dict:
    data = json.loads((PAGES / "base.json").read_text(encoding="utf-8"))
    data.update(copy.deepcopy(changes))
    return data


def as_json(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False)


# --- season_from_page ---------------------------------------------------------------


def test_the_base_page_is_the_base_test_season():
    season, _ = web.season_from_page(page())
    expected = make_season()
    assert season.teams == expected.teams
    assert season.dates == expected.dates
    assert season.matches_per_team == expected.matches_per_team
    assert season.match_load == expected.match_load
    assert season.engagement_load == expected.engagement_load
    assert season.helps_per_team == expected.helps_per_team


def test_ids_become_names():
    data = page(
        cases={"e-a|d-1": "indisponible", "e-b|d-2": "joue"},
        interdites=[["e-a", "e-b"]],
        imposees=[["e-c", "e-d"]],
        fixes=[{"id": "f-1", "date": "d-3", "equipe1": "e-c", "equipe2": "e-e", "aide": "e-a"}],
    )
    season, _ = web.season_from_page(data)
    first, second, third = season.dates[:3]
    assert ("A", first) in season.unavailable
    assert ("B", second) in season.forced
    assert season.forbidden_pairs == {("A", "B")}
    assert season.required_pairs == {("C", "D")}
    [fixed] = season.fixed_matches
    assert (fixed.date, fixed.teams, fixed.helper) == (third, ("C", "E"), "A")


def test_helpers_reserve_bonus_venues_and_previous_pairs():
    data = page(
        avecAide=False,
        equipes=[{**e, "bonus": e["nom"] == "A"} for e in page()["equipes"]],
        lieux=["Salle A", "Loin"],
        equipesDuLieu={"Salle A": ["e-a"]},
        deplacementsLongs={"Loin": ["e-b"]},
        saisonPrecedente={"fichier": "x.csv", "paires": [["A", "B"], ["C", "Inconnue"]]},
    )
    data["dates"][4] |= {"reserve": True, "lieu": "Loin", "matchs": 2}
    season, _ = web.season_from_page(data)
    assert season.helps_per_team == 0
    assert season.engagement_load is None
    assert season.bonus == {"A"}
    assert season.reserve == {season.dates[4]}
    assert season.matches_on(season.dates[4]) == 2
    assert season.venue(season.dates[4]) == "Loin"
    assert ("B", "Loin") in season.long_trips
    assert season.previous_pairs == {frozenset({"A", "B"})}
    assert any("Inconnue" in w for w in season.warnings)


def test_venues_without_a_date_are_left_out():
    # A date moved to another venue: its old column leaves the grid, but the page keeps
    # what was ticked there, to show it again if a date comes back (21 December 2026).
    data = page(
        lieux=["Salle A", "Ailleurs"],
        equipesDuLieu={"Salle A": ["e-a"], "Ailleurs": ["e-b"]},
        deplacementsLongs={"Ailleurs": ["e-c"]},
    )
    season, _ = web.season_from_page(data)
    assert season.home_once == {"Salle A": frozenset({"A"})}
    assert season.long_trips == frozenset()

    # A reserve date uses its venue, as in the page (lieuxUtilises).
    data["dates"][4] |= {"reserve": True, "lieu": "Ailleurs"}
    season, _ = web.season_from_page(data)
    assert season.home_once == {"Salle A": frozenset({"A"}), "Ailleurs": frozenset({"B"})}
    assert season.long_trips == {("C", "Ailleurs")}


def test_the_rule_of_each_venue_sends_its_home_teams_to_one_key():
    # ADR 006: "chaque_match" → equipes_du_lieu; "au_moins_un", or nothing → matchs_dans_le_lieu.
    data = page(
        lieux=["Salle A", "Ailleurs"],
        equipesDuLieu={"Salle A": ["e-a", "e-b"], "Ailleurs": ["e-c"]},
        regleDuLieu={"Salle A": "chaque_match"},
    )
    data["dates"][4]["lieu"] = "Ailleurs"
    season, _ = web.season_from_page(data)
    assert season.home_teams == {"Salle A": frozenset({"A", "B"})}
    assert season.home_once == {"Ailleurs": frozenset({"C"})}
    data["regleDuLieu"] = {"Salle A": "au_moins_un", "Ailleurs": "chaque_match"}
    season, _ = web.season_from_page(data)
    assert season.home_teams == {"Ailleurs": frozenset({"C"})}
    assert season.home_once == {"Salle A": frozenset({"A", "B"})}


@pytest.mark.parametrize("home", [{"Salle A": ["e-a"]}, {}])
def test_an_unknown_rule_of_a_venue_is_a_page_error(home):
    data = page(equipesDuLieu=home, regleDuLieu={"Salle A": "parfois"})
    with pytest.raises(web.PageError, match="parfois"):
        web.season_from_page(data)


def test_a_fixed_number_of_helps():
    season, _ = web.season_from_page(page(aidesAuPlusJuste=False, aidesParEquipe=1))
    assert season.helps_per_team == 1


def test_dates_are_read_like_the_page_writes_them():
    data = page()
    data["dates"][0]["texte"] = "1.9.2025"
    season, _ = web.season_from_page(data)
    assert season.dates[0].isoformat() == "2025-09-01"


def test_the_index_turns_names_back_into_ids():
    _, index = web.season_from_page(page())
    assert index.team["A"] == "e-a"
    assert index.date[make_season().dates[0]] == "d-1"


# --- check --------------------------------------------------------------------------


def test_check_of_a_valid_page():
    answer = web.check(as_json(page()))
    assert answer["erreurs"] == []
    assert answer["problemes_certains"] == []
    names = [o["nom"] for o in answer["objectifs"]]
    assert names == page()["objectifs"]
    by_name = {o["nom"]: o for o in answer["objectifs"]}
    assert by_name["ecart_matchs"]["actif"] is True
    assert by_name["matchs_bonus"]["actif"] is False
    assert by_name["matchs_bonus"]["raison"]


def test_each_error_names_its_tab():
    data = page(matchsParEquipe=0)
    data["dates"][1]["texte"] = "31/02/2025"
    answer = web.check(as_json(data))
    tabs = {e["onglet"] for e in answer["erreurs"]}
    assert tabs == {"saison", "dates"}
    assert all(e["message"] for e in answer["erreurs"])


def test_every_section_has_a_tab():
    assert set(web.TABS) == set(config._TOP_LEVEL_KEYS)
    assert set(web.TABS.values()) <= {"saison", "equipes", "dates", "contraintes", "objectifs"}


def test_certain_problems_are_reported_without_solving():
    cases = {f"e-a|d-{i}": "indisponible" for i in range(1, 6)}
    answer = web.check(as_json(page(cases=cases)))
    assert answer["erreurs"] == []
    assert answer["problemes_certains"]


def test_the_page_and_the_scheduler_know_the_same_objectives():
    source = (Path(__file__).parent.parent / "web/app/src/lib/saison.ts").read_text(
        encoding="utf-8"
    )
    block = source[
        source.index("export const OBJECTIFS") : source.index("export const ORDRE_PAR_DEFAUT")
    ]
    assert set(re.findall(r'nom: "(\w+)"', block)) == set(CRITERIA)
    assert set(page()["objectifs"]) == set(CRITERIA)


def test_a_shape_error_is_a_bug():
    with pytest.raises(web.PageError):
        web.check(as_json(page(equipes="pas une liste")))


# --- previous season ----------------------------------------------------------------


def test_previous_pairs_from_a_provisional_csv():
    text = (
        "﻿CALENDRIER PROVISOIRE : il ne respecte pas toutes les contraintes\n"
        "Date;Équipe 1;Équipe 2;Équipe organisatrice\n"
        "01/09/2025;A;B;C\n"
        "08/09/2025;C;D;\n"
    )
    assert web.previous_pairs(text) == {"paires": [["A", "B"], ["C", "D"]], "erreur": None}


def test_previous_pairs_of_a_bad_csv_explain_why():
    answer = web.previous_pairs("Date,Équipe 1,Équipe 2\n01/09/2025,A,B\n")
    assert answer["paires"] == []
    assert "points-virgules" in answer["erreur"]


# --- run ----------------------------------------------------------------------------


def run(data: dict, seconds: float = 2) -> list[dict]:
    events: list[dict] = []
    web.run(as_json(data), events.append, seconds=seconds)
    return events


def test_run_sends_stages_schedules_and_the_end():
    events = run(page())
    kinds = [e["type"] for e in events]
    assert kinds[-1] == "fin"
    assert "etape" in kinds and "etape_finie" in kinds and "calendrier" in kinds
    assert all(e["phase"] == "calcul" for e in events)
    end = events[-1]
    assert end["statut"] in ("optimal", "faisable")
    assert [s["nom"] for s in end["etapes"]]
    last = [e for e in events if e["type"] == "calendrier"][-1]
    assert last["lignes"] and last["csv"].startswith("Date;") and last["markdown"]
    assert set(last["valeurs"]) == set(active(web.season_from_page(page())[0]))
    stage = next(e for e in events if e["type"] == "etape")
    assert stage["nom"] in CRITERIA and stage["secondes_restantes"] > 0
    assert not any(e["type"] == "etape" and e["nom"] == "Terminé" for e in events)


def test_schedule_lines_carry_page_ids():
    events = run(page())
    line = [e for e in events if e["type"] == "calendrier"][-1]["lignes"][0]
    assert set(line) >= {"date", "texte", "equipe1", "equipe2", "aide", "bonus"}
    assert line["date"].startswith("d-") and line["equipe1"].startswith("e-")


def test_run_with_errors_sends_them_and_stops():
    events = run(page(matchsParEquipe=0))
    assert [e["type"] for e in events] == ["erreurs"]


def test_an_impossible_season_is_reported():
    cases = {f"e-a|d-{i}": "indisponible" for i in range(1, 6)}
    events = run(page(cases=cases))
    assert events[-1]["type"] == "impossible"
    assert events[-1]["problemes_certains"]


def test_a_home_team_unavailable_at_every_date_of_its_venue_stops_the_page():
    # ADR 006, section 6: a quick check stops the page before the diagnostic.
    cases = {f"e-a|d-{i}": "indisponible" for i in range(1, 6)}
    events = run(page(cases=cases, equipesDuLieu={"Salle A": ["e-a"]}))
    assert events[-1]["type"] == "impossible"
    assert any(
        "A doit jouer au moins un match à Salle A" in p for p in events[-1]["problemes_certains"]
    )


def test_a_rule_on_a_venue_without_a_date_sends_nothing():
    data = page(
        lieux=["Salle A", "Ailleurs"],
        equipesDuLieu={"Ailleurs": ["e-b"]},
        regleDuLieu={"Ailleurs": "chaque_match"},
    )
    season, _ = web.season_from_page(data)
    assert season.home_teams == {} and season.home_once == {}


def test_time_per_objective_is_capped_at_twelve_hours_in_all():
    assert web.seconds_per_objective("approfondi", 9) == 12 * 3600 // 9
    assert web.seconds_per_objective("approfondi", 3) == 2 * 3600
    assert web.seconds_per_objective("rapide", 9) == 5 * 60
    assert web.seconds_per_objective("rapide", 0) == 5 * 60


def test_events_are_plain_json():
    text = web.to_json({"type": "x", "valeurs": {"a": float("inf"), "b": 1.5}, "l": [float("nan")]})
    assert json.loads(text) == {"type": "x", "valeurs": {"a": None, "b": 1.5}, "l": [None]}


# One mistake per section, and the tab where the page shows it (ADR 003, point 14).
def _with_date(data: dict, **changes) -> dict:
    """An extra date: the five others keep the season consistent."""
    data["dates"].append(data["dates"][0] | {"id": "d-x"} | changes)
    return data


SECTION_CASES = {
    "saison": lambda d: d | {"matchsParEquipe": 0},
    "equipes": lambda d: (
        d | {"equipes": d["equipes"] + [{"id": "e-x", "nom": "A", "bonus": False}]}
    ),
    "dates": lambda d: _with_date(d, texte="31/02/2025"),
    "contraintes": lambda d: (
        d
        | {"fixes": [{"id": "f", "date": "d-1", "equipe1": "e-a", "equipe2": "e-b", "aide": "e-a"}]}
    ),
    "objectifs": lambda d: d | {"objectifs": d["objectifs"] + ["jours"]},
}


@pytest.mark.parametrize("tab", SECTION_CASES)
def test_an_error_is_shown_in_its_tab(tab):
    answer = web.check(as_json(SECTION_CASES[tab](page())))
    assert {e["onglet"] for e in answer["erreurs"]} == {tab}


def test_an_unknown_id_is_a_bug_of_the_page():
    with pytest.raises(web.PageError):
        web.check(as_json(page(interdites=[["e-a", "e-inconnue"]])))


# --- check_schedule (ADR 004) ---------------------------------------------------------

# VALID of test_validateur, with the ids of tests/pages/base.json.
LINES = [
    {"date": "d-1", "texte": "01/09/2025", "equipe1": "e-a", "equipe2": "e-b", "aide": "e-e"},
    {"date": "d-2", "texte": "08/09/2025", "equipe1": "e-c", "equipe2": "e-d", "aide": "e-a"},
    {"date": "d-3", "texte": "15/09/2025", "equipe1": "e-a", "equipe2": "e-e", "aide": "e-b"},
    {"date": "d-4", "texte": "22/09/2025", "equipe1": "e-b", "equipe2": "e-c", "aide": "e-d"},
    {"date": "d-5", "texte": "29/09/2025", "equipe1": "e-d", "equipe2": "e-e", "aide": "e-c"},
]


def check_schedule(lines, data=None) -> dict:
    return web.check_schedule(as_json(data or page()), json.dumps(lines))


def test_a_valid_schedule_breaks_no_rule():
    answer = check_schedule(LINES)
    assert answer["regles"] == []
    assert set(answer["valeurs"]) == set(active(web.season_from_page(page())[0]))
    assert answer["csv"].startswith("Date;Lieu;")
    assert "Corrigé à la main" in answer["markdown"]
    assert [line["date"] for line in answer["lignes"]] == ["d-1", "d-2", "d-3", "d-4", "d-5"]
    assert all(line["bonus"] is False for line in answer["lignes"])


def test_a_schedule_checked_again_without_correction_is_not_marked_corrected():
    answer = web.check_schedule(as_json(page()), json.dumps(LINES), False)
    assert "Corrigé à la main" not in answer["markdown"]


def test_the_schedule_of_a_run_breaks_no_rule():
    events = run(page())
    lines = [e for e in events if e["type"] == "calendrier"][-1]["lignes"]
    assert check_schedule(lines)["regles"] == []


def test_broken_rules_come_with_page_ids():
    swapped = copy.deepcopy(LINES)
    swapped[0]["aide"] = "e-a"  # A helps and plays on 01/09
    answer = check_schedule(swapped)
    rule = next(r for r in answer["regles"] if "aide et joue" in r["message"])
    assert rule == {
        "message": "01/09/2025 : A aide et joue le même soir.",
        "equipes": ["e-a"],
        "dates": ["d-1"],
    }
    whole = next(r for r in answer["regles"] if r["message"].startswith("A aide 2 fois"))
    assert whole["equipes"] == ["e-a"] and whole["dates"] == []
    assert answer["csv"].startswith("CALENDRIER PROVISOIRE")
    assert "> - 01/09/2025 : A aide et joue le même soir." in answer["markdown"]


def test_a_provisional_csv_reads_back_as_a_previous_season():
    swapped = copy.deepcopy(LINES)
    swapped[0]["aide"] = "e-a"
    answer = check_schedule(swapped)
    pairs = web.previous_pairs("\ufeff" + answer["csv"])
    assert pairs["erreur"] is None and len(pairs["paires"]) == 5


def test_lines_are_sorted_by_day_then_kept_in_order():
    shuffled = [LINES[3], LINES[0], LINES[4], LINES[1], LINES[2]]
    data = page()
    data["dates"] = list(reversed(data["dates"]))  # the page's order does not count
    answer = check_schedule(shuffled, data)
    assert [line["date"] for line in answer["lignes"]] == ["d-1", "d-2", "d-3", "d-4", "d-5"]


def test_bonus_is_computed_again():
    data = page(
        dates=[
            *page()["dates"],
            {"id": "d-6", "texte": "06/10/2025", "lieu": "Cazard", "matchs": 1, "reserve": True},
        ]
    )
    for team in data["equipes"]:
        team["bonus"] = team["id"] in ("e-a", "e-c")
    data["chargeMatchs"] = {"maximum": 3, "jours": 31}
    lines = [
        *LINES,
        {"date": "d-6", "texte": "06/10/2025", "equipe1": "e-a", "equipe2": "e-c", "aide": "e-e"},
    ]
    answer = check_schedule(lines, data)
    assert answer["regles"] == []
    assert [line["bonus"] for line in answer["lignes"]] == [False] * 5 + [True]


@pytest.mark.parametrize(
    ("lines", "data"),
    [
        ([{**LINES[0], "equipe1": "e-zz"}, *LINES[1:]], None),
        ([{**LINES[0], "date": "d-99"}, *LINES[1:]], None),
        (LINES, page(matchsParEquipe=0)),
        ("pas une liste", None),
    ],
)
def test_check_schedule_never_raises(lines, data):
    answer = check_schedule(lines, data)
    assert set(answer) == {"erreur"} and answer["erreur"]


def test_previous_pairs_of_a_three_team_csv():
    text = "Date;Lieu;Équipe 1;Équipe 2;Équipe 3;Équipe aide\n01/09;Cazard;A;B;C;\n08/09;X;A;C;D;\n"
    answer = web.previous_pairs(text)
    assert answer["erreur"] is None
    # The pairs of each match, each pair once.
    assert answer["paires"] == [["A", "B"], ["A", "C"], ["B", "C"], ["A", "D"], ["C", "D"]]


# Three-team matches (ADR 005) ----------------------------------------------------------

TRIO_DAYS = ["06/09", "20/09", "04/10", "18/10", "01/11", "15/11", "29/11"]


def trio_page(**changes) -> dict:
    """Nine teams, three matches each, seven dates (two with two matches)."""
    data = page(
        equipesParMatch=3,
        matchsParEquipe=3,
        equipes=[{"id": f"e-{c.lower()}", "nom": c, "bonus": False} for c in "ABCDEFGHI"],
        dates=[
            {
                "id": f"d-{i}",
                "texte": f"{day}/2025",
                "lieu": "Salle A",
                "matchs": 2 if i in (1, 4) else 1,
                "reserve": False,
            }
            for i, day in enumerate(TRIO_DAYS, start=1)
        ],
    )
    data.update(copy.deepcopy(changes))
    return data


def _line(i: int, a: str, b: str, c: str) -> dict:
    return {
        "date": f"d-{i}",
        "texte": f"{TRIO_DAYS[i - 1]}/2025",
        "equipe1": f"e-{a}",
        "equipe2": f"e-{b}",
        "equipe3": f"e-{c}",
        "aide": "",
    }


TRIO_LINES = [
    _line(1, "a", "b", "c"),
    _line(1, "d", "e", "f"),
    _line(2, "g", "h", "i"),
    _line(3, "b", "f", "g"),
    _line(4, "b", "e", "h"),
    _line(4, "c", "f", "i"),
    _line(5, "a", "d", "g"),
    _line(6, "c", "d", "h"),
    _line(7, "a", "e", "i"),
]


def test_a_three_team_page_has_no_helper_even_if_the_helper_switch_is_on():
    season, _ = web.season_from_page(trio_page())
    assert season.match_size == 3
    assert season.helps_per_team == 0
    assert season.engagement_load is None


def test_an_old_page_plays_in_pairs():
    old = page()
    assert "equipesParMatch" not in old
    assert web.season_from_page(old)[0].match_size == 2


def test_three_team_fixed_match_sends_three_teams_and_never_a_helper():
    fixed = {"id": "f-1", "date": "d-2", "equipe1": "e-c", "equipe2": "e-a", "equipe3": "e-b"}
    season, _ = web.season_from_page(trio_page(fixes=[fixed | {"aide": "e-d"}]))
    [match] = season.fixed_matches
    assert (match.teams, match.helper) == (("A", "B", "C"), None)


def test_a_three_team_fixed_match_short_of_a_team_is_an_error_of_the_constraints_tab():
    fixed = {"id": "f-1", "date": "d-2", "equipe1": "e-c", "equipe2": "e-a", "aide": ""}
    answer = web.check(as_json(trio_page(fixes=[fixed])))
    [error] = answer["erreurs"]
    assert error["onglet"] == "contraintes"
    assert "trois équipes" in error["message"]


def test_a_two_team_page_ignores_a_left_over_third_team():
    fixed = {"id": "f-1", "date": "d-3", "equipe1": "e-c", "equipe2": "e-e", "equipe3": "e-a"}
    season, _ = web.season_from_page(page(fixes=[fixed]))
    assert season.fixed_matches[0].teams == ("C", "E")


def test_varier_adversaires_says_why_it_does_not_apply():
    by_name = {o["nom"]: o for o in web.check(as_json(page()))["objectifs"]}
    assert not by_name["varier_adversaires"]["actif"]
    assert "les matchs se jouent à deux" in by_name["varier_adversaires"]["raison"]
    # Nine teams, one match each: three dates of one match.
    dates = [d | {"matchs": 1} for d in trio_page()["dates"][:3]]
    single = trio_page(matchsParEquipe=1, dates=dates)
    one = {o["nom"]: o for o in web.check(as_json(single))["objectifs"]}
    assert "un seul match par équipe" in one["varier_adversaires"]["raison"]
    three = {o["nom"]: o for o in web.check(as_json(trio_page()))["objectifs"]}
    assert three["varier_adversaires"]["actif"]


def test_an_old_page_without_the_new_objective_still_works():
    objectives = [n for n in page()["objectifs"] if n != "varier_adversaires"]
    answer = web.check(as_json(page(objectifs=objectives)))
    assert answer["erreurs"] == []
    assert "varier_adversaires" not in [o["nom"] for o in answer["objectifs"]]


def test_check_schedule_reads_the_third_team():
    answer = check_schedule(TRIO_LINES, trio_page())
    assert answer["regles"] == []
    assert answer["csv"].splitlines()[0] == "Date;Lieu;Équipe 1;Équipe 2;Équipe 3;Équipe aide"
    assert answer["lignes"][0]["equipe3"] == "e-c"
    assert "varier_adversaires" in answer["valeurs"]


def test_two_team_lines_have_no_third_team():
    assert all("equipe3" not in line for line in check_schedule(LINES)["lignes"])


def test_the_schedule_of_a_three_team_run_breaks_no_rule():
    events = run(trio_page(objectifs=["varier_adversaires"]))
    lines = [e for e in events if e["type"] == "calendrier"][-1]["lignes"]
    assert all(line["equipe3"] for line in lines)
    assert check_schedule(lines, trio_page())["regles"] == []


def test_a_fixed_match_helper_is_not_sent_when_the_helper_is_off():
    fixed = {"id": "f-1", "date": "d-3", "equipe1": "e-c", "equipe2": "e-e", "aide": "e-a"}
    sans_aide = page(fixes=[fixed], avecAide=False)
    sans_aide.pop("aidesParEquipe", None)
    season, _ = web.season_from_page(sans_aide)
    assert season.fixed_matches[0].helper is None


def test_engagement_objectives_say_there_is_no_helper_at_three():
    by_name = {o["nom"]: o for o in web.check(as_json(trio_page()))["objectifs"]}
    assert (
        "pas d'équipe aide avec trois équipes par match" in by_name["ecart_engagements"]["raison"]
    )


def test_previous_pairs_skip_a_team_paired_with_itself():
    csv = "Date;Lieu;Équipe 1;Équipe 2;Équipe 3;Équipe aide\n06/09/2024;Cazard;A;A;B;\n"
    assert web.previous_pairs(csv)["paires"] == [["A", "B"]]
