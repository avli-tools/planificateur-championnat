"""A schedule: one line per match, independent of the solver."""

import datetime as dt
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Fixture:
    date: dt.date
    team1: str
    team2: str
    helper: str | None  # the helping team (« équipe aide »); None when the league has none
    team3: str | None = field(default=None, kw_only=True)  # three-team matches only

    @property
    def teams(self) -> tuple[str, ...]:
        """The teams of the match: two, or three in a three-team season."""
        if self.team3 is None:
            return (self.team1, self.team2)
        return (self.team1, self.team2, self.team3)
