import { describe, expect, it } from "vitest"
import { saisonVide, type Saison } from "@/lib/saison"
import { correctionVide, demandeVerification, etatCorrection, type ActionCorrection, type EtatCorrection } from "./correction"
import { cleMatch, type Planning } from "./grille"

// Six équipes ; d1 et d2 obligatoires (un match), d3 obligatoire à deux matchs, d4 réserve vide.
const saison = (): Saison => ({
  ...saisonVide(),
  nom: "Test",
  matchsParEquipe: 1,
  equipes: ["A", "B", "C", "D", "E", "F", "G", "H"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  dates: [
    { id: "d1", texte: "03/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d2", texte: "10/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d3", texte: "17/12/2026", lieu: "Cazard", matchs: 2, reserve: false },
    { id: "d4", texte: "07/01/2027", lieu: "Cazard", matchs: 1, reserve: true },
  ],
})
const CALCULE: Planning = {
  matchs: [
    { date: "d1", equipes: ["eA", "eB"] },
    { date: "d2", equipes: ["eC", "eD"] },
    { date: "d3", equipes: ["eE", "eF"] },
    { date: "d3", equipes: ["eG", "eH"] },
  ],
  aides: { d1: "eC", d2: "eE", d3: "eA" },
}
const JSON_CALCUL = JSON.stringify(saison())

const init = (corrige?: Planning): EtatCorrection =>
  etatCorrection(correctionVide(), { type: "initialiser", calcule: CALCULE, saisonCalcul: JSON_CALCUL, corrige })
const fait = (e: EtatCorrection, ...actions: ActionCorrection[]) => actions.reduce(etatCorrection, e)
const act = (equipe: string, date: string, s: Saison = saison()): ActionCorrection => ({ type: "activer", equipe, date, saison: s })
const dateDe = (e: EtatCorrection, equipe: string) => e.affiche.matchs.find((m) => m.equipes.includes(equipe))?.date

describe("initialisation et versions", () => {
  it("part du calculé, sans vérification, la version augmente", () => {
    const e = init()
    expect(e.affiche).toEqual(CALCULE)
    expect(e.corrige).toBe(false)
    expect(e.verification.type).toBe("aucune")
    expect(e.version).toBeGreaterThan(correctionVide().version)
    expect(demandeVerification(e)).toBeNull()
  })

  it("reprend un planning corrigé gardé, à vérifier", () => {
    const corrige = { ...CALCULE, aides: { ...CALCULE.aides, d1: "eD" } }
    const e = init(corrige)
    expect(e.affiche).toEqual(corrige)
    expect(e.corrige).toBe(true)
    expect(e.historique).toEqual([])
    expect(e.verification.type).toBe("en_cours")
    expect(demandeVerification(e)).toMatchObject({ version: e.version, reference: JSON_CALCUL })
  })

  it("la version ne revient jamais en arrière, même après vider et réinitialiser", () => {
    const e1 = fait(init(), act("eA", "d1"), act("eC", "d2"))
    const e2 = fait(e1, { type: "vider" }, { type: "initialiser", calcule: CALCULE, saisonCalcul: JSON_CALCUL })
    expect(e2.version).toBeGreaterThan(e1.version)
  })

  it("une nouvelle saison de référence demande une vérification, même sans correction", () => {
    const autre = JSON.stringify({ ...saison(), cases: { "eA|d1": "indisponible" } })
    const e = fait(init(), { type: "reference", saison: autre })
    expect(e.verification.type).toBe("en_cours")
    expect(demandeVerification(e)?.reference).toBe(autre)
    // Revenir à la saison du calcul : de nouveau valable par construction.
    expect(fait(e, { type: "reference", saison: JSON_CALCUL }).verification.type).toBe("aucune")
  })

  it("la même référence ne change pas la version", () => {
    const e = init()
    expect(fait(e, { type: "reference", saison: JSON_CALCUL }).version).toBe(e.version)
  })
})

describe("table de décision : matchs", () => {
  it("rien choisi, case vide : un message, pas de choix", () => {
    const e = fait(init(), act("eA", "d2"))
    expect(e.choix).toBeNull()
    expect(e.message).toMatch(/Choisissez un match \(J\) ou une équipe aide \(A\)/)
  })

  it("choisir un match, puis viser le J d'un autre match d'une autre date : échange", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"))
    expect(e.choix).toBeNull()
    expect(dateDe(e, "eA")).toBe("d2")
    expect(dateDe(e, "eC")).toBe("d1")
    expect(e.corrige).toBe(true)
    expect(e.historique).toHaveLength(1)
    expect(e.verification.type).toBe("en_cours")
  })

  it("viser une date qui a de la place : déplacement", () => {
    const e = fait(init(), act("eA", "d1"), act("eF", "d4"))
    expect(dateDe(e, "eA")).toBe("d4")
  })

  it("viser une date pleine à un seul match, hors des J : échange avec ce match", () => {
    const e = fait(init(), act("eA", "d1"), act("eG", "d2"))
    expect(dateDe(e, "eA")).toBe("d2")
    expect(dateDe(e, "eC")).toBe("d1")
  })

  it("viser une date pleine à plusieurs matchs, hors des J : message, choix gardé", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d3"))
    expect(e.affiche).toEqual(CALCULE)
    expect(e.choix).toMatchObject({ type: "match" })
    expect(e.message).toMatch(/visez l'un des matchs du 17\/12\/2026/)
  })

  it("viser la case du match choisi, ou une autre case de sa date : annule", () => {
    expect(fait(init(), act("eA", "d1"), act("eB", "d1")).choix).toBeNull()
    expect(fait(init(), act("eA", "d1"), act("eD", "d1")).choix).toBeNull()
  })

  it("viser le J d'un autre match de la même date : le choix passe à ce match", () => {
    const e = fait(init(), act("eE", "d3"), act("eG", "d3"))
    expect(e.choix).toEqual({ type: "match", cle: cleMatch({ date: "d3", equipes: ["eG", "eH"] }), date: "d3" })
  })

  it("sur une case JA, un second clic passe du match à l'aide", () => {
    const ja: Planning = { ...CALCULE, aides: { ...CALCULE.aides, d1: "eA" } }
    const e = fait(init(ja), act("eA", "d1"), act("eA", "d1"))
    expect(e.choix).toEqual({ type: "aide", date: "d1", equipe: "eA" })
    // et un troisième annule
    expect(fait(e, act("eA", "d1")).choix).toBeNull()
  })

  it("sur une case J2, le second clic passe au second match", () => {
    const j2: Planning = { ...CALCULE, matchs: [...CALCULE.matchs, { date: "d1", equipes: ["eA", "eH"] }] }
    const e = fait(init(j2), act("eA", "d1"), act("eA", "d1"))
    expect(e.choix).toMatchObject({ cle: cleMatch({ date: "d1", equipes: ["eA", "eH"] }) })
  })

  it("prévient au choix d'un match fixé, sans l'empêcher", () => {
    const s = { ...saison(), fixes: [{ id: "f", date: "d1", equipe1: "eB", equipe2: "eA", aide: "" }] }
    const e = fait(init(), act("eA", "d1", s))
    expect(e.choix).toMatchObject({ type: "match" })
    expect(e.message).toMatch(/Ce match est fixé/)
  })

  it("Échap annule le choix", () => {
    expect(fait(init(), act("eA", "d1"), { type: "echap" }).choix).toBeNull()
  })
})

