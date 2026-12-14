// État du calcul, en fonction pure des événements du moteur (ADR 003, point 15).
// Tout ce que l'écran Calcul affiche vient d'ici ; testé sans navigateur.
import type { Calendrier, EtapeFinie, ErreurPython, Evenement } from "./evenements"

// a_la_fin : étape quittée sans valeur (objectif constant, mesuré sur le calendrier final) ;
// non_traite : étape jamais commencée, le temps étant écoulé.
export type Statut = "a_venir" | "en_cours" | "a_la_fin" | "prouve" | "meilleur" | "interrompu" | "non_traite"
export type Pendant = "chargement" | "verification" | "calcul"
export type EtapeVue = { nom: string; statut: Statut; valeur?: number }

type Suivi = {
  requete: number
  saison: string // la page JSON calculée : le résultat reste celui de cette saison
  etapes: EtapeVue[]
  calendrier: Calendrier | null
}
export type EtatCalcul =
  | { type: "chargement" }
  | { type: "pret" }
  | (Suivi & {
      type: "en_cours"
      courante: number // numéro de l'étape en cours, 0 avant la première
      nomCourant: string
      secondesRestantes: number | null // au plus, au début de l'étape en cours
      debutEtape: number
      derniereNouvelle: number
      debut: number
    })
  | (Suivi & { type: "termine"; calendrier: Calendrier; optimal: boolean })
  | (Suivi & { type: "arrete"; calendrier: Calendrier; message?: string })
  | { type: "sans_resultat"; saison: string; cause: "arret" | "temps" }
  | { type: "impossible"; saison: string; problemes: string[] }
  | { type: "refusee"; erreurs: ErreurPython[] }
  | { type: "panne"; message: string; pendant: Pendant }
  | { type: "garde"; saison: string; calendrier: Calendrier; quand: string }

export type Action =
  | { type: "moteur_pret" }
  | { type: "lancer"; requete: number; saison: string; objectifs: string[]; maintenant: number }
  | { type: "evenement"; evenement: Evenement; maintenant: number }
  | { type: "arreter" }
  | { type: "panne"; message: string; pendant: Pendant }
  | { type: "recommencer" }
  | { type: "afficher_garde"; saison: string; calendrier: Calendrier; quand: string }

const finies = (etapes: EtapeVue[], fin: EtapeFinie[]): EtapeVue[] => {
  const par = new Map(fin.map((e) => [e.nom, e]))
  return etapes.map((e) => {
    const f = par.get(e.nom)
    return f ? { nom: e.nom, statut: f.prouve ? "prouve" : "meilleur", valeur: f.valeur } : e
  })
}

function suivre(s: Extract<EtatCalcul, { type: "en_cours" }>, ev: Evenement, maintenant: number): EtatCalcul {
  if (ev.type === "pret" || ev.requete !== s.requete) return s
  const vivant = { ...s, derniereNouvelle: maintenant }
  const suivi = { requete: s.requete, saison: s.saison, etapes: s.etapes, calendrier: s.calendrier }
  switch (ev.type) {
    case "signe_de_vie":
      return vivant
    case "etape":
      return {
        ...vivant,
        courante: ev.i,
        nomCourant: ev.nom,
        debutEtape: maintenant,
        secondesRestantes: ev.secondes_restantes,
        etapes: s.etapes.map((e) =>
          e.nom === ev.nom && e.statut === "a_venir"
            ? { ...e, statut: "en_cours" }
            : e.statut === "en_cours"
              ? { ...e, statut: "a_la_fin" }
              : e,
        ),
      }
    case "etape_finie":
      return { ...vivant, etapes: finies(s.etapes, [ev]) }
    case "calendrier":
      return { ...vivant, calendrier: ev }
    case "fin": {
      const etapes = finies(s.etapes, ev.etapes).map((e): EtapeVue =>
        e.statut === "en_cours"
          ? { ...e, statut: "interrompu" }
          : e.statut === "a_venir" || e.statut === "a_la_fin"
            ? { ...e, statut: "non_traite" }
            : e,
      )
      if (!s.calendrier) return { type: "sans_resultat", saison: s.saison, cause: "temps" }
      return { ...suivi, type: "termine", etapes, calendrier: s.calendrier, optimal: ev.statut === "optimal" }
    }
    case "impossible":
      return { type: "impossible", saison: s.saison, problemes: ev.problemes_certains }
    case "erreurs":
      return { type: "refusee", erreurs: ev.erreurs }
    case "panne":
      return s.calendrier
        ? { ...suivi, type: "arrete", calendrier: s.calendrier, etapes: coupees(s.etapes), message: ev.message }
        : { type: "panne", message: ev.message, pendant: "calcul" }
  }
}

const coupees = (etapes: EtapeVue[]): EtapeVue[] =>
  etapes.map((e) => (e.statut === "en_cours" ? { ...e, statut: "interrompu" } : e))

export function etatCalcul(s: EtatCalcul, a: Action): EtatCalcul {
  switch (a.type) {
    case "moteur_pret":
      return s.type === "chargement" ? { type: "pret" } : s
    case "panne":
      // Un calendrier ou un diagnostic affiché reste affiché : la panne viendrait d'un
      // worker préparé pour la suite, sans rapport avec ce résultat.
      if (s.type === "termine" || s.type === "arrete" || s.type === "garde" || s.type === "impossible") return s
      return s.type === "en_cours"
        ? suivre(s, { type: "panne", requete: s.requete, phase: "calcul", message: a.message }, Date.now())
        : { type: "panne", message: a.message, pendant: a.pendant }
    case "lancer":
      if (s.type === "chargement" || s.type === "en_cours" || s.type === "panne") return s
      return {
        type: "en_cours",
        requete: a.requete,
        saison: a.saison,
        etapes: a.objectifs.map((nom) => ({ nom, statut: "a_venir" })),
        calendrier: null,
        courante: 0,
        nomCourant: "",
        debutEtape: a.maintenant,
        secondesRestantes: null,
        derniereNouvelle: a.maintenant,
        debut: a.maintenant,
      }
    case "evenement":
      if (a.evenement.type === "pret") return etatCalcul(s, { type: "moteur_pret" })
      return s.type === "en_cours" ? suivre(s, a.evenement, a.maintenant) : s
    case "arreter":
      if (s.type !== "en_cours") return s
      return s.calendrier
        ? { requete: s.requete, saison: s.saison, type: "arrete", calendrier: s.calendrier, etapes: coupees(s.etapes) }
        : { type: "sans_resultat", saison: s.saison, cause: "arret" }
    case "afficher_garde":
      return s.type === "en_cours" || s.type === "chargement"
        ? s
        : { type: "garde", saison: a.saison, calendrier: a.calendrier, quand: a.quand }
    case "recommencer":
      if (s.type === "panne") return { type: "chargement" }
      return s.type === "en_cours" || s.type === "chargement" ? s : { type: "pret" }
  }
}
