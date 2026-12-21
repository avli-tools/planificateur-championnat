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
/** au_moins_un : chaque équipe du lieu y joue au moins un match ; chaque_match : chaque
 *  match du lieu oppose une équipe du lieu (ADR 006). */
export type RegleLieu = "au_moins_un" | "chaque_match"
export type EtatCase = "indisponible" | "joue"
// equipe3 : seulement dans une saison à trois (ADR 005) ; absente à deux.
export type MatchFixe = { id: string; date: string; equipe1: string; equipe2: string; equipe3?: string; aide: string }
export type Duree = "rapide" | "normal" | "approfondi"

export type Saison = {
  nom: string
  // Absent : deux équipes par match. Une saison à deux ne l'écrit jamais, pour que ses
  // liens et ses calendriers gardés restent identiques (ADR 005).
  equipesParMatch?: 3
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
  // ADR 006 : ce que veut dire la maison dans ce lieu ; absent, « au_moins_un ».
  regleDuLieu: Record<string, RegleLieu>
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
  varier_adversaires: {
    nom: "varier_adversaires",
    libelle: "Varier les adversaires",
    explication: "Le moins possible de paires qui se retrouvent dans plusieurs matchs.",
    maximiser: false,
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
    libelle: "Éviter les rencontres de la saison passée",
    explication: "Le moins possible de rencontres déjà jouées la saison précédente.",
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

/** Équipes par match : 2, ou 3 pour une saison comme celle des Poussins (ADR 005). */
export function equipesParMatch(s: Saison): 2 | 3 {
  return s.equipesParMatch === 3 ? 3 : 2
}

/** La saison a-t-elle une équipe aide ? Jamais à trois : l'interrupteur reste tel
 *  quel pour le retour à deux. Tout ce qui dépend de l'aide passe par ici. */
export function aideEffective(s: Saison): boolean {
  return s.avecAide && equipesParMatch(s) === 2
}

/** Les objectifs connus, dans l'ordre de la saison. À trois, « varier les
 *  adversaires », s'il manque (lien d'avant l'ADR 005), prend sa place par défaut :
 *  après le dernier objectif qui le précède dans ORDRE_PAR_DEFAUT. */
function completerObjectifs(objectifs: string[], aTrois: boolean): string[] {
  const resultat = objectifs.filter((n) => n in OBJECTIFS)
  const nom = "varier_adversaires"
  if (!aTrois || resultat.includes(nom)) return resultat
  const avant = ORDRE_PAR_DEFAUT.slice(0, ORDRE_PAR_DEFAUT.indexOf(nom)).findLast((n) => resultat.includes(n))
  resultat.splice(avant ? resultat.indexOf(avant) + 1 : 0, 0, nom)
  return resultat
}

/** Une saison lue dans un lien ou un fichier, de n'importe quelle version. Une saison à
 *  deux en sort identique à son JSON d'origine si elle était déjà complète. */
export function normaliserSaison(lu: Saison): Saison {
  const aTrois = lu.equipesParMatch === 3
  const s: Saison = { ...lu, objectifs: completerObjectifs(lu.objectifs ?? [], aTrois) }
  if (!aTrois) delete s.equipesParMatch
  if (lu.objectifs && s.objectifs.length === lu.objectifs.length && s.objectifs.every((n, i) => n === lu.objectifs[i]))
    s.objectifs = lu.objectifs
  if (s.fixes?.some((f) => "equipe3" in f && !f.equipe3))
    s.fixes = s.fixes.map(({ equipe3, ...f }) => (equipe3 ? { ...f, equipe3 } : f))
  return s
}

/** Passer à deux ou à trois équipes par match : rien n'est perdu (ADR 005). */
export function choisirEquipesParMatch(s: Saison, n: 2 | 3): Saison {
  if (n === 3) return { ...s, equipesParMatch: 3, objectifs: completerObjectifs(s.objectifs, true) }
  const { equipesParMatch: _, ...reste } = s
  return reste
}

/** Les équipes d'un match fixé, sans la troisième vide ou absente. */
export function equipesDuFixe(f: MatchFixe): string[] {
  return [f.equipe1, f.equipe2, f.equipe3 ?? ""].filter((e) => e)
}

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
      if (equipesParMatch(s) === 3) return "pas d'équipe aide avec trois équipes par match"
      if (!s.avecAide) return "la ligue n'a pas d'équipe aide"
      return m < 2 ? "un seul match par équipe" : null
    case "varier_adversaires":
      if (equipesParMatch(s) === 2) return "les matchs se jouent à deux, une paire ne se retrouve qu'une fois"
      return m < 2 && bonus < 2 ? "un seul match par équipe, aucune paire ne peut se retrouver" : null
    case "deplacements": {
      // Comme web.season_from_page : un lieu sans date n'est pas envoyé au moteur.
      const utilises = new Set(lieuxUtilises(s))
      return Object.entries(s.deplacementsLongs).some(([lieu, l]) => utilises.has(lieu) && l.length)
        ? null
        : "aucun déplacement long indiqué (onglet Dates et lieux)"
    }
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
  const q = equipesParMatch(s)
  const aide = aideEffective(s)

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
    else if (n && n < q * d.matchs + (aide ? 1 : 0))
      erreurs.push({ onglet: "dates", texte: `Le ${d.texte} : ${d.matchs} match(s) demandent plus d'équipes qu'il n'y en a.`, champ: `matchs-${d.id}` })
  }
  if (s.dates.length === 0) erreurs.push({ onglet: "dates", texte: "Ajoutez au moins une date." })

  if (n >= 2 && m >= 1 && s.dates.length) {
    const places = n * m
    const bonus = s.equipes.filter((e) => e.bonus).length
    const total = q * s.dates.reduce((t, d) => t + d.matchs, 0)
    const obligatoires = q * s.dates.filter((d) => !d.reserve).reduce((t, d) => t + d.matchs, 0)
    const manque = (q - (places % q)) % q
    if (total < places)
      erreurs.push({ onglet: "dates", texte: `${n} équipes × ${m} matchs = ${places} places, mais les dates n'en offrent que ${total}. Ajoutez des dates.` })
    else if (q === 2 && places % 2 && !bonus)
      erreurs.push({ onglet: "equipes", texte: `${places} places, un nombre impair : cochez « Peut jouer un match bonus » pour au moins une équipe.` })
    else if (q === 3 && manque > bonus)
      erreurs.push({
        onglet: "equipes",
        texte: `${n} équipes × ${m} matchs = ${places} places, pas un multiple de 3 : il faut au moins ${manque} équipe${manque > 1 ? "s" : ""} bonus, il y en a ${bonus}.`,
      })
    else if (obligatoires > places + bonus)
      erreurs.push({ onglet: "dates", texte: `Les dates obligatoires demandent ${obligatoires} places pour ${places} : cochez « Date de réserve » pour les dates qui peuvent rester vides.` })
    const nbObligatoires = s.dates.filter((d) => !d.reserve).length
    if (aide && !s.aidesAuPlusJuste && !s.dates.some((d) => d.reserve) && s.aidesParEquipe * n !== nbObligatoires)
      erreurs.push({ onglet: "saison", texte: `${n} équipes × ${s.aidesParEquipe} aides = ${s.aidesParEquipe * n}, mais il y a ${nbObligatoires} dates à aider. Choisissez « au plus juste ».`, champ: "aides" })
  }
  const cle = ([x, y]: [string, string]) => [x, y].sort().join("|")
  const interdites = new Set(s.interdites.map(cle))
  if (s.imposees.some((p) => interdites.has(cle(p))))
    erreurs.push({ onglet: "contraintes", texte: "Une même rencontre est à la fois interdite et imposée : retirez-la d'une des deux listes." })
  const equipes = new Set(s.equipes.map((e) => e.id))
  const idsDates = new Set(s.dates.map((d) => d.id))
  // Sans champ : une bascule deux ↔ trois les crée, elles se montrent tout de suite.
  for (const f of s.fixes) {
    const du = `Match fixé du ${s.dates.find((d) => d.id === f.date)?.texte ?? "?"}`
    if (!idsDates.has(f.date) || !equipesDuFixe(f).every((e) => equipes.has(e)) || (aide && f.aide && !equipes.has(f.aide)))
      erreurs.push({ onglet: "contraintes", texte: "Un match fixé porte sur une équipe ou une date retirée : retirez-le." })
    else if (new Set(equipesDuFixe(f)).size < equipesDuFixe(f).length)
      erreurs.push({ onglet: "contraintes", texte: `${du} : une équipe y figure deux fois.` })
    else if (q === 3 && !f.equipe3)
      erreurs.push({ onglet: "contraintes", texte: `${du} : choisissez la troisième équipe.` })
    else if (q === 2 && f.equipe3)
      erreurs.push({ onglet: "contraintes", texte: `${du} : retirez la troisième équipe (matchs à deux équipes).` })
    else if (aide && f.aide && equipesDuFixe(f).includes(f.aide))
      erreurs.push({ onglet: "contraintes", texte: `${du} : l'équipe aide joue ce match.` })
  }
  return erreurs
}

