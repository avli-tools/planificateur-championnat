"""Schedule export: Markdown (to read and share) and CSV (for spreadsheets)."""

import csv
import io
from pathlib import Path

from planificateur.calendrier import Fixture
from planificateur.config import PROVISIONAL_LINE_START, Season, format_date
from planificateur.validateur import Summary, bonus_matches, score

_WEEKDAYS = ("lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim.")
HEADER = ("Date", "Lieu", "Équipe 1", "Équipe 2", "Équipe aide")
# Three-team seasons only (ADR 005): two-team files stay as they were, byte for byte.
HEADER_THREE = ("Date", "Lieu", "Équipe 1", "Équipe 2", "Équipe 3", "Équipe aide")
# Headers this tool wrote in earlier versions: such files may be regenerated.
PROVISIONAL_CSV_LINE = f"{PROVISIONAL_LINE_START} : il ne respecte pas toutes les contraintes"
_OWN_CSV_HEADERS = (
    ";".join(HEADER),
    ";".join(HEADER_THREE),
    PROVISIONAL_CSV_LINE,
    "Date;Équipe 1;Équipe 2;Équipe organisatrice",
)
MARKDOWN_TITLE = "# Calendrier — "


class OutputError(Exception):
    """The schedule could not be written; the message says why, in French."""


class OverwriteError(OutputError):
    """The output path holds a file that this tool did not generate."""


def _long_date(date) -> str:
    return f"{_WEEKDAYS[date.weekday()]} {format_date(date)}"


def _table(header: tuple[str, ...], rows: list[tuple[str, ...]]) -> list[str]:
    lines = ["| " + " | ".join(header) + " |", "|" + "|".join(" --- " for _ in header) + "|"]
    lines += ["| " + " | ".join(row) + " |" for row in rows]
    return lines


def _header(season: Season) -> tuple[str, ...]:
    return HEADER_THREE if season.match_size == 3 else HEADER


def _row(season: Season, f: Fixture, date: str) -> tuple[str, ...]:
    """A line of the schedule: date, venue, the teams of the match, the helper."""
    teams = (*f.teams, "")[:3] if season.match_size == 3 else (f.team1, f.team2)
    return (date, season.venue(f.date), *teams, f.helper or "")


def _and(names: list[str]) -> str:
    """« A », « A et B », « A, B et C »."""
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + f" et {names[-1]}"


def _days(value: int | None) -> str:
    return "–" if value is None else f"{value} j"


def markdown(
    season: Season,
    fixtures: list[Fixture],
    summary: Summary,
    warnings: list[str] | None = None,
    corrected: bool = False,
) -> str:
    """``corrected``: a schedule corrected by hand in the page (ADR 004); ``warnings``
    are then the rules it breaks, and it is not called provisional."""
    lines = [f"{MARKDOWN_TITLE}{season.name}", ""]
    if corrected:
        state = (
            "il ne respecte pas toutes les contraintes."
            if warnings
            else "toutes les règles obligatoires sont respectées."
        )
        lines.append(f"> **Corrigé à la main** : {state}")
        if warnings:
            lines.append(">")
            lines += [f"> - {w}" for w in warnings]
        lines.append("")
    elif warnings:
        lines += [
            "> **Attention, calendrier provisoire** : il ne respecte pas toutes les contraintes.",
            ">",
        ]
        lines += [f"> - {w}" for w in warnings]
        lines.append("")

    rows = [_row(season, f, _long_date(f.date)) for f in fixtures]
    lines += _table(_header(season), rows)
    owners: dict[Fixture, list[str]] = {}
    for team, f in bonus_matches(season, fixtures).items():
        owners.setdefault(f, []).append(team)
    if owners:
        lines.append("")
        for f in sorted(owners, key=lambda f: (f.date, f.teams)):
            lines.append(
                f"- {_long_date(f.date)}, {' – '.join(f.teams)} : match bonus de "
                + _and(sorted(owners[f]))
                + "."
            )

    helpers = season.has_helpers
    lines += ["", "## Résumé par équipe", ""]
    if helpers:
        lines += ["Un engagement, c'est jouer ou aider une soirée.", ""]
        header = ("Équipe", "Matchs", "Aides", "Écart min. engagements", "Écart min. matchs")
        rows = [
            (
                t.team,
                ", ".join(format_date(d) for d in t.matches),
                ", ".join(format_date(d) for d in t.helped),
                _days(t.engagement_gap),
                _days(t.match_gap),
            )
            for t in summary.teams
        ]
    else:
        header = ("Équipe", "Matchs", "Écart min. matchs")
        rows = [
            (t.team, ", ".join(format_date(d) for d in t.matches), _days(t.match_gap))
            for t in summary.teams
        ]
    lines += _table(header, rows)

    values = score(season, fixtures)
    lines.append("")
    if helpers:
        lines.append(
            "- Écart minimal entre deux engagements d'une même équipe : "
            f"{_days(summary.engagement_gap)}"
        )
    lines += [
        f"- Écart minimal entre deux matchs d'une même équipe : {_days(summary.match_gap)}",
        f"- Écart total à la répartition idéale des matchs : {summary.regularity:.0f} jours",
        f"- Jour de semaine le plus fréquent, cumulé sur les équipes : {values['jours']:.0f}",
    ]
    if season.bonus:
        lines.append(f"- Participations bonus : {values['matchs_bonus']:.0f}")
    if season.long_trips:
        lines.append(f"- Engagements dans un lieu à éviter : {values['deplacements']:.0f}")
    if season.match_size == 3:
        lines.append(f"- Rencontres répétées d'une même paire : {values['varier_adversaires']:.0f}")
    if season.previous_pairs:
        lines.append(
            f"- Rencontres déjà jouées la saison précédente : {values['nouvelles_affiches']:.0f}"
        )
    lines.append("")
    return "\n".join(lines)


