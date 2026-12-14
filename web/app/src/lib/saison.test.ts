import { describe, expect, it } from "vitest"
import { basculerDate, saisonVide, type Saison } from "./saison"

const avec = (textes: string[], lieu = "Cazard"): Saison => ({
  ...saisonVide(),
  equipes: [{ id: "e-1", nom: "A", bonus: false }],
  dates: textes.map((texte, i) => ({ id: `d-${i + 1}`, texte, lieu, matchs: 1, reserve: false })),
})
const jour = (a: number, m: number, j: number) => new Date(a, m - 1, j)
const textes = (s: Saison) => s.dates.map((d) => d.texte)

describe("basculerDate", () => {
  it("ajoute une date absente à sa place chronologique", () => {
    const s = basculerDate(avec(["03/12/2026", "12/12/2026"]), jour(2026, 12, 5), "d-n")
    expect(textes(s)).toEqual(["03/12/2026", "05/12/2026", "12/12/2026"])
    expect(s.dates[1]).toEqual({ id: "d-n", texte: "05/12/2026", lieu: "Cazard", matchs: 1, reserve: false })
  })
  it("ajoute à la fin une date plus tardive que toutes les autres", () => {
    expect(textes(basculerDate(avec(["03/12/2026"]), jour(2027, 1, 16), "d-n"))).toEqual(["03/12/2026", "16/01/2027"])
  })
  it("reprend le lieu de la date précédente", () => {
    const s = basculerDate(avec(["23/04/2027"], "Salle des Remparts, La Tour-de-Peilz"), jour(2027, 4, 24), "d-n")
    expect(s.dates[1].lieu).toBe("Salle des Remparts, La Tour-de-Peilz")
  })
  it("retire une date présente, même écrite sans zéros, avec ses indisponibilités", () => {
    const s0 = { ...avec(["3.12.2026", "12/12/2026"]), cases: { "e-1|d-1": "indisponible" as const } }
    const s = basculerDate(s0, jour(2026, 12, 3), "d-n")
    expect(textes(s)).toEqual(["12/12/2026"])
    expect(s.cases).toEqual({})
  })
  it("laisse en place les lignes mal écrites", () => {
    expect(textes(basculerDate(avec(["31/02/2026"]), jour(2026, 12, 3), "d-n"))).toEqual(["31/02/2026", "03/12/2026"])
  })
})
