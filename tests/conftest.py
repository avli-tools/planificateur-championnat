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
