// Les exemples de l'accueil : équipes, dates, lieux et nombre de matchs de la saison
// 2025-2026 de chaque ligue, d'après le planning staff ; contraintes tirées au hasard
// (21 décembre 2026). Voir docs/conception/web/accueil-exemples.puml.
import { tirerContraintes, type Quantites } from "./aleatoire"
import { normaliserSaison, saisonVide, type Charge, type Saison } from "./saison"

export type Exemple = {
  id: "ligue-a" | "liju" | "liev" | "poussins"
  titre: string
  /** « N équipes, M dates », lu dans les données, sans tirage. */
  resume: string
  saison: () => Saison
}
const C = "Cazard"
const R = "Salle des Remparts, La Tour-de-Peilz"
const B = "Aula du Belvédère"
const E = "Aula de l'Élysée"

type Ligne = [texte: string, lieu: string, matchs?: number]
type Donnees = {
  titre: string
  equipes: string[]
  bonus?: string[]
  dates: Ligne[]
  matchsParEquipe: number
  /** Absent : pas d'équipe aide. « juste » : réparties au plus juste. */
  aides?: number | "juste"
  aTrois?: boolean
  chargeMatchs?: Charge
  equipesDuLieu?: Record<string, string>
  quantites: Quantites
  /** Une graine par ligue : en changer une ne touche pas les autres exemples. */
  graine: number
}

function construire(d: Donnees): Saison {
  const equipes = d.equipes.map((nom, i) => ({ id: `e${i}`, nom, bonus: d.bonus?.includes(nom) ?? false }))
  const id = (nom: string) => equipes.find((e) => e.nom === nom)!.id
  const dates = d.dates.map(([texte, lieu, matchs = 1], i) => ({ id: `d${i}`, texte, lieu, matchs, reserve: false }))
  const base: Saison = {
    ...saisonVide(),
    nom: `${d.titre} 2025-2026 — exemple, contraintes tirées au hasard`,
    ...(d.aTrois ? { equipesParMatch: 3 as const } : {}),
    matchsParEquipe: d.matchsParEquipe,
    ...(d.chargeMatchs ? { chargeMatchs: d.chargeMatchs } : {}),
    avecAide: d.aides !== undefined,
    aidesAuPlusJuste: d.aides === "juste",
    aidesParEquipe: typeof d.aides === "number" ? d.aides : 1,
    equipes,
    lieux: [...new Set(dates.map((x) => x.lieu))],
    dates,
    equipesDuLieu: Object.fromEntries(Object.entries(d.equipesDuLieu ?? {}).map(([lieu, nom]) => [lieu, [id(nom)]])),
  }
  return normaliserSaison(tirerContraintes(base, d.graine, d.quantites))
}

const LIGUE_A: Donnees = {
  titre: "Ligue A",
  equipes: ["Brunch à la ferme", "Captain Neo", "GIN", "HeiDi", "L'Échappée Belle", "La Clim", "La Gilberte",
    "Les Bleu·e·x·s", "PIP", "Rictus Impra", "U'Nyon"],
  dates: [
    ["27/11/2025", C], ["04/12/2025", C], ["05/12/2025", C], ["06/12/2025", C], ["08/01/2026", C],
    ["10/01/2026", C], ["22/01/2026", C], ["24/01/2026", C], ["29/01/2026", R], ["31/01/2026", R],
    ["02/02/2026", B], ["03/02/2026", B], ["05/02/2026", B], ["26/02/2026", C], ["05/03/2026", C],
    ["12/03/2026", E], ["13/03/2026", E], ["19/03/2026", C], ["21/03/2026", C], ["28/03/2026", C],
    ["23/04/2026", C], ["30/04/2026", C],
  ],
  matchsParEquipe: 4,
  aides: 2,
  quantites: { indisponibles: [1, 4], presences: 2, interdites: 2, imposees: 1, deplacements: 3, lieuxLointains: [R] },
  graine: 2026,
}

