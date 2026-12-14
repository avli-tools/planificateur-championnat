// Modèle de la saison saisie dans la page, et sa validation. La vraie page
// passera ces données au planificateur Python (Pyodide) ; ici, tout est simulé.

export type Equipe = { id: string; nom: string; bonus: boolean }
export type DateSaison = {
  id: string
  texte: string // JJ/MM/AAAA, tel que saisi
  lieu: string
  matchs: number
  reserve: boolean
}
export type Charge = { maximum: number; jours: number }
export type EtatCase = "indisponible" | "joue"
export type MatchFixe = { id: string; date: string; equipe1: string; equipe2: string; aide: string }
export type Duree = "rapide" | "normal" | "approfondi"

export type Saison = {
  nom: string
  matchsParEquipe: number
  avecAide: boolean
  aidesAuPlusJuste: boolean
  aidesParEquipe: number
  chargeMatchs: Charge
  chargeEngagements: Charge
  plafondEcart: number
  equipes: Equipe[]
  lieux: string[]
  dates: DateSaison[]
  equipesDuLieu: Record<string, string[]>
  deplacementsLongs: Record<string, string[]>
  cases: Record<string, EtatCase> // clé : `${equipe}|${date}`
  interdites: [string, string][]
  imposees: [string, string][]
  fixes: MatchFixe[]
  objectifs: string[]
  duree: Duree
  // Les affiches de la saison précédente, extraites du CSV : le fichier lui-même
  // n'est pas gardé, mais ses paires voyagent avec le lien.
  saisonPrecedente: { fichier: string; paires: [string, string][] } | null
}

export const LIEUX_CONNUS = [
  "Cazard",
  "Aula du Belvédère",
  "Aula de l'Élysée",
  "Collège de Béthusy",
  "Salle des Remparts, La Tour-de-Peilz",
  "La Tanière, le Bled, Lausanne",
  "Vallée de la Jeunesse",
  "Maison de Quartier Sous-Gare",
  "Maison de Quartier de Chailly",
  "Terreaux, Lausanne",
  "Pavillon Naftule, Lausanne",
]

export const DUREES: Record<Duree, { libelle: string; secondes: number; aide: string }> = {
  rapide: { libelle: "Rapide", secondes: 5 * 60, aide: "jusqu'à 5 minutes par objectif, pour un premier essai" },
  normal: { libelle: "Normal", secondes: 30 * 60, aide: "jusqu'à 30 minutes par objectif" },
  approfondi: { libelle: "Approfondi", secondes: 2 * 3600, aide: "jusqu'à 2 heures par objectif : le meilleur calendrier" },
}

/** Au plus 12 heures en tout (décidé le 14 décembre 2026) : au-delà de 6 objectifs,
 *  chacun reçoit moins que les 2 heures de « Approfondi ». */
export const TOTAL_MAX = 12 * 3600
export function tempsParObjectif(duree: Duree, objectifs: number): number {
  return Math.min(DUREES[duree].secondes, Math.floor(TOTAL_MAX / Math.max(1, objectifs)))
}

export type Objectif = { nom: string; libelle: string; explication: string; maximiser: boolean }

