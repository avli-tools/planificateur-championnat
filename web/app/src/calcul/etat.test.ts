import { describe, expect, it } from "vitest"
import { etatCalcul, type EtatCalcul } from "./etat"
import type { Calendrier, Evenement } from "./evenements"

const OBJ = ["ecart_matchs", "jours"]
const cal: Calendrier = {
  type: "calendrier", phase: "calcul", requete: 1, etape: 1,
  valeurs: { ecart_matchs: 12 }, lignes: [], csv: "Date;\n", markdown: "# x",
}
const ev = (e: Omit<Evenement, "requete" | "phase"> & Partial<Evenement>): Evenement =>
  ({ requete: 1, phase: "calcul", ...e }) as Evenement

function lance(): EtatCalcul {
  const pret = etatCalcul({ type: "chargement" }, { type: "moteur_pret" })
  return etatCalcul(pret, { type: "lancer", requete: 1, saison: "{}", objectifs: OBJ, maintenant: 0 })
}
const recoit = (s: EtatCalcul, ...evs: Evenement[]) =>
  evs.reduce((e, x) => etatCalcul(e, { type: "evenement", evenement: x, maintenant: 10 }), s)

describe("etatCalcul", () => {
  it("passe de chargement à prêt, puis en cours", () => {
    const s = lance()
    expect(s.type).toBe("en_cours")
    if (s.type !== "en_cours") return
    expect(s.etapes.map((e) => e.statut)).toEqual(["a_venir", "a_venir"])
  })

  it("suit les étapes, leurs valeurs et le dernier calendrier", () => {
    const s = recoit(
      lance(),
      ev({ type: "etape", i: 1, n: 2, nom: "ecart_matchs", secondes_restantes: 600 }),
      cal,
      ev({ type: "etape_finie", nom: "ecart_matchs", valeur: 12, prouve: true }),
      ev({ type: "etape", i: 2, n: 2, nom: "jours", secondes_restantes: 300 }),
    )
    expect(s.type).toBe("en_cours")
    if (s.type !== "en_cours") return
    expect(s.etapes).toEqual([
      { nom: "ecart_matchs", statut: "prouve", valeur: 12 },
      { nom: "jours", statut: "en_cours" },
    ])
    expect(s.calendrier).toBe(cal)
    expect(s.secondesRestantes).toBe(300)
    expect(s.derniereNouvelle).toBe(10)
  })

  it("ignore les événements d'une autre demande", () => {
    const s = recoit(lance(), { ...cal, requete: 7 })
    expect(s.type === "en_cours" && s.calendrier).toBeNull()
  })

  it("termine avec le statut et les étapes de fin", () => {
    const s = recoit(lance(), cal, ev({
      type: "fin", statut: "faisable",
      etapes: [{ nom: "ecart_matchs", valeur: 12, prouve: true }, { nom: "jours", valeur: 3, prouve: false }],
    }))
    expect(s.type).toBe("termine")
    if (s.type !== "termine") return
    expect(s.etapes.map((e) => e.statut)).toEqual(["prouve", "meilleur"])
    expect(s.calendrier).toBe(cal)
  })

  it("une fin sans calendrier n'a pas de résultat", () => {
    const s = recoit(lance(), ev({ type: "fin", statut: "inconnu", etapes: [] }))
    expect(s.type).toBe("sans_resultat")
  })

  it("arrêter garde le dernier calendrier et marque l'étape coupée", () => {
    let s = recoit(lance(), ev({ type: "etape", i: 1, n: 2, nom: "ecart_matchs", secondes_restantes: 600 }), cal)
    s = etatCalcul(s, { type: "arreter" })
    expect(s.type).toBe("arrete")
    if (s.type !== "arrete") return
    expect(s.etapes[0].statut).toBe("interrompu")
    expect(s.calendrier).toBe(cal)
  })

  it("arrêter avant tout calendrier ne laisse rien", () => {
    expect(etatCalcul(lance(), { type: "arreter" }).type).toBe("sans_resultat")
  })

  it("une panne après un calendrier s'affiche comme un arrêt, avec son message", () => {
    const s = recoit(lance(), cal, ev({ type: "panne", message: "mémoire épuisée" }))
    expect(s.type).toBe("arrete")
    if (s.type !== "arrete") return
    expect(s.message).toBe("mémoire épuisée")
  })

  it("une panne du calcul sans calendrier est une panne", () => {
    const s = recoit(lance(), ev({ type: "panne", message: "mémoire épuisée" }))
    expect(s).toEqual({ type: "panne", message: "mémoire épuisée", pendant: "calcul" })
  })

  it("une panne pendant le chargement est une panne", () => {
    const s = etatCalcul({ type: "chargement" }, { type: "panne", message: "hors ligne", pendant: "chargement" })
    expect(s.type).toBe("panne")
  })

  it("une saison impossible ou refusée", () => {
    expect(recoit(lance(), ev({ type: "impossible", problemes_certains: ["A n'a aucune date"] })).type).toBe("impossible")
    expect(recoit(lance(), ev({ type: "erreurs", erreurs: [{ onglet: "saison", section: "parametres", message: "x" }] })).type).toBe("refusee")
  })

  it("recommencer revient à prêt, la panne revient au chargement", () => {
    const fini = recoit(lance(), cal, ev({ type: "fin", statut: "optimal", etapes: [] }))
    expect(etatCalcul(fini, { type: "recommencer" }).type).toBe("pret")
    expect(etatCalcul({ type: "panne", message: "x", pendant: "calcul" }, { type: "recommencer" }).type).toBe("chargement")
  })

  it("on ne lance pas pendant le chargement", () => {
    const s = etatCalcul({ type: "chargement" }, { type: "lancer", requete: 1, saison: "{}", objectifs: OBJ, maintenant: 0 })
    expect(s.type).toBe("chargement")
  })

  it("affiche un calendrier gardé, puis revient à prêt", () => {
    const pret = etatCalcul({ type: "chargement" }, { type: "moteur_pret" })
    const s = etatCalcul(pret, { type: "afficher_garde", saison: "{}", calendrier: cal, quand: "hier" })
    expect(s.type).toBe("garde")
    expect(etatCalcul(s, { type: "recommencer" }).type).toBe("pret")
    expect(etatCalcul(lance(), { type: "afficher_garde", saison: "{}", calendrier: cal, quand: "hier" }).type).toBe("en_cours")
  })

  it("retient le numéro et le début de l'étape en cours", () => {
    const s = recoit(lance(), ev({ type: "etape", i: 2, n: 2, nom: "jours", secondes_restantes: 300 }))
    expect(s.type === "en_cours" && [s.courante, s.debutEtape]).toEqual([2, 10])
  })

  it("une étape quittée sans valeur attend la fin (objectif constant)", () => {
    const s = recoit(
      lance(),
      ev({ type: "etape", i: 1, n: 2, nom: "ecart_matchs", secondes_restantes: 600 }),
      ev({ type: "etape", i: 2, n: 2, nom: "jours", secondes_restantes: 300 }),
    )
    expect(s.type === "en_cours" && s.etapes.map((e) => e.statut)).toEqual(["a_la_fin", "en_cours"])
    expect(s.type === "en_cours" && s.nomCourant).toBe("jours")
  })

  it("à la fin, les étapes non atteintes sont marquées", () => {
    const s = recoit(
      lance(),
      ev({ type: "etape", i: 1, n: 2, nom: "ecart_matchs", secondes_restantes: 600 }),
      cal,
      ev({ type: "fin", statut: "faisable", etapes: [] }),
    )
    expect(s.type === "termine" && s.etapes.map((e) => e.statut)).toEqual(["interrompu", "non_traite"])
  })

  it("distingue un arrêt d'un temps épuisé sans calendrier", () => {
    const temps = recoit(lance(), ev({ type: "fin", statut: "inconnu", etapes: [] }))
    expect(temps.type === "sans_resultat" && temps.cause).toBe("temps")
    const arret = etatCalcul(lance(), { type: "arreter" })
    expect(arret.type === "sans_resultat" && arret.cause).toBe("arret")
  })

  it("une panne retient pendant quoi elle est arrivée", () => {
    const pret = etatCalcul({ type: "chargement" }, { type: "moteur_pret" })
    expect(etatCalcul(pret, { type: "panne", message: "x", pendant: "verification" })).toEqual({
      type: "panne", message: "x", pendant: "verification",
    })
  })

  it("une panne n'efface jamais un calendrier affiché", () => {
    const fini = recoit(lance(), cal, ev({ type: "fin", statut: "optimal", etapes: [] }))
    expect(etatCalcul(fini, { type: "panne", message: "hors ligne", pendant: "chargement" })).toBe(fini)
  })
})