describe("table de décision : aides", () => {
  it("choisir une aide, viser une autre équipe du même soir : elle devient l'aide", () => {
    const e = fait(init(), act("eC", "d1"), act("eD", "d1"))
    expect(e.affiche.aides.d1).toBe("eD")
    expect(e.choix).toBeNull()
  })

  it("viser une équipe qui joue ce soir-là : permis, le message le dit", () => {
    const e = fait(init(), act("eC", "d1"), act("eB", "d1"))
    expect(e.affiche.aides.d1).toBe("eB")
    expect(e.message).toMatch(/B joue ce soir-là/)
  })

  it("viser le A d'une autre date : échange des aides", () => {
    const e = fait(init(), act("eC", "d1"), act("eE", "d2"))
    expect(e.affiche.aides).toMatchObject({ d1: "eE", d2: "eC" })
  })

  it("viser une autre case d'une autre date : message, choix gardé", () => {
    const e = fait(init(), act("eC", "d1"), act("eB", "d2"))
    expect(e.choix).toMatchObject({ type: "aide" })
    expect(e.message).toMatch(/visez une équipe du même soir ou l'équipe aide d'une autre date/)
  })

  it("viser la case A elle-même : annule", () => {
    expect(fait(init(), act("eC", "d1"), act("eC", "d1")).choix).toBeNull()
  })

  it("pas de geste d'aide dans une ligue sans aide", () => {
    const s = { ...saison(), avecAide: false }
    expect(fait(init(), act("eC", "d1", s)).choix).toBeNull()
  })

  it("le tableau par date change ou échange l'aide d'une date", () => {
    expect(fait(init(), { type: "aide_date", date: "d4", equipe: "eB" }).affiche.aides.d4).toBe("eB")
    expect(fait(init(), { type: "echanger_aides", d1: "d1", d2: "d3" }).affiche.aides).toMatchObject({ d1: "eA", d3: "eC" })
  })
})

