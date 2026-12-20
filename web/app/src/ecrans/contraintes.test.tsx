// @vitest-environment happy-dom
// La grille des disponibilités au clavier, avant d'en extraire useGrilleClavier (ADR 004).
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { saisonVide, type Saison } from "@/lib/saison"
import { EcranContraintes } from "./contraintes"

afterEach(cleanup)

const depart = (): Saison => ({
  ...saisonVide(),
  equipes: ["A", "B", "C"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  dates: ["03/12/2026", "10/12/2026", "17/12/2026"].map((texte, i) => ({
    id: `d${i + 1}`, texte, lieu: "Cazard", matchs: 1, reserve: false,
  })),
})

function Banc() {
  const [s, setS] = useState(depart)
  return <EcranContraintes saison={s} modifier={(f) => setS(f)} erreurs={[]} />
}

const caseDe = (equipe: string, date: string) =>
  screen.getByRole("button", { name: new RegExp(`^${equipe}, \\S+ ${date} :`) })
const actif = () => document.activeElement?.getAttribute("aria-label") ?? ""

describe("grille des disponibilités au clavier", () => {
  it("une seule case dans l'ordre de tabulation", () => {
    render(<Banc />)
    const grille = screen.getByRole("grid", { name: "Disponibilités des équipes" })
    const tabulables = [...grille.querySelectorAll("button")].filter((b) => b.tabIndex === 0)
    expect(tabulables).toHaveLength(1)
  })

  it("les flèches, Début, Fin, Page et Ctrl déplacent le focus", async () => {
    const u = userEvent.setup()
    render(<Banc />)
    act(() => caseDe("A", "03/12/2026").focus())
    await u.keyboard("{ArrowRight}")
    expect(actif()).toMatch(/^A, .* 10\/12\/2026/)
    await u.keyboard("{ArrowDown}")
    expect(actif()).toMatch(/^B, .* 10\/12\/2026/)
    await u.keyboard("{End}")
    expect(actif()).toMatch(/^B, .* 17\/12\/2026/)
    await u.keyboard("{Home}")
    expect(actif()).toMatch(/^B, .* 03\/12\/2026/)
    await u.keyboard("{PageDown}")
    expect(actif()).toMatch(/^C, .* 03\/12\/2026/)
    await u.keyboard("{PageUp}")
    expect(actif()).toMatch(/^A, .* 03\/12\/2026/)
    await u.keyboard("{Control>}{End}{/Control}")
    expect(actif()).toMatch(/^C, .* 17\/12\/2026/)
    await u.keyboard("{ArrowRight}{ArrowDown}") // bornée : reste sur place
    expect(actif()).toMatch(/^C, .* 17\/12\/2026/)
    await u.keyboard("{Control>}{Home}{/Control}")
    expect(actif()).toMatch(/^A, .* 03\/12\/2026/)
  })

  it("Entrée change l'état et garde le focus", async () => {
    const u = userEvent.setup()
    render(<Banc />)
    act(() => caseDe("B", "10/12/2026").focus())
    await u.keyboard("{Enter}")
    expect(actif()).toBe("B, jeudi 10/12/2026 : indisponible")
    await u.keyboard("{Enter}")
    expect(actif()).toBe("B, jeudi 10/12/2026 : doit jouer")
  })

  it("la case tabulable suit le focus", async () => {
    const u = userEvent.setup()
    render(<Banc />)
    act(() => caseDe("A", "03/12/2026").focus())
    await u.keyboard("{ArrowDown}")
    expect(caseDe("B", "03/12/2026").tabIndex).toBe(0)
    expect(caseDe("A", "03/12/2026").tabIndex).toBe(-1)
  })
})
