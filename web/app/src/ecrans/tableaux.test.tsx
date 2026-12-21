// @vitest-environment happy-dom
// Le tableau du calendrier à trois équipes (ADR 005).
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { saisonVide, type Saison } from "@/lib/saison"
import type { LigneCalendrier } from "@/calcul/evenements"
import { Calendrier, ParEquipe } from "./tableaux"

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

describe("ParEquipe", () => {
  const dates = [
    { id: "d1", texte: "06/09/2025", lieu: "Cazard", matchs: 2, reserve: false },
    { id: "d2", texte: "13/09/2025", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d3", texte: "27/09/2025", lieu: "Cazard", matchs: 1, reserve: false },
  ]
  const l = (date: string, texte: string, e1: string, e2: string, aide: string): LigneCalendrier => ({
    date, texte, equipe1: e1, equipe2: e2, aide, bonus: false,
  })
  // A joue deux fois le 6/9, puis le 27/9 ; elle aide le 13/9.
  const lignes = [
    l("d1", "06/09/2025", "eA", "eB", "eC"),
    l("d1", "06/09/2025", "eA", "eC", "eC"),
    l("d2", "13/09/2025", "eB", "eD", "eA"),
    l("d3", "27/09/2025", "eA", "eD", "eB"),
  ]
  const ligneDe = (nom: string) =>
    within(screen.getByRole("cell", { name: nom }).closest("tr")!).getAllByRole("cell").map((c) => c.textContent)

  it("compte des soirs : deux matchs le même soir ne font pas un écart de 0 jour", () => {
    render(<ParEquipe saison={saison({ dates })} lignes={lignes} />)
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Équipe", "Matchs", "Aides", "Plus petit écart entre deux matchs",
      "Plus petit écart entre deux mobilisations (jeu ou aide)",
    ])
    expect(ligneDe("A").slice(3)).toEqual(["21 jours", "7 jours"])
    expect(ligneDe("C").slice(3)).toEqual(["–", "–"])
  })

  it("sans aide, pas de colonne des mobilisations", () => {
    render(<ParEquipe saison={saison({ dates, avecAide: false })} lignes={lignes} />)
    expect(screen.queryByRole("columnheader", { name: /mobilisations/ })).toBeNull()
  })
})
