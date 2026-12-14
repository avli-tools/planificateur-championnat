"""What every solver shares: the stages, the local constraints, and the model interface.

Pure Python: importing this module (or ``resolution``, ``diagnostic``) never loads
OR-Tools, so that the HiGHS path runs in Pyodide. Each solver's module is only
imported by ``build``, when that solver is asked for.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

from planificateur.calendrier import Fixture
from planificateur.config import Season, format_date
from planificateur.validateur import Summary

SOLVERS = ("cp-sat", "highs")


@dataclass(frozen=True)
class SoftConstraint:
    """A local constraint that the diagnostic may drop."""

    kind: str  # "indisponibilite", "presence", "rencontre_interdite", "rencontre_imposee"...
    item: object  # the (team, date), pair or FixedMatch from the Season
    description: str

    @property
    def key(self) -> tuple[str, object]:
        return (self.kind, self.item)


@dataclass(frozen=True)
class Outcome:
    status: str  # "optimal", "faisable", "impossible" or "inconnu"
    value: float | None = None  # objective value, when a solution was found

    @property
    def found(self) -> bool:
        return self.status in ("optimal", "faisable")


@dataclass(frozen=True)
class StageSpec:
    """One objective of the lexicographic order (see README)."""

    name: str  # passed to SolverModel.objective()
    label: str
    maximize: bool
    measure: Callable[[Summary], float]  # the stage's value, measured on a schedule
    scaled: bool = False  # the solver's objective is value × (matches per team + 1)

    def divisor(self, season: Season) -> int:
        return season.matches_per_team + 1 if self.scaled else 1


STAGES = (
    StageSpec(
        "engagement_gap",
        "Écart minimal entre deux engagements (jours)",
        True,
        lambda s: s.engagement_gap or 0,
    ),
    StageSpec(
        "match_gap",
        "Écart minimal entre deux matchs (jours)",
        True,
        lambda s: s.match_gap or 0,
    ),
    StageSpec(
        "engagement_gap_sum",
        "Somme des écarts minimaux entre engagements, par équipe (jours)",
        True,
        lambda s: sum(t.engagement_gap or 0 for t in s.teams),
    ),
    StageSpec(
        "match_gap_sum",
        "Somme des écarts minimaux entre matchs, par équipe (jours)",
        True,
        lambda s: sum(t.match_gap or 0 for t in s.teams),
    ),
    StageSpec(
        "regularity",
        "Écart total à la répartition idéale (jours)",
        False,
        lambda s: s.regularity,
        scaled=True,
    ),
)


class SolverModel(Protocol):
    """A season built for one solver. Expressions and constraints are the solver's own."""

    season: Season
    soft: list[SoftConstraint]  # empty unless built with relax_local
    kept: dict[tuple[str, object], Any]  # SoftConstraint.key -> 0/1 variable "still enforced"

    def add(self, constraint: Any) -> None: ...

    def objective(self, name: str) -> Any:
        """The expression of a stage (see STAGES), built on first request."""

    def optimize(self, expr: Any, maximize: bool, options: Any) -> Outcome:
        """Solve; ``expr`` None means: any feasible schedule."""

    def fixtures(self) -> list[Fixture]:
        """The schedule of the last solution found."""

    def dropped(self) -> list[SoftConstraint]:
        """The local constraints dropped in the last solution found."""


def local_constraints(season: Season) -> list[SoftConstraint]:
    """Every local constraint of the season, in a stable order, without any solver."""
    index = {name: t for t, name in enumerate(season.teams)}
    result = []
    for name, date in sorted(season.unavailable, key=lambda x: (x[1], index[x[0]])):
        result.append(
            SoftConstraint(
                "indisponibilite", (name, date), f"{name} indisponible le {format_date(date)}"
            )
        )
    for name, date in sorted(season.forced, key=lambda x: (x[1], index[x[0]])):
        result.append(
            SoftConstraint("presence", (name, date), f"{name} doit jouer le {format_date(date)}")
        )
    for a, b in sorted(season.forbidden_pairs, key=lambda x: (index[x[0]], index[x[1]])):
        result.append(
            SoftConstraint("rencontre_interdite", (a, b), f"{a} et {b} ne doivent pas s'affronter")
        )
    for a, b in sorted(season.required_pairs, key=lambda x: (index[x[0]], index[x[1]])):
        result.append(
            SoftConstraint("rencontre_imposee", (a, b), f"{a} et {b} doivent s'affronter")
        )
    for fixed in season.fixed_matches:
        a, b = fixed.teams
        description = f"match fixé {a} – {b} le {format_date(fixed.date)}"
        if fixed.organizer:
            description += f" (organisation : {fixed.organizer})"
        result.append(SoftConstraint("match_fixe", fixed, description))
    return result


def build(season: Season, solver: str, relax_local: bool = False) -> SolverModel:
    """The season with every mandatory constraint, for the given solver.

    With ``relax_local``, each local constraint holds only while its ``kept`` variable is 1.
    """
    if solver == "cp-sat":
        from planificateur.modele import CpSatModel

        return CpSatModel(season, relax_local)
    if solver == "highs":
        from planificateur.modele_highs import HighsModel

        return HighsModel(season, relax_local)
    raise ValueError(f"Solveur inconnu : « {solver} ». Solveurs possibles : {', '.join(SOLVERS)}.")
