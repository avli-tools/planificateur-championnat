"""The four examples of the home page (tests/pages/exemple-*.json, written by
web/app/src/lib/exemples.test.ts): the engine accepts them and finds a valid calendar."""

import json
from pathlib import Path

import pytest

from planificateur import web
from planificateur.resolution import Options, is_feasible

PAGES = sorted((Path(__file__).parent / "pages").glob("exemple-*.json"))


def test_the_four_examples_are_there():
    assert [p.stem for p in PAGES] == [
        "exemple-liev",
        "exemple-ligue-a",
        "exemple-liju",
        "exemple-poussins",
    ]


@pytest.mark.parametrize("path", PAGES, ids=lambda p: p.stem)
def test_an_example_has_no_error_and_no_certain_problem(path):
    answer = web.check(path.read_text(encoding="utf-8"))
    assert answer["erreurs"] == []
    assert answer["problemes_certains"] == []


@pytest.mark.parametrize("path", PAGES, ids=lambda p: p.stem)
def test_an_example_has_a_valid_calendar(path):
    season, _ = web.season_from_page(json.loads(path.read_text(encoding="utf-8")))
    assert is_feasible(season, Options(time_limit=60, solver="highs")) is True
