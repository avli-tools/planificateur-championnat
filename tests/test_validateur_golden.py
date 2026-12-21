"""Golden test of ``check``: the full, ordered list of messages (ADR 004, section 6).

``check`` is about to be rebuilt on located violations; its messages and their order
must not change, since ``resolution`` and ``cli`` rely on them too. These broken
schedules go, together, through every ``problems.append`` of ``check``.

To rewrite the golden file after a deliberate change of messages:
``GOLDEN_UPDATE=1 pytest tests/test_validateur_golden.py``.
"""

import json
import os
from dataclasses import replace
from pathlib import Path

import pytest
from conftest import (
    NO_HELPER,
    TRIO_VALID,
    bonus_season,
    d,
    make_season,
    trio,
    trio_season,
    variable_season,
)
from test_validateur import BONUS, TWO_ON_FIRST, VALID, two_on_first, with_line

from planificateur import config
from planificateur.calendrier import Fixture
from planificateur.validateur import check, violations

GOLDEN = Path(__file__).parent / "golden" / "check.json"


def _cases():
    no_helper_with_helper = [replace(NO_HELPER[0], helper="E"), *NO_HELPER[1:]]
    twice_on_a_date = [
        Fixture(d("01/09/2025"), "A", "B", None),
        Fixture(d("01/09/2025"), "A", "C", None),
        Fixture(d("08/09/2025"), "B", "D", None),
        Fixture(d("15/09/2025"), "C", "D", None),
    ]
    helpers_on_busy_date = [
        TWO_ON_FIRST[0],
        replace(TWO_ON_FIRST[1], helper="A"),  # two helpers, A also plays
        *TWO_ON_FIRST[2:],
    ]
    no_helper_on_a_date = with_line(1, helper=None)
    over_reserve = [*BONUS, Fixture(d("06/10/2025"), "B", "D", "E")]
    return {
        # Unknown team, date outside the season, a team against itself, helper in its match.
        "structure": (
            make_season(),
            [
                *with_line(0, team2="Z")[:1],
                Fixture(d("02/09/2025"), "C", "C", "C"),
                *VALID[1:],
            ],
        ),
        # A date left empty, one helper missing, repeated pair, wrong counts.
        "capacite_et_comptes": (
            make_season(),
            [
                *no_helper_on_a_date[:4],
                Fixture(d("22/09/2025"), "A", "B", "D"),
            ],
        ),
        # Reserve date over capacity; a bonus match without bonus right.
        "reserve": (bonus_season(bonus=["A"]), over_reserve),
        # A helper in a league without helpers.
        "sans_aide": (variable_season(), no_helper_with_helper),
        # A team playing twice on one date.
        "deux_fois": (variable_season(), twice_on_a_date),
        # Two helpers on a busy date, one of whom plays the other match.
        "aides_multiples": (two_on_first(), helpers_on_busy_date),
        # Home teams, forbidden and required pairs.
        "lieux_et_paires": (
            make_season(
                lieux={"dates": {"15/09/2025": "Salle B"}},
                equipes_du_lieu={"Salle B": ["C", "D"]},
                rencontres_interdites=[["B", "A"]],
                rencontres_imposees=[["C", "A"]],
            ),
            VALID,
        ),
        # Loads, unavailability, forced presence, fixed match and fixed helper.
        "charges_et_contraintes": (
            make_season(
                {
                    "charge_matchs": {"maximum": 1, "jours": 15},
                    "charge_engagements": {"maximum": 1, "jours": 8},
                },
                indisponibilites={"08/09/2025": ["A"]},
                presences_imposees={"08/09/2025": ["E"]},
                matchs_fixes=[
                    {"date": "01/09/2025", "equipes": ["A", "C"]},
                    {"date": "08/09/2025", "equipes": ["C", "D"], "aide": "B"},
                ],
            ),
            VALID,
        ),
        # Wrong number of helps, with fixed helper counts.
        "aides_comptees": (make_season(), with_line(4, helper="A")),
        # Three-team matches (ADR 005): a match short of a team, a team twice in its
        # match, an unknown third team, a helper in a league without one.
        "trois_structure": (
            trio_season(),
            [
                replace(TRIO_VALID[0], team3=None),
                replace(TRIO_VALID[1], team3="D"),
                replace(TRIO_VALID[2], team3="Z", helper="A"),
                *TRIO_VALID[3:],
            ],
        ),
        # The same trio twice; forbidden and required pairs inside trios; a fixed trio
        # missing; a home team missing from a trio.
        "trois_paires": (
            replace(
                trio_season(
                    rencontres_interdites=[["A", "C"]],
                    rencontres_imposees=[["B", "D"]],
                    lieux={"dates": {"20/09/2025": "Salle B"}},
                    equipes_du_lieu={"Salle B": ["A"]},
                ),
                fixed_matches=(config.FixedMatch(d("01/11/2025"), ("A", "E", "I")),),
            ),
            [*TRIO_VALID[:8], trio("29/11/2025", "C", "A", "B")],
        ),
        # ADR 006: a home team that never plays at its venue, after the rule of every
        # match at the venue.
        "matchs_dans_le_lieu": (
            make_season(
                lieux={"dates": {"15/09/2025": "Salle B", "22/09/2025": "Salle B"}},
                equipes_du_lieu={"Salle B": ["C", "D"]},
                matchs_dans_le_lieu={"Salle B": ["D", "E"]},
            ),
            VALID,
        ),
        # Engagement load in a league without helpers.
        "charge_sans_aide": (
            replace(variable_season(), engagement_load=config.Load(1, 8)),
            NO_HELPER,
        ),
    }


