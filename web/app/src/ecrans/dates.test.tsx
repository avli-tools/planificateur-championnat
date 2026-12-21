// @vitest-environment happy-dom
// Équipes du lieu et déplacements longs : une grille équipes × lieux (21 décembre 2026).
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { saisonVide, type Saison } from "@/lib/saison"
import { EcranDates } from "./dates"

afterEach(cleanup)

const depart = (): Saison => ({
  ...saisonVide(),
  equipes: ["Orbe", "Blonay"].map((n) => ({ id: `e-${n}`, nom: n, bonus: false })),
  lieux: ["Cazard", "Salle des Remparts, La Tour-de-Peilz", "Lieu sans date"],
  dates: [
    { id: "d1", texte: "16/01/2027", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d2", texte: "21/04/2027", lieu: "Salle des Remparts, La Tour-de-Peilz", matchs: 1, reserve: false },
    { id: "d3", texte: "24/04/2027", lieu: "Cazard", matchs: 1, reserve: false },
  ],
})

let derniere: Saison
function Banc({ saison = depart() }: { saison?: Saison }) {
  const [s, setS] = useState(saison)
  return <EcranDates saison={s} modifier={(f) => setS((x) => (derniere = f(x)))} erreurs={[]} />
}

const grille = () => screen.getByRole("grid", { name: "Équipes du lieu et déplacements longs" })
// Retrouvée par sa position, pour lire son étiquette telle quelle (le nom d'un lieu peut
// contenir des caractères spéciaux d'expression régulière).
const caseDe = (equipe: string, lieu: string) => {
  const g = grille()
  const j = within(g).getAllByRole("columnheader").findIndex((h) => h.textContent === lieu)
  const ligne = within(g).getAllByRole("row").find((r) => within(r).queryByRole("rowheader")?.textContent === equipe)
  if (j < 1 || !ligne) throw new Error(`Pas de case ${equipe} × ${lieu} dans la grille`)
  return within(ligne).getAllByRole("button")[j - 1]
}

describe("grille des lieux", () => {
  it("une ligne par équipe, une colonne par lieu utilisé par une date, sans doublon", () => {
    render(<Banc />)
    const entetes = within(grille()).getAllByRole("columnheader").map((h) => h.textContent)
    expect(entetes).toEqual(["Équipe", "Cazard", "Salle des Remparts, La Tour-de-Peilz"])
    expect(within(grille()).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["Orbe", "Blonay"])
  })

  it("premier clic : déplacement long ; deuxième : équipe du lieu ; troisième : rien", async () => {
    const u = userEvent.setup()
    render(<Banc />)
    await u.click(caseDe("Orbe", "Cazard"))
    expect(caseDe("Orbe", "Cazard").getAttribute("aria-label")).toBe("Orbe, Cazard : déplacement long")
    expect(derniere.deplacementsLongs).toEqual({ Cazard: ["e-Orbe"] })
    expect(derniere.equipesDuLieu).toEqual({})

    await u.click(caseDe("Orbe", "Cazard"))
    expect(caseDe("Orbe", "Cazard").getAttribute("aria-label")).toBe("Orbe, Cazard : équipe du lieu")
    expect(derniere.deplacementsLongs).toEqual({})
    expect(derniere.equipesDuLieu).toEqual({ Cazard: ["e-Orbe"] })

    await u.click(caseDe("Orbe", "Cazard"))
    expect(caseDe("Orbe", "Cazard").getAttribute("aria-label")).toBe("Orbe, Cazard : aucune indication")
    expect(derniere.deplacementsLongs).toEqual({})
    expect(derniere.equipesDuLieu).toEqual({})
  })

  it("montre un train pour le déplacement long et une maison pour l'équipe du lieu", () => {
    render(<Banc saison={{ ...depart(), deplacementsLongs: { Cazard: ["e-Orbe"] }, equipesDuLieu: { Cazard: ["e-Blonay"] } }} />)
    const orbe = caseDe("Orbe", "Cazard")
    const blonay = caseDe("Blonay", "Cazard")
    expect([orbe.dataset.etat, blonay.dataset.etat]).toEqual(["deplacement", "domicile"])
    expect(orbe.querySelector("svg")).not.toBeNull()
    expect(blonay.querySelector("svg")).not.toBeNull()
    expect(orbe.innerHTML).not.toBe(blonay.innerHTML) // deux icônes différentes
    expect(caseDe("Orbe", "Salle des Remparts, La Tour-de-Peilz").querySelector("svg")).toBeNull()
  })

  it("une date qui change de lieu change les colonnes ; ce qui était coché revient avec le lieu", async () => {
    const u = userEvent.setup()
    render(<Banc saison={{ ...depart(), equipesDuLieu: { "Salle des Remparts, La Tour-de-Peilz": ["e-Blonay"] } }} />)
    const lieu = screen.getByRole("combobox", { name: /21\/04\/2027/ })
    await u.click(lieu)
    await u.click(await screen.findByRole("option", { name: "Cazard" }))
    expect(within(grille()).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Équipe", "Cazard"])
    expect(derniere.equipesDuLieu).toEqual({ "Salle des Remparts, La Tour-de-Peilz": ["e-Blonay"] })
    await u.click(screen.getByRole("combobox", { name: /21\/04\/2027/ }))
    await u.click(await screen.findByRole("option", { name: "Salle des Remparts, La Tour-de-Peilz" }))
    expect(caseDe("Blonay", "Salle des Remparts, La Tour-de-Peilz").getAttribute("aria-label")).toBe(
      "Blonay, Salle des Remparts, La Tour-de-Peilz : équipe du lieu",
    )
  })

  it.each([
    ["sans équipe", { equipes: [] }],
    ["sans date", { dates: [] }],
  ])("%s, pas de grille mais une explication", (_, change) => {
    render(<Banc saison={{ ...depart(), ...change }} />)
    expect(screen.queryByRole("grid", { name: "Équipes du lieu et déplacements longs" })).toBeNull()
    expect(screen.getByText(/La grille apparaît dès qu'il y a au moins une équipe/)).toBeTruthy()
  })

  it("un choix de règle pour chaque lieu utilisé qui a une maison, et pour lui seul (ADR 006)", async () => {
    const u = userEvent.setup()
    render(<Banc saison={{ ...depart(), equipesDuLieu: { Cazard: ["e-Orbe"], "Lieu sans date": ["e-Blonay"] } }} />)
    const groupes = screen.getAllByRole("radiogroup", { name: /^Règle des équipes du lieu/ })
    expect(groupes).toHaveLength(1)
    expect(screen.getByRole("radiogroup", { name: "Règle des équipes du lieu à Cazard (Orbe)" })).toBe(groupes[0])
    const auMoinsUn = within(groupes[0]).getByRole("radio", { name: "Chaque équipe du lieu y joue au moins un match" })
    const chaque = within(groupes[0]).getByRole("radio", { name: "Chaque match y oppose une équipe du lieu" })
    expect(auMoinsUn.getAttribute("aria-checked")).toBe("true")
    await u.click(chaque)
    expect(derniere.regleDuLieu).toEqual({ Cazard: "chaque_match" })
    await u.click(caseDe("Orbe", "Cazard")) // la maison s'en va : plus de choix, la règle reste
    expect(screen.queryAllByRole("radiogroup", { name: /^Règle des équipes du lieu/ })).toEqual([])
    expect(derniere.regleDuLieu).toEqual({ Cazard: "chaque_match" })
  })

  it("retirer un lieu ajouté retire aussi sa règle", async () => {
    const u = userEvent.setup()
    render(<Banc saison={{ ...depart(), lieux: [...depart().lieux], regleDuLieu: { "Lieu sans date": "chaque_match", Cazard: "chaque_match" } }} />)
    await u.click(screen.getByRole("button", { name: "Retirer le lieu Lieu sans date" }))
    expect(derniere.regleDuLieu).toEqual({ Cazard: "chaque_match" })
  })

  it("le mode d'emploi annonce l'ordre du cycle", () => {
    render(<Banc />)
    const decrit = document.getElementById(grille().getAttribute("aria-describedby") ?? "")
    expect(decrit?.textContent).toMatch(/aucune indication, déplacement long, équipe du lieu/)
  })
})
