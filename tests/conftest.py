"""Small anonymized seasons for the tests."""

import copy

import pytest

from planificateur import config
from planificateur.calendrier import Fixture
from planificateur.resolution import SOLVERS, Options

# Five teams, two matches each, five weekly dates: each team helps once.
BASE = {
    "saison": "Test",
    "equipes": ["A", "B", "C", "D", "E"],
    "parametres": {
        "matchs_par_equipe": 2,
        "charge_matchs": {"maximum": 2, "jours": 31},
        "charge_engagements": {"maximum": 3, "jours": 7},
    },
    "dates": ["01/09/2025", "08/09/2025", "15/09/2025", "22/09/2025", "29/09/2025"],
}


@pytest.fixture(params=SOLVERS)
def fast(request) -> Options:
    """Options for small cases, once per solver: every test using it runs with each solver."""
    return Options(time_limit=10, workers=4, solver=request.param)


def make_data(params=None, **sections):
    data = copy.deepcopy(BASE)
    data.update(sections)
    data["parametres"].update(params or {})
    return data


def make_season(params=None, **sections) -> config.Season:
    return config.parse(make_data(params, **sections))


def d(text: str):
    """Date from JJ/MM/AAAA."""
    import datetime as dt

    return dt.datetime.strptime(text, "%d/%m/%Y").date()


def no_helper_data(dates=None):
    """Four teams, two matches each, no helper team (LIEV, LIJU)."""
    data = make_data(
        {"aides_par_equipe": 0},
        equipes=["A", "B", "C", "D"],
        dates=dates or ["01/09/2025", "08/09/2025", "15/09/2025", "22/09/2025"],
    )
    del data["parametres"]["charge_engagements"]
    return data


# Two matches on the first date, one on each of the others.
VARIABLE_DATES = [{"01/09/2025": 2}, "08/09/2025", "15/09/2025"]


DAILY = ["01/09/2025", "02/09/2025", "03/09/2025", "04/09/2025", "05/09/2025"]
# The five base dates are mandatory; the sixth may stay empty.
RESERVE = ["06/10/2025"]

# A valid schedule for variable_season(): two matches on 01/09, no helper team.
NO_HELPER = [
    Fixture(d("01/09/2025"), "A", "B", None),
    Fixture(d("01/09/2025"), "C", "D", None),
    Fixture(d("08/09/2025"), "A", "C", None),
    Fixture(d("15/09/2025"), "B", "D", None),
]


def variable_season(**sections) -> config.Season:
    data = no_helper_data(VARIABLE_DATES)
    data.update(sections)
    return config.parse(data)


def bonus_season(**sections) -> config.Season:
    """The base season with a sixth, reserve date and a looser match load."""
    return make_season(
        {"charge_matchs": {"maximum": 3, "jours": 31}}, dates_de_reserve=RESERVE, **sections
    )


# Seven dates, two of them with two matches: nine matches in all.
TRIO_DATES = [
    {"06/09/2025": 2},
    "20/09/2025",
    "04/10/2025",
    {"18/10/2025": 2},
    "01/11/2025",
    "15/11/2025",
    "29/11/2025",
]


def trio_data(teams=9, dates=None, matches=3):
    """Three-team matches (Poussins): nine teams, three matches each, no helper team."""
    data = make_data(
        {"equipes_par_match": 3, "matchs_par_equipe": matches},
        equipes=[chr(ord("A") + i) for i in range(teams)],
        dates=dates or TRIO_DATES,
    )
    del data["parametres"]["charge_engagements"]
    return data


def trio(date: str, a: str, b: str, c: str) -> Fixture:
    return Fixture(d(date), a, b, None, team3=c)


# A valid schedule for trio_season(): the lines of three parallel classes of the affine
# plane of order 3, so no pair meets twice; no team plays three dates in 28 days.
TRIO_VALID = [
    trio("06/09/2025", "A", "B", "C"),
    trio("06/09/2025", "D", "E", "F"),
    trio("20/09/2025", "G", "H", "I"),
    trio("04/10/2025", "B", "F", "G"),
    trio("18/10/2025", "B", "E", "H"),
    trio("18/10/2025", "C", "F", "I"),
    trio("01/11/2025", "A", "D", "G"),
    trio("15/11/2025", "C", "D", "H"),
    trio("29/11/2025", "A", "E", "I"),
]


def trio_season(**sections) -> config.Season:
    data = trio_data()
    data.update(sections)
    return config.parse(data)
