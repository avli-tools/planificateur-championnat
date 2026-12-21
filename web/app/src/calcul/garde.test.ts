// La relecture de ce que le navigateur garde (ADR 004, section 7).
import { describe, expect, it } from "vitest"
import { corrigeValide } from "./garde"

const planning = { matchs: [{ date: "d1", equipes: ["eA", "eB"] }], aides: { d1: "eC" } }
const resultat = { ok: true, regles: [], valeurs: {}, lignes: [], csv: "c", markdown: "m" }

describe("corrigeValide", () => {
  it("accepte une version corrigée bien formée, avec son résultat vérifié", () => {
    const c = { planning, quand: "hier", verifie: { empreinte: "x", resultat } }
    expect(corrigeValide(c)).toEqual(c)
  })

  it("ignore une version mal formée", () => {
    for (const x of [null, 3, {}, { planning, quand: 1 }, { planning: { matchs: "non", aides: {} }, quand: "hier" },
      { planning: { matchs: [{ date: 1, equipes: [] }], aides: {} }, quand: "hier" }, { planning: { matchs: [] , aides: null }, quand: "hier" }])
      expect(corrigeValide(x)).toBeUndefined()
  })

  it("oublie un résultat vérifié incomplet, mais garde la correction", () => {
    const c = corrigeValide({ planning, quand: "hier", verifie: { empreinte: "x", resultat: { ok: true, regles: [] } } })
    expect(c?.planning).toEqual(planning)
    expect(c?.verifie).toBeUndefined()
  })
})