export const OBJECTIFS: Record<string, Objectif> = {
  matchs_bonus: {
    nom: "matchs_bonus",
    libelle: "Remplir les dates de réserve",
    explication: "Le plus de matchs bonus possible.",
    maximiser: true,
  },
  ecart_matchs: {
    nom: "ecart_matchs",
    libelle: "Espacer les matchs : le pire cas",
    explication: "Les deux matchs les plus rapprochés d'une même équipe, toutes équipes confondues, sont le plus éloignés possible.",
    maximiser: true,
  },
  ecart_matchs_equipes: {
    nom: "ecart_matchs_equipes",
    libelle: "Espacer les matchs : chaque équipe",
    explication: "En moyenne sur les équipes, leurs deux matchs les plus rapprochés sont le plus éloignés possible.",
    maximiser: true,
  },
  deplacements: {
    nom: "deplacements",
    libelle: "Éviter les longs déplacements",
    explication: "Le moins de soirs (jouer ou aider) dans un lieu loin pour l'équipe.",
    maximiser: false,
  },
  jours: {
    nom: "jours",
    libelle: "Varier les jours de la semaine",
    explication: "Le moins de soirs (jouer ou aider) d'une équipe sur un même jour de la semaine.",
    maximiser: false,
  },
  nouvelles_affiches: {
    nom: "nouvelles_affiches",
    libelle: "Éviter les affiches de la saison passée",
    explication: "Le moins de matchs déjà joués la saison précédente.",
    maximiser: false,
  },
  regularite: {
    nom: "regularite",
    libelle: "Répartir régulièrement",
    explication: "Les matchs de chaque équipe au plus près d'une répartition égale.",
    maximiser: false,
  },
  ecart_engagements: {
    nom: "ecart_engagements",
    libelle: "Espacer les soirs où l'on joue ou aide : le pire cas",
    explication: "Les deux soirs les plus rapprochés où une même équipe joue ou aide sont le plus éloignés possible.",
    maximiser: true,
  },
  ecart_engagements_equipes: {
    nom: "ecart_engagements_equipes",
    libelle: "Espacer les soirs où l'on joue ou aide : chaque équipe",
    explication: "En moyenne sur les équipes, leurs deux soirs les plus rapprochés sont le plus éloignés possible.",
    maximiser: true,
  },
}

export const ORDRE_PAR_DEFAUT = Object.keys(OBJECTIFS)

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]

/** Date JJ/MM/AAAA, avec ou sans zéros (« 4/12/2025 »). Null si invalide. */
export function lireDate(texte: string): Date | null {
  const m = texte.trim().match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/)
  if (!m) return null
  const [j, mo, a] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const d = new Date(a, mo - 1, j)
  return d.getDate() === j && d.getMonth() === mo - 1 ? d : null
}

