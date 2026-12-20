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

describe("matchs fixés et matchs à trois équipes (ADR 005)", () => {
  const avecFixe = (s: Saison): Saison => ({
    ...s,
    fixes: [{ id: "f1", date: "d2", equipe1: "eA", equipe2: "eB", equipe3: "eC", aide: "" }],
  })

  function BancFixe({ initiale, garder }: { initiale: Saison; garder: (s: Saison) => void }) {
    const [s, setS] = useState(initiale)
    return (
      <EcranContraintes saison={s} erreurs={[]}
        modifier={(f) => setS((x) => { const y = f(x); garder(y); return y })} />
    )
  }

  it("à trois, un match fixé montre ses trois équipes et pas d'aide", () => {
    render(<BancFixe initiale={{ ...avecFixe(depart()), equipesParMatch: 3 }} garder={() => {}} />)
    expect(screen.getByText("10/12/2026 : A – B – C")).toBeTruthy()
    expect(screen.queryByText(/Équipe aide/)).toBeNull()
    expect(screen.getByText("Ces deux équipes ne sont jamais dans un même match.")).toBeTruthy()
  })

  it("à trois, un match fixé à deux équipes propose de choisir la troisième", () => {
    const s = { ...depart(), equipesParMatch: 3 as const, fixes: [{ id: "f1", date: "d2", equipe1: "eA", equipe2: "eB", aide: "" }] }
    render(<BancFixe initiale={s} garder={() => {}} />)
    expect(screen.getByText("Troisième équipe du match fixé du 10/12/2026")).toBeTruthy()
  })

  it("à deux, un match fixé à trois équipes se corrige sans être supprimé", async () => {
    const u = userEvent.setup()
    let derniere: Saison | null = null
    render(<BancFixe initiale={avecFixe(depart())} garder={(s) => { derniere = s }} />)
    await u.click(screen.getByRole("button", { name: "Retirer la troisième équipe" }))
    expect(derniere!.fixes).toEqual([{ id: "f1", date: "d2", equipe1: "eA", equipe2: "eB", aide: "" }])
    expect(screen.getByText("10/12/2026 : A – B")).toBeTruthy()
  })
})