/** Retire une équipe et tout ce qui la mentionne. */
export function retirerEquipe(s: Saison, id: string): Saison {
  const garde = (l: string[]) => l.filter((e) => e !== id)
  const parLieu = (r: Record<string, string[]>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, garde(v)]))
  const q = equipesParMatch(s)
  return {
    ...s,
    equipes: s.equipes.filter((e) => e.id !== id),
    cases: Object.fromEntries(Object.entries(s.cases).filter(([k]) => !k.startsWith(`${id}|`))),
    interdites: s.interdites.filter((p) => !p.includes(id)),
    imposees: s.imposees.filter((p) => !p.includes(id)),
    // Une aide retirée laisse le match (elle peut être cachée, à trois) ; une équipe qui joue l'emporte.
    fixes: s.fixes.filter((f) => !equipesDuFixe(f).includes(id) || (q === 2 && f.equipe3 === id)).map((f) => {
      const g = f.aide === id ? { ...f, aide: "" } : { ...f }
      if (g.equipe3 === id) delete g.equipe3 // la troisième restée d'une saison passée à deux
      return g
    }),
    equipesDuLieu: parLieu(s.equipesDuLieu),
    deplacementsLongs: parLieu(s.deplacementsLongs),
  }
}

/** Les lieux d'au moins une date (de réserve comprise), une fois chacun, dans l'ordre des
 *  dates. Les seuls dont les indications partent au moteur (web.season_from_page). */