const LIJU: Donnees = {
  titre: "LIJU",
  equipes: ["AMIS", "Beaulieu", "BRIC", "Camorra", "GAP", "GAP 2", "Michel", "NOM", "Roomies"],
  dates: [
    ["28/11/2025", C], ["06/12/2025", C], ["09/01/2026", C], ["10/01/2026", C], ["23/01/2026", C],
    ["30/01/2026", R], ["28/02/2026", C, 2], ["06/03/2026", C], ["07/03/2026", C], ["14/03/2026", E, 2],
    ["20/03/2026", C], ["21/03/2026", C], ["27/03/2026", C], ["28/03/2026", C], ["24/04/2026", C],
    ["25/04/2026", C],
  ],
  matchsParEquipe: 4,
  // Du 28/02 au 28/03, 10 matchs en 29 jours : 20 places pour 9 équipes, il faut en
  // laisser jouer 3 en 31 jours, comme en 2025-2026.
  chargeMatchs: { maximum: 3, jours: 31 },
  // En 2025-2026, une aide par match : 18 aides. L'outil n'en connaît qu'une par date :
  // 16 aides pour 9 équipes, réparties au plus juste.
  aides: "juste",
  quantites: { indisponibles: [1, 3], presences: 2, interdites: 2, imposees: 1, deplacements: 2, lieuxLointains: [R] },
  graine: 2026,
}

const LIEV: Donnees = {
  titre: "LIEV",
  equipes: ["Aubonne", "Belvédère", "Bergières", "Béthusy", "Blonay", "Cheseaux", "Cossonay", "Crissier", "Échallens",
    "Écublens", "Egzeko", "Élysée", "Épalinges", "Grandson", "Impro Azur", "Morges", "Moucherooms", "Préverenges",
    "Prilly", "Renens", "Tour-de-Peilz"],
  // 21 équipes × 3 matchs : un nombre impair de places. Belvédère a joué un quatrième match.
  bonus: ["Belvédère"],
  dates: [
    ["07/01/2026", C, 2], ["10/01/2026", C], ["28/01/2026", R, 2], ["31/01/2026", R, 2], ["04/02/2026", B, 2],
    ["07/03/2026", C, 2], ["11/03/2026", E, 2], ["14/03/2026", E], ["18/03/2026", C, 2], ["21/03/2026", C],
    ["25/03/2026", B, 2], ["26/03/2026", B], ["28/03/2026", C], ["22/04/2026", C, 2], ["25/04/2026", C],
    ["29/04/2026", C, 2], ["06/05/2026", C, 2], ["07/05/2026", C], ["08/05/2026", C], ["09/05/2026", C, 2],
  ],
  matchsParEquipe: 3,
  // Tour-de-Peilz et Belvédère ont joué dans leur lieu en 2025-2026 ; l'Élysée non, elle
  // est ajoutée à la main pour montrer les trois aulas.
  equipesDuLieu: { [R]: "Tour-de-Peilz", [B]: "Belvédère", [E]: "Élysée" },
  quantites: { indisponibles: [2, 4], presences: 3, interdites: 2, imposees: 2, deplacements: 4, lieuxLointains: [R, B, E] },
  graine: 2026,
}

const POUSSINS: Donnees = {
  titre: "Poussins",
  equipes: ["Belvédère", "Béthusy", "Crissier", "Élysée", "Grandson", "IS-Kids", "Préverenges", "Prilly",
    "Villamont/St-Roch"],
  dates: [
    ["28/02/2026", C, 2], ["07/03/2026", C], ["14/03/2026", E], ["21/03/2026", C], ["28/03/2026", C],
    ["25/04/2026", C, 2], ["09/05/2026", C],
  ],
  matchsParEquipe: 3,
  aTrois: true,
  quantites: { indisponibles: [1, 1], presences: 2, interdites: 1, imposees: 1, deplacements: 1, lieuxLointains: [E] },
  graine: 2026,
}

const resume = (d: Donnees) =>
  `${d.equipes.length} équipes, ${d.dates.length} dates${d.aTrois ? ", matchs à trois" : ""}`
const exemple = (id: Exemple["id"], d: Donnees): Exemple =>
  ({ id, titre: d.titre, resume: resume(d), saison: () => construire(d) })

export const EXEMPLES: Exemple[] = [
  exemple("ligue-a", LIGUE_A),
  exemple("liju", LIJU),
  exemple("liev", LIEV),
  exemple("poussins", POUSSINS),
]
