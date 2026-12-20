// La grille du calendrier (ADR 004) : le modèle de correction et les fonctions pures
// qui le transforment. Les règles restent au validateur Python ; ici, on ne fait que
// déplacer des matchs et des équipes aides, et décrire les cases.

import { aideEffective, equipesDuFixe, equipesParMatch, formaterDate, jourSemaine, lireDate, valider, type Saison } from "@/lib/saison"
import type { LigneCalendrier, RegleSituee } from "./evenements"

/** Un match : sa date et ses équipes (deux, ou trois dans une saison à trois, ADR 005). */
export type Match = { date: string; equipes: string[] }
/** Le validateur n'admet qu'une équipe aide par date : elle appartient à la date. */
export type Planning = { matchs: Match[]; aides: Record<string, string> }
export type { RegleSituee }

/** La seule fonction qui lit les équipes d'une ligne. */
export function equipesDe(l: LigneCalendrier): string[] {
  return l.equipe3 ? [l.equipe1, l.equipe2, l.equipe3] : [l.equipe1, l.equipe2]
}

export function cleMatch(m: Match): string {
  return `${m.date}|${[...m.equipes].sort().join("+")}`
}

export function planningDe(lignes: LigneCalendrier[]): Planning {
  const aides: Record<string, string> = {}
  for (const l of lignes) if (l.aide && !(l.date in aides)) aides[l.date] = l.aide
  return { matchs: lignes.map((l) => ({ date: l.date, equipes: equipesDe(l) })), aides }
}

function jour(s: Saison, date: string): number {
  const d = s.dates.find((x) => x.id === date)
  return (d && lireDate(d.texte)?.getTime()) ?? Number.POSITIVE_INFINITY
}

/** Les lignes du planning, triées par jour calendaire puis dans l'ordre d'origine
 *  (même règle que web.check_schedule), le texte des dates repris de la saison. */
