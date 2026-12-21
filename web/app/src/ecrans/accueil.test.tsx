// @vitest-environment happy-dom
// L'accueil : une nouvelle saison, ou un exemple par ligue (21 décembre 2026).
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { EXEMPLES } from "@/lib/exemples"
import { saisonVide } from "@/lib/saison"
import { Accueil } from "./accueil"

afterEach(cleanup)

const NOMS = [
  "Ligue A 11 équipes, 22 dates",
  "LIJU 9 équipes, 16 dates",
  "LIEV 21 équipes, 20 dates",
  "Poussins 9 équipes, 7 dates, matchs à trois",
]

describe("accueil", () => {
  it("propose une nouvelle saison vide", async () => {
    const choisir = vi.fn()
    render(<Accueil choisir={choisir} />)
    await userEvent.click(screen.getByRole("button", {
      name: "Nouvelle saison Une page vide : vous saisissez vos équipes, vos dates et vos règles.",
    }))
    expect(choisir).toHaveBeenCalledWith(saisonVide())
  })

  it("regroupe les quatre exemples dans une région nommée, chacun avec son résumé", () => {
    render(<Accueil choisir={() => {}} />)
    const groupe = screen.getByRole("region", { name: "Partir d'un exemple" })
    expect(within(groupe).getAllByRole("button").map((b) => b.textContent)).toEqual(NOMS)
    for (const nom of NOMS) expect(within(groupe).getByRole("button", { name: nom })).toBeTruthy()
  })

  it.each(EXEMPLES.map((e, i) => [e.titre, e, NOMS[i]] as const))("ouvre l'exemple %s", async (_, e, nom) => {
    const choisir = vi.fn()
    render(<Accueil choisir={choisir} />)
    await userEvent.click(screen.getByRole("button", { name: nom }))
    expect(choisir).toHaveBeenCalledWith(e.saison())
  })
})
