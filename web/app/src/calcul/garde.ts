// Ce que le navigateur garde d'un calcul, et les petites fonctions partagées par
// l'écran du calcul et celui du résultat (ADR 004, section 7).
import type { LigneCalendrier, ResultatVerification } from "./evenements"
import { cleMatch, equipesDe, type Planning } from "./grille"

/** Une clé par nom de saison : l'adresse github.io est partagée avec d'autres outils. */
export const cleSaison = (nom: string) => `planificateur-championnat:${nom}`

// Les objectifs « chaque équipe » additionnent l'écart de chaque équipe.
const UNITE: Record<string, string> = {
  ecart_matchs: " jours",
  ecart_engagements: " jours",
  ecart_matchs_equipes: " jours, cumulés sur les équipes",
  ecart_engagements_equipes: " jours, cumulés sur les équipes",
}

export const valeurLisible = (nom: string, v: number | null | undefined) =>
  v === null || v === undefined
    ? "–"
    : v.toLocaleString("fr-CH", { maximumFractionDigits: 1 }) + (UNITE[nom] ?? "")

/** Les matchs bonus d'un calendrier, par clé de match. */
export function bonusDe(lignes: LigneCalendrier[]): Set<string> {
  return new Set(lignes.filter((l) => l.bonus).map((l) => cleMatch({ date: l.date, equipes: equipesDe(l) })))
}

/** L'empreinte d'une version vérifiée : ses lignes et la saison de référence. */
export const empreinte = (lignes: LigneCalendrier[], reference: string) => JSON.stringify([lignes, reference])

export type Verifie = Extract<ResultatVerification, { ok: true }>
/** La version corrigée gardée avec le calendrier calculé (ADR 004, section 7). */
export type CorrigeGarde = {
  planning: Planning
  quand: string
  telecharge?: boolean
  empreinteTelechargee?: string
  verifie?: { empreinte: string; resultat: Verifie }
}

/** Forme d'un `corrige` relu de localStorage ; undefined s'il est mal formé. */
export function corrigeValide(x: unknown): CorrigeGarde | undefined {
  const c = x as CorrigeGarde | undefined
  const ok =
    !!c && typeof c.quand === "string" && Array.isArray(c.planning?.matchs) &&
    typeof c.planning?.aides === "object" && c.planning.aides !== null &&
    c.planning.matchs.every((m) => typeof m?.date === "string" && Array.isArray(m?.equipes))
  if (!ok) return undefined
  // Un résultat vérifié incomplet (ancien format) est oublié : il sera revérifié.
  const r = c.verifie?.resultat
  const verifieOk =
    !!r && typeof c.verifie?.empreinte === "string" && Array.isArray(r.regles) && Array.isArray(r.lignes) &&
    typeof r.csv === "string" && typeof r.markdown === "string" && typeof r.valeurs === "object"
  return verifieOk ? c : { ...c, verifie: undefined }
}