export function formaterDate(d: Date): string {
  const z = (n: number) => String(n).padStart(2, "0")
  return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()}`
}

export function jourSemaine(texte: string): string {
  const d = lireDate(texte)
  return d ? JOURS[d.getDay()] : "–"
}

/** Pourquoi un objectif n'a pas de données pour cette saison (null : il en a). */
export function sansDonnees(s: Saison, nom: string): string | null {
  const m = s.matchsParEquipe
  const reserve = s.dates.some((d) => d.reserve)
  const bonus = s.equipes.filter((e) => e.bonus).length
  switch (nom) {
    case "matchs_bonus":
      if (!reserve) return "aucune date de réserve"
      if (bonus === 0) return "aucune équipe ne peut jouer de match bonus"
      return null
    case "ecart_matchs":
    case "ecart_matchs_equipes":
      return m < 2 ? "un seul match par équipe" : null
    case "ecart_engagements":
    case "ecart_engagements_equipes":
      if (!s.avecAide) return "la ligue n'a pas d'équipe aide"
      return m < 2 ? "un seul match par équipe" : null
    case "deplacements":
      return Object.values(s.deplacementsLongs).some((l) => l.length)
        ? null
        : "aucun déplacement long indiqué (onglet Dates et lieux)"
    case "nouvelles_affiches":
      return s.saisonPrecedente?.paires.length ? null : "aucune saison précédente chargée (onglet Saison)"
    default:
      return null
  }
}

export type Onglet = "saison" | "equipes" | "dates" | "contraintes" | "objectifs" | "calcul"
export type Erreur = { onglet: Onglet; texte: string; champ?: string }

/** Les erreurs bloquantes, comme le ferait la lecture du YAML. */
export function valider(s: Saison): Erreur[] {
  const erreurs: Erreur[] = []
  const n = s.equipes.length
  const m = s.matchsParEquipe

  if (!s.nom.trim()) erreurs.push({ onglet: "saison", texte: "Donnez un nom à la saison.", champ: "nom" })
  if (!(m >= 1)) erreurs.push({ onglet: "saison", texte: "Chaque équipe doit jouer au moins un match.", champ: "matchs" })

  const noms = new Set<string>()
  for (const e of s.equipes) {
    if (!e.nom.trim()) erreurs.push({ onglet: "equipes", texte: "Une équipe n'a pas de nom.", champ: e.id })
    else if (noms.has(e.nom.trim())) erreurs.push({ onglet: "equipes", texte: `« ${e.nom} » apparaît deux fois.`, champ: e.id })
    noms.add(e.nom.trim())
  }
  if (n < 2) erreurs.push({ onglet: "equipes", texte: "Il faut au moins deux équipes." })

  const vues = new Set<string>()
  for (const d of s.dates) {
    const date = lireDate(d.texte)
    if (!date) erreurs.push({ onglet: "dates", texte: `Date « ${d.texte} » : format attendu JJ/MM/AAAA.`, champ: d.id })
    else if (vues.has(formaterDate(date))) erreurs.push({ onglet: "dates", texte: `Le ${formaterDate(date)} apparaît deux fois.`, champ: d.id })
    else vues.add(formaterDate(date))
    if (!(d.matchs >= 1))
      erreurs.push({ onglet: "dates", texte: `Le ${d.texte} : indiquez au moins 1 match.`, champ: `matchs-${d.id}` })
    else if (n && n < 2 * d.matchs + (s.avecAide ? 1 : 0))
      erreurs.push({ onglet: "dates", texte: `Le ${d.texte} : ${d.matchs} match(s) demandent plus d'équipes qu'il n'y en a.`, champ: `matchs-${d.id}` })
  }
  if (s.dates.length === 0) erreurs.push({ onglet: "dates", texte: "Ajoutez au moins une date." })

  if (n >= 2 && m >= 1 && s.dates.length) {
    const places = n * m
    const bonus = s.equipes.filter((e) => e.bonus).length
    const total = 2 * s.dates.reduce((t, d) => t + d.matchs, 0)
    const obligatoires = 2 * s.dates.filter((d) => !d.reserve).reduce((t, d) => t + d.matchs, 0)
    if (total < places)
      erreurs.push({ onglet: "dates", texte: `${n} équipes × ${m} matchs = ${places} places, mais les dates n'en offrent que ${total}. Ajoutez des dates.` })
    else if (places % 2 && !bonus)
      erreurs.push({ onglet: "equipes", texte: `${places} places, un nombre impair : cochez « Peut jouer un match bonus » pour au moins une équipe.` })
    else if (obligatoires > places + bonus)
      erreurs.push({ onglet: "dates", texte: `Les dates obligatoires demandent ${obligatoires} places pour ${places} : cochez « Date de réserve » pour les dates qui peuvent rester vides.` })
    const nbObligatoires = s.dates.filter((d) => !d.reserve).length
    if (s.avecAide && !s.aidesAuPlusJuste && !s.dates.some((d) => d.reserve) && s.aidesParEquipe * n !== nbObligatoires)
      erreurs.push({ onglet: "saison", texte: `${n} équipes × ${s.aidesParEquipe} aides = ${s.aidesParEquipe * n}, mais il y a ${nbObligatoires} dates à aider. Choisissez « au plus juste ».`, champ: "aides" })
  }
  const cle = ([x, y]: [string, string]) => [x, y].sort().join("|")
  const interdites = new Set(s.interdites.map(cle))
  if (s.imposees.some((p) => interdites.has(cle(p))))
    erreurs.push({ onglet: "contraintes", texte: "Une même rencontre est à la fois interdite et imposée : retirez-la d'une des deux listes." })
  const equipes = new Set(s.equipes.map((e) => e.id))
  const idsDates = new Set(s.dates.map((d) => d.id))
  for (const f of s.fixes)
    if (!idsDates.has(f.date) || ![f.equipe1, f.equipe2].every((e) => equipes.has(e)) || (f.aide && !equipes.has(f.aide)))
      erreurs.push({ onglet: "contraintes", texte: "Un match fixé porte sur une équipe ou une date retirée : retirez-le." })
  return erreurs
}

