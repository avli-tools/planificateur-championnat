// Contraintes tirées au hasard, reproductibles par une graine : pour les exemples de
// l'accueil (21 décembre 2026). Voir docs/conception/web/activite-tirer-contraintes.puml.
import { lieuxUtilises, type Saison } from "./saison"

export type Quantites = {
  /** Dates indisponibles par équipe : entre min et max, bornes comprises, min ≤ max. */
  indisponibles: [number, number]
  /** Présences imposées (J) : des équipes distinctes, à des dates obligatoires distinctes. */
  presences: number
  interdites: number
  imposees: number
  deplacements: number
  /** Les lieux vers lesquels un déplacement long peut être tiré. */
  lieuxLointains: string[]
}

/** Générateur mulberry32 : rapide, assez bon pour des exemples, reproductible. */
function generateur(graine: number) {
  let x = graine >>> 0
  const alea = () => {
    x = (x + 0x6d2b79f5) >>> 0
    let t = x
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const tire = (n: number) => Math.floor(alea() * n)
  const melange = <T,>(l: readonly T[]): T[] => {
    const c = [...l]
    for (let i = c.length - 1; i > 0; i--) {
      const j = tire(i + 1)
      ;[c[i], c[j]] = [c[j], c[i]]
    }
    return c
  }
  return { tire, melange }
}

/**
 * Une copie de la saison, avec des contraintes tirées au hasard en plus des siennes :
 * une case déjà remplie, une paire déjà nommée ou un déplacement déjà noté sont gardés.
 * Une quantité trop grande pour la saison donne moins de contraintes, sans erreur.
 */
export function tirerContraintes(saison: Saison, graine: number, q: Quantites): Saison {
  const [min, max] = q.indisponibles
  if (min > max) throw new RangeError(`Indisponibilités : bornes [${min}, ${max}] inversées.`)
  for (const [nom, n] of Object.entries({ min, max, presences: q.presences, interdites: q.interdites, imposees: q.imposees, deplacements: q.deplacements }))
    if (!Number.isInteger(n) || n < 0) throw new RangeError(`Quantité « ${nom} » invalide : ${n}.`)
  const s = structuredClone(saison)
  const { tire, melange } = generateur(graine)
  const cle = (e: string, d: string) => `${e}|${d}`
  const disponible = (e: string, d: string) => s.cases[cle(e, d)] !== "indisponible"
  const lieuDe = new Map(s.dates.map((d) => [d.id, d.lieu]))
  const fixee = new Set(s.fixes.flatMap((f) => [f.equipe1, f.equipe2, f.equipe3 ?? ""].map((e) => cle(e, f.date))))
  const regle = (lieu: string) => s.regleDuLieu[lieu] ?? "au_moins_un"

  // Jamais sur une case déjà remplie, ni à la date d'un match fixé de l'équipe, ni dans un
  // lieu où la règle « chaque_match » demande l'équipe du lieu à chaque date (ADR 006).
  const tirees = new Set<string>()
  for (const e of s.equipes) {
    const exclues = (d: string) =>
      !!s.cases[cle(e.id, d)] || fixee.has(cle(e.id, d))
      || (regle(lieuDe.get(d)!) === "chaque_match" && !!s.equipesDuLieu[lieuDe.get(d)!]?.includes(e.id))
    const candidates = s.dates.filter((d) => !exclues(d.id))
    for (const d of melange(candidates).slice(0, min + tire(max - min + 1))) {
      s.cases[cle(e.id, d.id)] = "indisponible"
      tirees.add(cle(e.id, d.id))
    }
  }

  // Une équipe du lieu indisponible à toutes les dates de son lieu ne pourrait pas y jouer :
  // une des indisponibilités tirées est retirée, jamais une indisponibilité saisie.
  for (const [lieu, ids] of Object.entries(s.equipesDuLieu)) {
    const ses = s.dates.filter((d) => d.lieu === lieu)
    for (const e of ids) {
      if (!ses.length || ses.some((d) => disponible(e, d.id))) continue
      const retirables = ses.map((d) => cle(e, d.id)).filter((k) => tirees.has(k))
      if (retirables.length) delete s.cases[retirables[tire(retirables.length)]]
    }
  }

  // Les déplacements longs avant les J : un J ne tombe pas dans un lieu jugé trop loin.
  const lieux = q.lieuxLointains.filter((l) => lieuxUtilises(s).includes(l))
  const loin = (e: string, lieu: string) => !!s.deplacementsLongs[lieu]?.includes(e)
  const joue = (e: string, lieu: string) =>
    s.dates.some((d) => d.lieu === lieu && s.cases[cle(e, d.id)] === "joue")
  let restants = q.deplacements
  for (const e of melange(s.equipes)) {
    if (restants <= 0 || !lieux.length) break
    const possibles = lieux.filter((l) => !s.equipesDuLieu[l]?.includes(e.id) && !loin(e.id, l) && !joue(e.id, l))
    if (!possibles.length) continue
    const lieu = possibles[tire(possibles.length)]
    s.deplacementsLongs[lieu] = [...(s.deplacementsLongs[lieu] ?? []), e.id]
    restants--
  }

  const prises = new Set(Object.entries(s.cases).filter(([, v]) => v === "joue").map(([k]) => k.split("|")[1]))
  // Une équipe sans date possible laisse sa place à la suivante.
  let presences = q.presences
  for (const e of melange(s.equipes)) {
    if (presences <= 0) break
    const d = melange(s.dates).find((d) =>
      !d.reserve && !prises.has(d.id) && !s.cases[cle(e.id, d.id)] && !loin(e.id, d.lieu))
    if (!d) continue
    presences--
    s.cases[cle(e.id, d.id)] = "joue"
    prises.add(d.id)
  }

  const deja = new Set([...s.interdites, ...s.imposees].map((p) => [...p].sort().join("|")))
  const paires = melange(s.equipes.flatMap((a, i) => s.equipes.slice(i + 1).map((b) => [a.id, b.id] as [string, string])))
    .filter((p) => !deja.has([...p].sort().join("|")))
  s.interdites = [...s.interdites, ...paires.slice(0, q.interdites)]
  s.imposees = [...s.imposees, ...paires.slice(q.interdites, q.interdites + q.imposees)]
  return s
}
