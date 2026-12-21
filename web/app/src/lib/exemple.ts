// La saison d'exemple anonymisée (exemples/saison-exemple.yaml).
import { ORDRE_PAR_DEFAUT, type Saison } from "./saison"

const NOMS = "ABCDEFGHIJK".split("").map((l) => `Équipe ${l}`)
const DATES = [
  "27/11/2025", "04/12/2025", "05/12/2025", "06/12/2025", "08/01/2026", "10/01/2026",
  "22/01/2026", "24/01/2026", "29/01/2026", "31/01/2026", "02/02/2026", "03/02/2026",
  "05/02/2026", "26/02/2026", "05/03/2026", "12/03/2026", "13/03/2026", "19/03/2026",
  "21/03/2026", "28/03/2026", "23/04/2026", "30/04/2026",
]
const INDISPONIBLES: Record<string, string> = {
  "27/11/2025": "ABI", "04/12/2025": "IE", "05/12/2025": "AGB", "06/12/2025": "AGB",
  "10/01/2026": "A", "24/01/2026": "A", "29/01/2026": "BKE", "31/01/2026": "AKE",
  "02/02/2026": "K", "03/02/2026": "IK", "05/03/2026": "I", "13/03/2026": "A",
  "19/03/2026": "G", "28/03/2026": "GH", "23/04/2026": "G", "30/04/2026": "B",
}
const IMPOSEES: Record<string, string> = { "29/01/2026": "C", "31/01/2026": "I" }

export function saisonExemple(): Saison {
  const equipes = NOMS.map((nom, i) => ({ id: `e${i}`, nom, bonus: false }))
  const dates = DATES.map((texte, i) => ({ id: `d${i}`, texte, lieu: "Cazard", matchs: 1, reserve: false }))
  const idEquipe = (lettre: string) => `e${"ABCDEFGHIJK".indexOf(lettre)}`
  const idDate = (texte: string) => `d${DATES.indexOf(texte)}`
  const cases: Saison["cases"] = {}
  for (const [d, lettres] of Object.entries(INDISPONIBLES))
    for (const l of lettres) cases[`${idEquipe(l)}|${idDate(d)}`] = "indisponible"
  for (const [d, lettres] of Object.entries(IMPOSEES))
    for (const l of lettres) cases[`${idEquipe(l)}|${idDate(d)}`] = "joue"
  return {
    nom: "Ligue A — exemple anonymisé",
    matchsParEquipe: 4,
    avecAide: true,
    aidesAuPlusJuste: false,
    aidesParEquipe: 2,
    chargeMatchs: { maximum: 2, jours: 31 },
    chargeEngagements: { maximum: 3, jours: 7 },
    plafondEcart: 21,
    equipes,
    lieux: ["Cazard"],
    dates,
    equipesDuLieu: {},
    regleDuLieu: {},
    deplacementsLongs: {},
    cases,
    interdites: [],
    imposees: [],
    fixes: [],
    objectifs: [...ORDRE_PAR_DEFAUT],
    duree: "approfondi",
    saisonPrecedente: null,
  }
}
