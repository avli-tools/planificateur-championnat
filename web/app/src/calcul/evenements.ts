// Messages échangés avec le worker du moteur (ADR 003, point 8). Les champs suivent
// ceux que construit src/planificateur/web.py.

export type Phase = "calcul" | "diagnostic" | "provisoire"
export type Onglet = "saison" | "equipes" | "dates" | "contraintes" | "objectifs"

export type ErreurPython = { onglet: Onglet; section: string; message: string }
export type ObjectifVerifie = { nom: string; actif: boolean; raison: string }
export type Verification = {
  erreurs: ErreurPython[]
  avertissements: string[]
  problemes_certains: string[]
  objectifs: ObjectifVerifie[]
}
export type LigneCalendrier = {
  date: string // identifiant de la date dans la page
  texte: string // JJ/MM/AAAA
  equipe1: string
  equipe2: string
  equipe3?: string // seulement pour un match à trois (ADR 005)
  aide: string
  bonus: boolean
}
export type EtapeFinie = { nom: string; valeur: number; prouve: boolean }

type Base = { requete: number; phase: Phase }
export type Calendrier = Base & {
  type: "calendrier"
  etape: number
  valeurs: Record<string, number>
  lignes: LigneCalendrier[]
  csv: string
  markdown: string
}
export type Evenement =
  | { type: "pret" }
  | (Base & { type: "signe_de_vie" })
  | (Base & { type: "etape"; i: number; n: number; nom: string; secondes_restantes: number })
  | (Base & { type: "etape_finie" } & EtapeFinie)
  | Calendrier
  | (Base & { type: "fin"; statut: "optimal" | "faisable" | "inconnu"; etapes: EtapeFinie[] })
  | (Base & { type: "impossible"; problemes_certains: string[] })
  | (Base & { type: "erreurs"; erreurs: ErreurPython[] })
  | (Base & { type: "panne"; message: string })

// Messages de la page vers le worker.
export type Demande =
  | { type: "check"; requete: number; page: string }
  | { type: "paires"; requete: number; texte: string }
  | { type: "run"; requete: number; page: string; duree: string }
  | { type: "verifier_calendrier"; requete: number; page: string; lignes: string; corrige: boolean } // lignes en JSON

// Vérification d'un calendrier corrigé à la main (ADR 004, section 6).
export type RegleSituee = { message: string; equipes: string[]; dates: string[] }
export type ResultatVerification =
  | { ok: true; regles: RegleSituee[]; valeurs: Record<string, number>; lignes: LigneCalendrier[]; csv: string; markdown: string }
  | { ok: false; raison: string }
export type CalendrierVerifie = {
  type: "calendrier_verifie"
  requete: number
  erreur?: string
  regles?: RegleSituee[]
  valeurs?: Record<string, number>
  lignes?: LigneCalendrier[]
  csv?: string
  markdown?: string
}
