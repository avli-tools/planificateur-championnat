// @vitest-environment happy-dom
// La grille en direct pendant le calcul (ADR 004, section 3).
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it } from "vitest"
import type { Calendrier, LigneCalendrier } from "@/calcul/evenements"
import { saisonVide, type Saison } from "@/lib/saison"
import { GrilleEnDirect } from "./calcul"

afterEach(cleanup)

const saison = (): Saison => ({
  ...saisonVide(),
  nom: "Test",
  matchsParEquipe: 1,
  equipes: ["A", "B", "C", "D"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  dates: [
    { id: "d1", texte: "03/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d2", texte: "10/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
  ],
})
const PAGE = JSON.stringify(saison())
const L = (date: string, texte: string, e1: string, e2: string): LigneCalendrier => ({
  date, texte, equipe1: e1, equipe2: e2, aide: "", bonus: false,
})
const cal = (lignes: LigneCalendrier[], phase: Calendrier["phase"] = "calcul"): Calendrier => ({
  type: "calendrier", requete: 1, phase, etape: 1, valeurs: {}, lignes, csv: "", markdown: "",
})
const C1 = cal([L("d1", "03/12/2026", "eA", "eB"), L("d2", "10/12/2026", "eC", "eD")])
const C2 = cal([L("d1", "03/12/2026", "eC", "eD"), L("d2", "10/12/2026", "eA", "eB")])
const T0 = new Date(2026, 11, 20, 14, 32).getTime()
const contenu = (equipe: string, date: string) =>
  screen.getByRole("button", { name: new RegExp(`^${equipe}, \\S+ ${date}`) }).querySelector("[data-contenu]")!

describe("GrilleEnDirect", () => {
  it("attend le premier calendrier, puis l'affiche sans fondu", () => {
    const { rerender } = render(<GrilleEnDirect saison={PAGE} calendrier={null} maintenant={T0} />)
    expect(screen.getByText("La grille se remplira dès le premier calendrier valable.")).toBeTruthy()
    rerender(<GrilleEnDirect saison={PAGE} calendrier={C1} maintenant={T0} />)
    expect(screen.getByText("Meilleur calendrier trouvé, affiché à 14 h 32.")).toBeTruthy()
    expect(contenu("A", "03/12/2026").textContent).toBe("J")
    expect(contenu("A", "03/12/2026").className).not.toMatch(/animate-/)
  })

  it("n'affiche un nouveau calendrier qu'après cinq secondes, avec un fondu", () => {
    const { rerender } = render(<GrilleEnDirect saison={PAGE} calendrier={C1} maintenant={T0} />)
    rerender(<GrilleEnDirect saison={PAGE} calendrier={C2} maintenant={T0 + 4000} />)
    expect(contenu("A", "03/12/2026").textContent).toBe("J")
    rerender(<GrilleEnDirect saison={PAGE} calendrier={C2} maintenant={T0 + 5000} />)
    expect(contenu("A", "03/12/2026").textContent).toBe("")
    expect(contenu("A", "10/12/2026").className).toMatch(/motion-safe:animate-/)
  })

  it("figée, la grille ne bouge plus jusqu'à la reprise", async () => {
    const u = userEvent.setup()
    const { rerender } = render(<GrilleEnDirect saison={PAGE} calendrier={C1} maintenant={T0} />)
    await u.click(screen.getByRole("button", { name: "Figer la grille" }))
    // Le libellé dit ce que fera le prochain clic : pas d'aria-pressed en plus (il le contredirait).
    expect(screen.queryByRole("button", { name: "Figer la grille" })).toBeNull()
    expect(screen.getByRole("button", { name: "Reprendre l'affichage" }).hasAttribute("aria-pressed")).toBe(false)
    expect(screen.getByText("Figée à 14 h 32 ; le calcul continue.")).toBeTruthy()
    rerender(<GrilleEnDirect saison={PAGE} calendrier={C2} maintenant={T0 + 10_000} />)
    expect(contenu("A", "03/12/2026").textContent).toBe("J")
    await u.click(screen.getByRole("button", { name: "Reprendre l'affichage" }))
    expect(screen.getByRole("button", { name: "Figer la grille" })).toBeTruthy()
    act(() => rerender(<GrilleEnDirect saison={PAGE} calendrier={C2} maintenant={T0 + 11_000} />))
    expect(contenu("A", "03/12/2026").textContent).toBe("")
  })

  it("ne montre pas la phase provisoire", () => {
    render(<GrilleEnDirect saison={PAGE} calendrier={cal(C1.lignes, "provisoire")} maintenant={T0} />)
    expect(screen.getByText("La grille se remplira dès le premier calendrier valable.")).toBeTruthy()
  })
})
