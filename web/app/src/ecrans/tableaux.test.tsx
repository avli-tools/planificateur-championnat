// @vitest-environment happy-dom
// Le tableau du calendrier à trois équipes (ADR 005).
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { saisonVide, type Saison } from "@/lib/saison"
import type { LigneCalendrier } from "@/calcul/evenements"
import { Calendrier } from "./tableaux"

afterEach(cleanup)

const saison = (changes: Partial<Saison> = {}): Saison => ({
  ...saisonVide(),
  equipes: ["A", "B", "C", "D"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  dates: [{ id: "d1", texte: "06/09/2025", lieu: "Cazard", matchs: 1, reserve: false }],
  ...changes,
})
const ligne: LigneCalendrier = {
  date: "d1", texte: "06/09/2025", equipe1: "eA", equipe2: "eB", equipe3: "eC", aide: "eD", bonus: true,
}

describe("Calendrier", () => {
  it("à trois, une colonne « Équipe 3 », le badge bonus après la dernière équipe, pas d'aide", () => {
    render(<Calendrier saison={saison({ equipesParMatch: 3 })} lignes={[ligne]} titre="Calendrier" />)
    const entetes = screen.getAllByRole("columnheader").map((c) => c.textContent)
    expect(entetes).toEqual(["Date", "Jour", "Lieu", "Équipe 1", "Équipe 2", "Équipe 3"])
    const cellules = within(screen.getAllByRole("row")[1]).getAllByRole("cell").map((c) => c.textContent)
    expect(cellules.slice(3)).toEqual(["A", "B", "Cmatch bonus"])
  })

  it("à deux, rien ne change", () => {
    const deux = { ...ligne, equipe3: undefined, aide: "eC" }
    render(<Calendrier saison={saison()} lignes={[deux]} titre="Calendrier" />)
    const entetes = screen.getAllByRole("columnheader").map((c) => c.textContent)
    expect(entetes).toEqual(["Date", "Jour", "Lieu", "Équipe 1", "Équipe 2", "Équipe aide"])
  })
})
