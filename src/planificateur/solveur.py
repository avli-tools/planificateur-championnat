"""Façade of the model (ADR 002): ``build``, the outcome of a solve, the local constraints.

Pure Python: importing this module (or ``resolution``, ``diagnostic``) never loads
OR-Tools, so that the HiGHS path runs in Pyodide. Each solver's adapter is only
imported by ``build``, when that solver is asked for.
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING

from planificateur.config import Season, format_date

if TYPE_CHECKING:
    from planificateur.modele import SeasonModel

SOLVERS = ("cp-sat", "highs")


@dataclass(frozen=True)
class SoftConstraint:
    """A local constraint that the diagnostic may drop."""

    kind: str  # "indisponibilite", "presence", "rencontre_interdite", "rencontre_imposee",
    # "match_fixe", "equipe_du_lieu" or "match_dans_le_lieu" (ADR 006)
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
    two = season.match_size == 2
    forbidden = "ne doivent pas s'affronter" if two else "ne doivent jamais être dans un même match"
    required = (
        "doivent s'affronter" if two else "doivent jouer au moins une fois dans un même match"
    )
    for a, b in sorted(season.forbidden_pairs, key=lambda x: (index[x[0]], index[x[1]])):
        result.append(SoftConstraint("rencontre_interdite", (a, b), f"{a} et {b} {forbidden}"))
    for a, b in sorted(season.required_pairs, key=lambda x: (index[x[0]], index[x[1]])):
        result.append(SoftConstraint("rencontre_imposee", (a, b), f"{a} et {b} {required}"))
    for fixed in season.fixed_matches:
        description = f"match fixé {' – '.join(fixed.teams)} le {format_date(fixed.date)}"
        if fixed.helper:
            description += f" (aide : {fixed.helper})"
        result.append(SoftConstraint("match_fixe", fixed, description))
    home = season.home_teams
    for date in season.dates:
        venue = season.venue(date)
        if venue in home and (venue, date) not in season.home_exempt:
            teams = ", ".join(sorted(home[venue]))
            result.append(
                SoftConstraint(
                    "equipe_du_lieu",
                    (venue, date),
                    f"chaque match à {venue} le {format_date(date)} oppose une équipe du lieu "
                    f"({teams})",
                )
            )
    for team, venue in season.home_once_couples():
        result.append(
            SoftConstraint(
                "match_dans_le_lieu", (team, venue), f"{team} joue au moins un match à {venue}"
            )
        )
    return result


def build(season: Season, solver: str, relax_local: bool = False) -> "SeasonModel":
    """The season with every mandatory constraint, for the given solver.

    With ``relax_local``, each local constraint holds only while its ``kept`` variable is 1.
    """
    from planificateur.modele import SeasonModel

    if solver == "cp-sat":
        from planificateur.adaptateurs.cpsat import CpSatBackend

        return SeasonModel(season, CpSatBackend(), relax_local)
    if solver == "highs":
        from planificateur.adaptateurs.highs import HighsBackend

        return SeasonModel(season, HighsBackend(), relax_local)
    raise ValueError(f"Solveur inconnu : « {solver} ». Solveurs possibles : {', '.join(SOLVERS)}.")