/** Retire une équipe et tout ce qui la mentionne. */
export function retirerEquipe(s: Saison, id: string): Saison {
  const garde = (l: string[]) => l.filter((e) => e !== id)
  const parLieu = (r: Record<string, string[]>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, garde(v)]))
  return {
    ...s,
    equipes: s.equipes.filter((e) => e.id !== id),
    cases: Object.fromEntries(Object.entries(s.cases).filter(([k]) => !k.startsWith(`${id}|`))),
    interdites: s.interdites.filter((p) => !p.includes(id)),
    imposees: s.imposees.filter((p) => !p.includes(id)),
    fixes: s.fixes.filter((f) => ![f.equipe1, f.equipe2, f.aide].includes(id)),
    equipesDuLieu: parLieu(s.equipesDuLieu),
    deplacementsLongs: parLieu(s.deplacementsLongs),
  }
}

/** Retire une date et tout ce qui la mentionne. */
export function retirerDate(s: Saison, id: string): Saison {
  return {
    ...s,
    dates: s.dates.filter((d) => d.id !== id),
    cases: Object.fromEntries(Object.entries(s.cases).filter(([k]) => !k.endsWith(`|${id}`))),
    fixes: s.fixes.filter((f) => f.date !== id),
  }
}

/** Le calendrier à cocher : retire le jour s'il est déjà une date de la saison
 *  (avec ce qui le mentionne), sinon l'ajoute à sa place chronologique, au lieu
 *  de la date qui le précède. Les lignes mal écrites ne bougent pas. */
export function basculerDate(s: Saison, jour: Date, id: string): Saison {
  const meme = (d: DateSaison) => lireDate(d.texte)?.getTime() === jour.getTime()
  const presente = s.dates.find(meme)
  if (presente) return retirerDate(s, presente.id)
  const apres = s.dates.findIndex((d) => {
    const t = lireDate(d.texte)
    return t !== null && t > jour
  })
  const i = apres < 0 ? s.dates.length : apres
  const avant = s.dates.slice(0, i).findLast((d) => lireDate(d.texte) !== null)
  const nouvelle: DateSaison = { id, texte: formaterDate(jour), lieu: avant?.lieu ?? s.dates[i]?.lieu ?? "Cazard", matchs: 1, reserve: false }
  return { ...s, dates: [...s.dates.slice(0, i), nouvelle, ...s.dates.slice(i)] }
}

/** La date une semaine après la dernière, pour une nouvelle ligne. */
export function dateSuivante(s: Saison): string {
  const dates = s.dates.map((d) => lireDate(d.texte)).filter((d): d is Date => d !== null)
  if (!dates.length) return ""
  const derniere = new Date(Math.max(...dates.map(Number)))
  derniere.setDate(derniere.getDate() + 7)
  return formaterDate(derniere)
}

export function saisonVide(): Saison {
  return {
    nom: "Nouvelle saison",
    matchsParEquipe: 2,
    avecAide: true,
    aidesAuPlusJuste: true,
    aidesParEquipe: 1,
    chargeMatchs: { maximum: 2, jours: 31 },
    chargeEngagements: { maximum: 3, jours: 7 },
    plafondEcart: 21,
    equipes: [],
    lieux: ["Cazard"],
    dates: [],
    equipesDuLieu: {},
    deplacementsLongs: {},
    cases: {},
    interdites: [],
    imposees: [],
    fixes: [],
    objectifs: [...ORDRE_PAR_DEFAUT],
    duree: "approfondi",
    saisonPrecedente: null,
  }
}

/** Les paires « Équipe 1 ; Équipe 2 » d'un CSV exporté par l'outil. */
export function lireAffiches(texte: string): [string, string][] {
  const lignes = texte.replace(/^\ufeff/, "").split(/\r?\n/).filter((l) => l.trim() && !/^sep=/i.test(l))
  // L'en-tête peut suivre la ligne « CALENDRIER PROVISOIRE » d'un calendrier exporté par l'outil.
  const debut = lignes.findIndex((l) => l.includes("Équipe 1") && l.includes("Équipe 2"))
  if (debut < 0) return []
  lignes.splice(0, debut)
  const entete = (lignes.shift() ?? "").split(";").map((c) => c.trim())
  const [a, b] = [entete.indexOf("Équipe 1"), entete.indexOf("Équipe 2")]
  if (a < 0 || b < 0) return []
  return lignes.map((l) => l.split(";")).map((c) => [c[a]?.trim() ?? "", c[b]?.trim() ?? ""] as [string, string]).filter(([x, y]) => x && y)
}