def csv_text(season: Season, fixtures: list[Fixture], provisional: bool = False) -> str:
    """Semicolon-separated, as expected by spreadsheets configured in French. A provisional
    schedule starts with a warning line, so that it is not lost in a spreadsheet."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";", lineterminator="\n")
    if provisional:
        writer.writerow((PROVISIONAL_CSV_LINE,))
    writer.writerow(_header(season))
    for f in fixtures:
        writer.writerow(_row(season, f, format_date(f.date)))
    return buffer.getvalue()


def write(
    directory: Path,
    stem: str,
    season: Season,
    fixtures: list[Fixture],
    summary: Summary,
    warnings: list[str] | None = None,
) -> tuple[Path, Path]:
    md_path, csv_path = directory / f"{stem}.md", directory / f"{stem}.csv"
    contents = [
        (md_path, markdown(season, fixtures, summary, warnings), "utf-8"),
        # UTF-8 with BOM so that Excel shows accents correctly.
        (csv_path, csv_text(season, fixtures, provisional=bool(warnings)), "utf-8-sig"),
    ]
    try:
        directory.mkdir(parents=True, exist_ok=True)
        _check_overwrite(md_path, (MARKDOWN_TITLE,))
        _check_overwrite(csv_path, _OWN_CSV_HEADERS)
        # Both files are written aside first: an error leaves the previous pair intact.
        temporary = []
        for path, text, encoding in contents:
            aside = path.with_name(path.name + ".tmp")
            aside.write_text(text, encoding=encoding)
            temporary.append((aside, path))
        for aside, path in temporary:
            aside.replace(path)
    except OSError as exc:
        where = exc.filename or directory
        raise OutputError(
            f"Impossible d'écrire le calendrier ({where}) : {exc.strerror}. Fermez le fichier "
            "s'il est ouvert dans un tableur, ou choisissez un autre dossier avec --sortie."
        ) from None
    return md_path, csv_path


def is_own(path: Path) -> bool:
    """True if ``path`` is a schedule this tool wrote (Markdown or CSV)."""
    try:
        _check_overwrite(path, (MARKDOWN_TITLE,) if path.suffix == ".md" else _OWN_CSV_HEADERS)
    except (OverwriteError, OSError):
        return False
    return path.exists()


def _check_overwrite(path: Path, own_starts: tuple[str, ...]) -> None:
    """Only replace files that this tool wrote (they start with a known header)."""
    if not path.exists():
        return
    # Re-saved by a spreadsheet, the file may no longer be UTF-8: accented letters are
    # then unreadable, so only the other characters are compared.
    with path.open(encoding="utf-8-sig", errors="replace") as file:
        start = _plain(file.read(max(map(len, own_starts))))
    if not any(start.startswith(_plain(own)) for own in own_starts):
        raise OverwriteError(
            f"{path} existe déjà et n'est pas un calendrier généré par cet outil : "
            "il n'a pas été modifié. Choisissez un autre dossier avec --sortie."
        )


def _plain(text: str) -> str:
    return "".join(c if c.isascii() else "?" for c in text)