export function lignesDe(p: Planning, s: Saison): LigneCalendrier[] {
  return p.matchs
    .map((m, i) => ({ m, i, t: jour(s, m.date) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map(({ m }) => ({
      date: m.date,
      texte: s.dates.find((d) => d.id === m.date)?.texte ?? "",
      equipe1: m.equipes[0] ?? "",
      equipe2: m.equipes[1] ?? "",
      // Une ligne à deux n'a pas de clé equipe3 : ses empreintes restent les mêmes.
      ...(m.equipes.length > 2 ? { equipe3: m.equipes[2] } : {}),
      aide: p.aides[m.date] ?? "",
      bonus: false,
    }))
}

/** Égaux s'ils donnent les mêmes matchs et les mêmes aides sur les dates jouées. */
export function memesPlannings(a: Planning, b: Planning): boolean {
  const forme = (p: Planning) => {
    const jouees = [...new Set(p.matchs.map((m) => m.date))].sort()
    return JSON.stringify([p.matchs.map(cleMatch).sort(), jouees.map((d) => [d, p.aides[d] ?? ""])])
  }
  return forme(a) === forme(b)
}

function avecDates(p: Planning, nouvelles: Map<string, string>): Planning {
  if (nouvelles.size === 0) return p
  return {
    matchs: p.matchs.map((m) => {
      const d = nouvelles.get(cleMatch(m))
      return d ? { date: d, equipes: [...m.equipes] } : m
    }),
    aides: { ...p.aides },
  }
}

export function deplacer(p: Planning, cle: string, date: string): Planning {
  return p.matchs.some((m) => cleMatch(m) === cle) ? avecDates(p, new Map([[cle, date]])) : p
}

export function echanger(p: Planning, cle1: string, cle2: string): Planning {
  const m1 = p.matchs.find((m) => cleMatch(m) === cle1)
  const m2 = p.matchs.find((m) => cleMatch(m) === cle2)
  if (!m1 || !m2) return p
  return avecDates(p, new Map([[cle1, m2.date], [cle2, m1.date]]))
}

export function changerAide(p: Planning, date: string, equipe: string): Planning {
  const aides = { ...p.aides }
  if (equipe) aides[date] = equipe
  else delete aides[date]
  return { matchs: p.matchs, aides }
}

export function echangerAides(p: Planning, d1: string, d2: string): Planning {
  const aides = { ...p.aides }
  const [a1, a2] = [p.aides[d1], p.aides[d2]]
  if (a2 === undefined) delete aides[d1]
  else aides[d1] = a2
  if (a1 === undefined) delete aides[d2]
  else aides[d2] = a1
  return { matchs: p.matchs, aides }
}

export type CaseCalendrier = {
  equipe: string
  date: string
  lettres: "" | "J" | "A" | "JA" | "J2"
  matchs: Match[]
  adversaires: string[]
  aide: boolean
  bonus: boolean
  indisponible: boolean
  doitJouer: boolean
  fixe: boolean
  regles: number[] // indices dans la liste des règles cassées
}

function memesEquipes(a: string[], b: string[]): boolean {
  return a.length === b.length && b.every((x) => a.includes(x))
}

/** Les cases de la grille, par clé `equipe|date`. `bonus` : clés des matchs bonus. */
export function casesCalendrier(
  s: Saison,
  p: Planning,
  regles: RegleSituee[],
  bonus: Set<string> = new Set(),
): Map<string, CaseCalendrier> {
  const jouees = new Set(p.matchs.map((m) => m.date))
  const cases = new Map<string, CaseCalendrier>()
  for (const e of s.equipes) {
    for (const d of s.dates) {
      const matchs = p.matchs.filter((m) => m.date === d.id && m.equipes.includes(e.id))
      const aide = aideEffective(s) && jouees.has(d.id) && p.aides[d.id] === e.id
      const lettres = matchs.length > 1 ? "J2" : matchs.length ? (aide ? "JA" : "J") : aide ? "A" : ""
      const fixe = s.fixes.some(
        (f) =>
          f.date === d.id &&
          ((f.aide === e.id && aide) ||
            matchs.some((m) => memesEquipes(m.equipes, equipesDuFixe(f)))),
      )
      cases.set(`${e.id}|${d.id}`, {
        equipe: e.id,
        date: d.id,
        lettres,
        matchs,
        adversaires: matchs.flatMap((m) => m.equipes.filter((x) => x !== e.id)),
        aide,
        bonus: matchs.some((m) => bonus.has(cleMatch(m))),
        indisponible: s.cases[`${e.id}|${d.id}`] === "indisponible",
        doitJouer: s.cases[`${e.id}|${d.id}`] === "joue",
        fixe,
        regles: regles.flatMap((r, i) => (r.equipes.includes(e.id) && r.dates.includes(d.id) ? [i] : [])),
      })
    }
  }
  return cases
}

export type Ecarts = { matchs: number | null; mobilisations: number | null }

/** Le plus petit écart, en jours, entre deux soirs où l'équipe joue, et entre deux soirs
 *  où elle joue ou aide. Lu sur les cases : un soir à deux matchs (J2) ou où l'on joue et
 *  aide (JA) compte une fois, et l'aide n'existe que là où la grille la montre. */
export function ecartsMinimaux(s: Saison, cases: Map<string, CaseCalendrier>): Map<string, Ecarts> {
  const plusPetit = (jours: number[]) => {
    const t = [...new Set(jours.filter(Number.isFinite))].sort((a, b) => a - b)
    const ecarts = t.slice(1).map((x, k) => Math.round((x - t[k]) / 86_400_000))
    return ecarts.length ? Math.min(...ecarts) : null
  }
  const resultat = new Map<string, Ecarts>()
  for (const e of s.equipes) {
    const c = s.dates.map((d) => cases.get(`${e.id}|${d.id}`)).filter((x) => x !== undefined)
    resultat.set(e.id, {
      matchs: plusPetit(c.filter((x) => x.matchs.length).map((x) => jour(s, x.date))),
      mobilisations: plusPetit(c.filter((x) => x.matchs.length || x.aide).map((x) => jour(s, x.date))),
    })
  }
  return resultat
}

/** L'étiquette lue par les lecteurs d'écran, toujours dans le même ordre. */
export function etiquetteCase(s: Saison, c: CaseCalendrier, choisie: boolean): string {
  const nom = (id: string) => s.equipes.find((e) => e.id === id)?.nom ?? id
  const d = s.dates.find((x) => x.id === c.date)
  const texte = d ? `${jourSemaine(d.texte)} ${d.texte}` : c.date
  const role = [
    c.adversaires.length ? `joue contre ${c.adversaires.map(nom).join(" et ")}` : "",
    c.aide ? "équipe aide" : "",
  ].filter(Boolean)
  const suite = [
    role.length ? role.join(" ; ") : "libre",
    c.bonus ? "match bonus" : "",
    c.indisponible ? "indisponible" : "",
    c.doitJouer ? "doit jouer ce jour-là" : "",
    c.fixe ? "fixé" : "",
    choisie ? "choisi" : "",
  ].filter(Boolean)
  return `${nom(c.equipe)}, ${texte}${d ? `, ${d.lieu}` : ""} : ${suite.join(" ; ")}`
}

/** La saison actuelle sert de référence si le calendrier s'y applique encore
 *  (décidé le 20 décembre 2026) ; sinon, la saison du calcul. La compatibilité se juge
 *  sur le calendrier calculé `p` : ses dates jouées gardent leur jour. Les dates de la
 *  version affichée doivent seulement exister dans la saison actuelle, pour qu'un match
 *  déplacé vers une date ajoutée après le calcul ne fasse pas basculer la référence. */
export function saisonDeReference(
  calcul: Saison,
  actuelle: Saison,
  p: Planning,
  affiche: Planning = p,
): "actuelle" | "calcul" {
  const ids = (s: Saison) => s.equipes.map((e) => e.id).sort().join("|")
  if (ids(calcul) !== ids(actuelle)) return "calcul"
  if (calcul.matchsParEquipe !== actuelle.matchsParEquipe) return "calcul"
  if (equipesParMatch(calcul) !== equipesParMatch(actuelle)) return "calcul"
  const jourDe = (s: Saison, id: string) => {
    const d = s.dates.find((x) => x.id === id)
    const t = d && lireDate(d.texte)
    return t ? formaterDate(t) : null
  }
  for (const date of new Set(p.matchs.map((m) => m.date))) {
    const j = jourDe(actuelle, date)
    if (j === null || j !== jourDe(calcul, date)) return "calcul"
  }
  for (const date of new Set(affiche.matchs.map((m) => m.date)))
    if (jourDe(actuelle, date) === null) return "calcul"
  return valider(actuelle).length ? "calcul" : "actuelle"
}

export const RYTHME_DIRECT = 5000

/** Faut-il afficher le dernier calendrier reçu ? Oui la première fois, puis au plus
 *  toutes les cinq secondes. */
export function doitAfficher(dernier: number | null, maintenant: number): boolean {
  return dernier === null || maintenant - dernier >= RYTHME_DIRECT
}

/** « 14 h 32 », « 9 h 05 ». */
export function heureLisible(d: Date): string {
  return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, "0")}`
}
