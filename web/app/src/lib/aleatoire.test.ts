// Contraintes tirées au hasard, reproductibles par une graine (21 décembre 2026).
import { describe, expect, it } from "vitest"
import { tirerContraintes, type Quantites } from "./aleatoire"
import { saisonVide, type Saison } from "./saison"

const LOIN = "Salle des Remparts, La Tour-de-Peilz"
const base = (): Saison => ({
  ...saisonVide(),
  equipes: Array.from({ length: 8 }, (_, i) => ({ id: `e${i}`, nom: `Équipe ${i}`, bonus: false })),
  lieux: ["Cazard", LOIN],
  dates: Array.from({ length: 10 }, (_, i) => ({
    id: `d${i}`, texte: `${10 + i}/01/2026`, lieu: i < 2 ? LOIN : "Cazard", matchs: 1, reserve: i === 9,
  })),
  equipesDuLieu: { [LOIN]: ["e0"] },
})
const Q: Quantites = { indisponibles: [2, 4], presences: 3, interdites: 2, imposees: 2, deplacements: 3, lieuxLointains: [LOIN] }

const casesDe = (s: Saison, etat: string) =>
  Object.entries(s.cases).filter(([, v]) => v === etat).map(([k]) => k.split("|") as [string, string])

describe("tirerContraintes", () => {
  it("rend la même saison pour la même graine, et une autre pour une autre graine", () => {
    expect(tirerContraintes(base(), 7, Q)).toEqual(tirerContraintes(base(), 7, Q))
    expect(tirerContraintes(base(), 7, Q)).not.toEqual(tirerContraintes(base(), 8, Q))
  })

  it("ne modifie pas la saison reçue", () => {
    const s = base()
    const avant = structuredClone(s)
    tirerContraintes(s, 7, Q)
    expect(s).toEqual(avant)
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])("respecte les quantités demandées (graine %i)", (graine) => {
    const s = tirerContraintes(base(), graine, Q)
    const indispos = casesDe(s, "indisponible")
    for (const e of s.equipes) {
      const n = indispos.filter(([x]) => x === e.id).length
      // Une date peut être libérée pour l'équipe du lieu : une de moins au plus.
      expect(n).toBeGreaterThanOrEqual(e.id === "e0" ? 1 : 2)
      expect(n).toBeLessThanOrEqual(4)
    }
    const presences = casesDe(s, "joue")
    expect(presences).toHaveLength(3)
    expect(new Set(presences.map(([e]) => e)).size).toBe(3)
    expect(new Set(presences.map(([, d]) => d)).size).toBe(3)
    for (const [, d] of presences) expect(s.dates.find((x) => x.id === d)?.reserve).toBe(false)
    expect(s.interdites).toHaveLength(2)
    expect(s.imposees).toHaveLength(2)
    expect(Object.values(s.deplacementsLongs).flat()).toHaveLength(3)
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])("libère une date du lieu pour son équipe, seulement s'il le faut (graine %i)", (graine) => {
    // Toutes les dates indisponibles : l'équipe du lieu en retrouve exactement une, dans son lieu.
    const s = tirerContraintes(base(), graine, { ...Q, indisponibles: [10, 10], presences: 0 })
    const libres = s.dates.filter((d) => s.cases[`e0|${d.id}`] !== "indisponible")
    expect(libres).toHaveLength(1)
    expect(libres[0].lieu).toBe(LOIN)
    for (const e of s.equipes.slice(1)) expect(casesDe(s, "indisponible").filter(([x]) => x === e.id)).toHaveLength(10)
  })

  it("ne libère rien quand l'équipe du lieu y est déjà disponible", () => {
    const s = tirerContraintes(base(), 4, { ...Q, indisponibles: [0, 0], presences: 0 })
    expect(casesDe(s, "indisponible")).toEqual([])
  })

  it("garde les contraintes déjà saisies et n'écrit jamais sur une case remplie", () => {
    const depart: Saison = {
      ...base(),
      cases: { "e0|d0": "joue", "e1|d3": "indisponible" },
      interdites: [["e2", "e3"]],
      imposees: [["e4", "e5"]],
      deplacementsLongs: { [LOIN]: ["e6"] },
    }
    for (let graine = 1; graine <= 20; graine++) {
      const s = tirerContraintes(depart, graine, { ...Q, indisponibles: [9, 9] })
      expect(s.cases["e0|d0"]).toBe("joue")
      expect(s.cases["e1|d3"]).toBe("indisponible")
      expect(s.interdites[0]).toEqual(["e2", "e3"])
      expect(s.imposees[0]).toEqual(["e4", "e5"])
      expect(s.deplacementsLongs[LOIN][0]).toBe("e6")
      // Le J du départ occupe d0 : aucun autre J à cette date.
      expect(casesDe(s, "joue").filter(([, d]) => d === "d0")).toEqual([["e0", "d0"]])
    }
  })

  it("ne rend jamais une équipe indisponible à la date d'un de ses matchs fixés", () => {
    const depart: Saison = { ...base(), fixes: [{ id: "f", date: "d4", equipe1: "e1", equipe2: "e2", aide: "" }] }
    for (let graine = 1; graine <= 20; graine++) {
      const s = tirerContraintes(depart, graine, { ...Q, indisponibles: [9, 9] })
      // Un J y reste possible : l'équipe joue ce soir-là de toute façon.
      expect(s.cases["e1|d4"]).not.toBe("indisponible")
      expect(s.cases["e2|d4"]).not.toBe("indisponible")
    }
  })

  it("laisse l'équipe du lieu libre à toutes ses dates quand chaque match du lieu l'exige", () => {
    const depart: Saison = { ...base(), regleDuLieu: { [LOIN]: "chaque_match" } }
    for (let graine = 1; graine <= 20; graine++) {
      const s = tirerContraintes(depart, graine, { ...Q, indisponibles: [8, 8] })
      expect([s.cases["e0|d0"], s.cases["e0|d1"]]).not.toContain("indisponible")
    }
  })

  it("ne met jamais un J dans un lieu où l'équipe a un déplacement long", () => {
    for (let graine = 1; graine <= 50; graine++) {
      const s = tirerContraintes(base(), graine, { ...Q, presences: 8, deplacements: 8 })
      for (const [e, d] of casesDe(s, "joue")) {
        const lieu = s.dates.find((x) => x.id === d)!.lieu
        expect(s.deplacementsLongs[lieu] ?? []).not.toContain(e)
      }
    }
  })

  it.each([
    ["bornes inversées", { indisponibles: [3, 1] }],
    ["borne négative", { indisponibles: [-1, 2] }],
    ["présences négatives", { presences: -1 }],
    ["interdites non entières", { interdites: 1.5 }],
    ["imposées négatives", { imposees: -2 }],
    ["déplacements négatifs", { deplacements: -1 }],
  ] as const)("refuse une quantité invalide : %s", (_, faute) => {
    expect(() => tirerContraintes(base(), 1, { ...Q, ...faute } as Quantites)).toThrow(RangeError)
  })

  it("ne retire jamais une indisponibilité saisie pour libérer l'équipe du lieu", () => {
    const depart: Saison = { ...base(), cases: { "e0|d0": "indisponible", "e0|d1": "indisponible" } }
    for (let graine = 1; graine <= 20; graine++) {
      const s = tirerContraintes(depart, graine, { ...Q, indisponibles: [0, 0] })
      expect([s.cases["e0|d0"], s.cases["e0|d1"]]).toEqual(["indisponible", "indisponible"])
    }
  })

  it("donne le J d'une équipe sans date possible à une autre équipe", () => {
    // e0 à e6 sans aucune date libre : seule e7 peut recevoir le J, quel que soit le mélange.
    const cases = Object.fromEntries(
      Array.from({ length: 7 }, (_, e) => Array.from({ length: 10 }, (_, d) => [`e${e}|d${d}`, "indisponible"])).flat())
    for (let graine = 1; graine <= 20; graine++) {
      const s = tirerContraintes({ ...base(), equipesDuLieu: {}, cases }, graine,
        { ...Q, indisponibles: [0, 0], presences: 1, deplacements: 0 })
      expect(casesDe(s, "joue").map(([e]) => e)).toEqual(["e7"])
    }
  })

  it("donne moins de contraintes, sans erreur, quand la saison n'en offre pas assez", () => {
    const s = tirerContraintes(base(), 1, { ...Q, interdites: 30, imposees: 30, deplacements: 30 })
    expect(s.interdites).toHaveLength(28) // 8 équipes : 28 paires en tout
    expect(s.imposees).toEqual([])
    expect(s.deplacementsLongs[LOIN]).toHaveLength(7) // toutes sauf l'équipe du lieu
  })

  it("n'envoie pas de déplacement long vers un lieu sans date", () => {
    const s = tirerContraintes({ ...base(), lieux: ["Cazard", LOIN, "Aula du Belvédère"] }, 1,
      { ...Q, lieuxLointains: ["Aula du Belvédère"] })
    expect(s.deplacementsLongs).toEqual({})
  })
  it("n'impose ni n'interdit deux fois la même paire", () => {
    for (let graine = 1; graine <= 20; graine++) {
      const s = tirerContraintes(base(), graine, Q)
      const cles = [...s.interdites, ...s.imposees].map((p) => [...p].sort().join("|"))
      expect(new Set(cles).size).toBe(cles.length)
    }
  })

  it("n'envoie jamais une équipe en déplacement long vers son propre lieu, ni vers un lieu hors liste", () => {
    for (let graine = 1; graine <= 20; graine++) {
      const s = tirerContraintes(base(), graine, Q)
      expect(Object.keys(s.deplacementsLongs).every((l) => l === LOIN)).toBe(true)
      expect(s.deplacementsLongs[LOIN] ?? []).not.toContain("e0")
    }
  })

  it("passe une présence imposée quand l'équipe n'a plus aucune date possible", () => {
    // Seule l'équipe du lieu garde une date, à la Salle des Remparts : c'est le seul J possible.
    const s = tirerContraintes(base(), 3, { ...Q, indisponibles: [10, 10], presences: 8, deplacements: 0 })
    const presences = casesDe(s, "joue")
    expect(presences).toHaveLength(1)
    expect(presences[0][0]).toBe("e0")
    expect(s.dates.find((d) => d.id === presences[0][1])?.lieu).toBe(LOIN)
  })
})