describe("annuler, revenir et vérifier", () => {
  it("annuler revient d'une correction à la fois et vide le choix", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"), { type: "aide_date", date: "d2", equipe: "eF" }, act("eE", "d3"))
    expect(e.historique).toHaveLength(2)
    expect(e.choix).not.toBeNull()
    const a1 = fait(e, { type: "annuler" })
    expect(a1.historique).toHaveLength(1)
    expect(a1.choix).toBeNull()
    const a2 = fait(a1, { type: "annuler" })
    expect(a2.affiche).toEqual(CALCULE)
    expect(a2.corrige).toBe(false)
    expect(a2.verification.type).toBe("aucune")
    expect(fait(a2, { type: "annuler" })).toBe(a2) // historique vide : rien
  })

  it("deux échanges qui se compensent ramènent au calculé", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"), act("eA", "d2"), act("eC", "d1"))
    expect(e.corrige).toBe(false)
    expect(e.verification.type).toBe("aucune")
  })

  it("revenir au calculé vide l'historique", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"), { type: "revenir" })
    expect(e.affiche).toEqual(CALCULE)
    expect(e.historique).toEqual([])
    expect(e.corrige).toBe(false)
  })

  it("une vérification reçue est gardée si sa version est la bonne", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"))
    const r = { ok: true as const, regles: [{ message: "X", equipes: ["eA"], dates: ["d2"] }], valeurs: {}, lignes: [], csv: "c", markdown: "m" }
    const v = fait(e, { type: "verification_recue", version: e.version, resultat: r })
    expect(v.verification).toEqual({ type: "faite", resultat: r })
    expect(v.dernierVerifie).toMatchObject({ resultat: r })
  })

  it("une vérification périmée est ignorée", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"))
    const vieille = e.version
    const e2 = fait(e, { type: "revenir" })
    const r = { ok: true as const, regles: [], valeurs: {}, lignes: [], csv: "", markdown: "" }
    expect(fait(e2, { type: "verification_recue", version: vieille, resultat: r })).toBe(e2)
  })

  it("une vérification ratée passe à echouee, Réessayer la relance avec une nouvelle version", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"))
    const x = fait(e, { type: "verification_recue", version: e.version, resultat: { ok: false, raison: "hors ligne" } })
    expect(x.verification).toEqual({ type: "echouee", raison: "hors ligne" })
    expect(x.message).toBe("Vérification impossible : hors ligne")
    expect(x.nMessage).toBe(e.nMessage + 1)
    const r = fait(x, { type: "reessayer" })
    expect(r.verification.type).toBe("en_cours")
    expect(r.version).toBeGreaterThan(x.version)
  })

  it("une vérification reçue garde le choix en cours", () => {
    const e = fait(init(), act("eA", "d1"), act("eC", "d2"), act("eE", "d3"))
    const r = { ok: true as const, regles: [], valeurs: {}, lignes: [], csv: "", markdown: "" }
    expect(fait(e, { type: "verification_recue", version: e.version, resultat: r }).choix).not.toBeNull()
  })
})