CASES = _cases()


def _all() -> dict[str, list[str]]:
    return {name: check(season, fixtures) for name, (season, fixtures) in CASES.items()}


def test_update_golden_when_asked():
    if os.environ.get("GOLDEN_UPDATE") != "1":
        pytest.skip("GOLDEN_UPDATE=1 pour réécrire le fichier de référence")
    GOLDEN.parent.mkdir(exist_ok=True)
    GOLDEN.write_text(json.dumps(_all(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


@pytest.mark.parametrize("name", list(CASES))
def test_check_messages_do_not_change(name):
    expected = json.loads(GOLDEN.read_text(encoding="utf-8"))
    season, fixtures = CASES[name]
    assert check(season, fixtures) == expected[name]


def test_every_case_breaks_something():
    assert all(_all().values())


# Located violations (ADR 004): same messages, plus the teams and dates they concern ------


def test_violations_give_the_messages_of_check_in_order():
    for season, fixtures in CASES.values():
        assert [v.message for v in violations(season, fixtures)] == check(season, fixtures)


def _located(name: str) -> dict[str, tuple[tuple[str, ...], tuple]]:
    season, fixtures = CASES[name]
    return {v.message: (v.teams, v.dates) for v in violations(season, fixtures)}


def test_violations_are_located():
    s = _located("structure")
    assert s["02/09/2025 : C joue contre elle-même."] == (("C",), (d("02/09/2025"),))
    assert s["02/09/2025 : cette date ne fait pas partie de la saison."] == ((), (d("02/09/2025"),))
    assert s["01/09/2025 : équipe inconnue « Z »."] == (("Z",), (d("01/09/2025"),))
    assert s["B joue 1 match(s) au lieu de 2."] == (("B",), ())
    assert s["C aide 2 fois au lieu de 1."] == (("C",), ())
    c = _located("capacite_et_comptes")
    assert c["08/09/2025 : pas d'équipe aide."] == ((), (d("08/09/2025"),))
    assert c["22/09/2025 : 2 match(s) au lieu de 1."] == ((), (d("22/09/2025"),))
    assert c["22/09/2025 : B joue 2 matchs."] == (("B",), (d("22/09/2025"),))
    assert c["A et B se rencontrent 2 fois."] == (("A", "B"), (d("01/09/2025"), d("22/09/2025")))
    assert c["A joue 3 matchs en moins de 31 jours : 01/09/2025, 15/09/2025, 22/09/2025."] == (
        ("A",),
        (d("01/09/2025"), d("15/09/2025"), d("22/09/2025")),
    )
    assert _located("reserve")["06/10/2025 : 2 matchs pour 1 place(s)."] == ((), (d("06/10/2025"),))
    assert _located("sans_aide")[
        "01/09/2025 : équipe aide « E » alors que la ligue n'en a pas (« aides_par_equipe: 0 »)."
    ] == (("E",), (d("01/09/2025"),))
    m = _located("aides_multiples")
    assert m["01/09/2025 : plusieurs équipes aides."] == ((), (d("01/09/2025"),))
    assert m["01/09/2025 : A aide et joue le même soir."] == (("A",), (d("01/09/2025"),))
    p = _located("lieux_et_paires")
    assert p["15/09/2025 (Salle B) : le match A – E n'oppose aucune équipe du lieu (C, D)."] == (
        ("A", "E"),
        (d("15/09/2025"),),
    )
    assert p["A et B s'affrontent alors que c'est interdit."] == (("A", "B"), (d("01/09/2025"),))
    assert p["A et C devaient s'affronter."] == (("A", "C"), ())
    k = _located("charges_et_contraintes")
    assert k["A est engagée le 08/09/2025 alors qu'elle est indisponible."] == (
        ("A",),
        (d("08/09/2025"),),
    )
    assert k["E devait jouer le 08/09/2025."] == (("E",), (d("08/09/2025"),))
    assert k["Le match fixé A – C du 01/09/2025 n'y est pas."] == (("A", "C"), (d("01/09/2025"),))
    assert k["B devait aider le 08/09/2025."] == (("B",), (d("08/09/2025"),))