export function lieuxUtilises(s: Saison): string[] {
  return [...new Set(s.dates.map((d) => d.lieu))]
}

export function regleLieu(s: Saison, lieu: string): RegleLieu {
  return s.regleDuLieu[lieu] ?? "au_moins_un"
}

/** Une équipe dans un lieu : aucune indication, déplacement long (souhait) ou équipe du
 *  lieu (règle obligatoire). Jamais les deux à la fois (21 décembre 2026). */
export type EtatLieu = "" | "deplacement" | "domicile"

export function etatLieu(s: Saison, equipe: string, lieu: string): EtatLieu {
  if (s.equipesDuLieu[lieu]?.includes(equipe)) return "domicile"
  if (s.deplacementsLongs[lieu]?.includes(equipe)) return "deplacement"
  return ""
}

/** Place l'équipe dans la liste de l'état choisi pour ce lieu et la retire de l'autre.
 *  Une liste qui se vide disparaît. */
export function changerEtatLieu(s: Saison, equipe: string, lieu: string, etat: EtatLieu): Saison {
  const placer = (r: Record<string, string[]>, dedans: boolean) => {
    const actuelle = r[lieu] ?? []
    const liste = !dedans ? actuelle.filter((e) => e !== equipe) : actuelle.includes(equipe) ? actuelle : [...actuelle, equipe]
    const { [lieu]: _, ...reste } = r
    return liste.length ? { ...r, [lieu]: liste } : reste
  }
  return {
    ...s,
    equipesDuLieu: placer(s.equipesDuLieu, etat === "domicile"),
    deplacementsLongs: placer(s.deplacementsLongs, etat === "deplacement"),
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
    regleDuLieu: {},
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

/** Les rencontres d'un CSV exporté par l'outil : les paires de chaque match (trois
 *  pour un match à trois, ADR 005), chacune une fois. Même règle que
 *  config.previous_pairs, qui écarte ensuite les équipes inconnues. */
export function lireAffiches(texte: string): [string, string][] {
  const lignes = texte.replace(/^\ufeff/, "").split(/\r?\n/).filter((l) => l.trim() && !/^sep=/i.test(l))
  // L'en-tête peut suivre la ligne « CALENDRIER PROVISOIRE » d'un calendrier exporté par l'outil.
  const debut = lignes.findIndex((l) => l.includes("Équipe 1") && l.includes("Équipe 2"))
  if (debut < 0) return []
  lignes.splice(0, debut)
  const entete = (lignes.shift() ?? "").split(";").map((c) => c.trim())
  const colonnes = [entete.indexOf("Équipe 1"), entete.indexOf("Équipe 2"), entete.indexOf("Équipe 3")]
  if (colonnes[0] < 0 || colonnes[1] < 0) return []
  const paires = new Map<string, [string, string]>()
  for (const l of lignes) {
    const c = l.split(";")
    const noms = colonnes.filter((i) => i >= 0).map((i) => c[i]?.trim() ?? "").filter((x) => x)
    for (let i = 0; i < noms.length; i++)
      for (let j = i + 1; j < noms.length; j++) {
        if (noms[i] === noms[j]) continue
        const cle = [noms[i], noms[j]].sort().join("\u0000")
        if (!paires.has(cle)) paires.set(cle, [noms[i], noms[j]])
      }
  }
  return [...paires.values()]
}
