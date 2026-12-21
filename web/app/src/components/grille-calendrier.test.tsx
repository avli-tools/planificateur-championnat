// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { casesCalendrier, cleMatch, type Planning, type RegleSituee } from "@/calcul/grille"
import { saisonVide, type Saison } from "@/lib/saison"
import { GrilleCalendrier } from "./grille-calendrier"
import { CASE_VISIBLE } from "./grille-clavier"

afterEach(cleanup)

const saison = (): Saison => ({
  ...saisonVide(),
  matchsParEquipe: 1,
  equipes: ["A", "B", "C", "D"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  dates: [
    { id: "d1", texte: "03/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d2", texte: "10/12/2026", lieu: "Remparts", matchs: 1, reserve: false },
  ],
  cases: { "eD|d1": "indisponible", "eA|d1": "joue" },
})
const P: Planning = {
  matchs: [{ date: "d1", equipes: ["eA", "eB"] }, { date: "d2", equipes: ["eC", "eD"] }],
  aides: { d1: "eC", d2: "eC" },
}

function monte(props: Partial<Parameters<typeof GrilleCalendrier>[0]> = {}, regles: RegleSituee[] = [], planning = P) {
  const s = props.saison ?? saison()
  const onActiver = vi.fn()
  const onEchap = vi.fn()
  const tout = {
    saison: s, cases: casesCalendrier(s, planning, regles), regles, mode: "correction" as const,
    choisies: new Set<string>(), fondu: false, onActiver, onEchap, ...props,
  }
  const r = render(<GrilleCalendrier {...tout} />)
  return { ...r, onActiver, onEchap, tout }
}
const caseDe = (equipe: string, date: string) => screen.getByRole("button", { name: new RegExp(`^${equipe}, \\S+ ${date}`) })

describe("GrilleCalendrier", () => {
  it("montre J, A et JA, avec l'étiquette complète", () => {
    const ja: Planning = { ...P, aides: { d1: "eA", d2: "eC" } }
    monte({}, [], ja)
    expect(caseDe("A", "03/12/2026").textContent).toContain("JA")
    expect(caseDe("C", "10/12/2026").textContent).toContain("JA")
    expect(caseDe("B", "03/12/2026").getAttribute("aria-label")).toBe("B, jeudi 03/12/2026, Cazard : joue contre A")
    expect(caseDe("A", "03/12/2026").getAttribute("aria-label")).toBe(
      "A, jeudi 03/12/2026, Cazard : joue contre B ; équipe aide ; doit jouer ce jour-là",
    )
  })

  it("ajoute à droite le plus petit écart entre deux matchs et entre deux mobilisations", () => {
    monte()
    const grille = screen.getByRole("grid")
    expect(grille.getAttribute("aria-colcount")).toBe("5")
    expect(screen.getByRole("columnheader", { name: "Plus petit écart entre deux matchs" })).toBeTruthy()
    expect(screen.getByRole("columnheader", { name: "Plus petit écart entre deux mobilisations (jeu ou aide)" })).toBeTruthy()
    // C aide le 3/12 et joue le 10/12 : un seul match, deux mobilisations à sept jours.
    const ligneC = screen.getByRole("rowheader", { name: "C" }).closest("tr")!
    const cellules = ligneC.querySelectorAll("[role=gridcell]")
    expect(cellules[2].textContent).toBe("–moins de deux soirs")
    expect(cellules[3].textContent).toBe("7 jours")
  })

  it("les flèches atteignent les colonnes d'écart, en lecture comme en correction", async () => {
    const u = userEvent.setup()
    monte({ mode: "lecture" })
    caseDe("C", "03/12/2026").focus()
    await u.keyboard("{End}")
    expect(document.activeElement?.textContent).toBe("7 jours")
    await u.keyboard("{ArrowLeft}{ArrowLeft}")
    expect(document.activeElement).toBe(caseDe("C", "10/12/2026"))
  })

  it("sans aide, une seule colonne d'écart", () => {
    monte({ saison: { ...saison(), avecAide: false } })
    expect(screen.getByRole("grid").getAttribute("aria-colcount")).toBe("4")
    expect(screen.queryByRole("columnheader", { name: /mobilisations/ })).toBeNull()
  })

  it("une légende explique les lettres, sans l'aide pour une ligue sans aide", () => {
    monte()
    expect(screen.getByText(/joue \(J\)/)).toBeTruthy()
    expect(screen.getByText(/équipe aide \(A\)/)).toBeTruthy()
    cleanup()
    monte({ saison: { ...saison(), avecAide: false } })
    expect(screen.queryByText(/équipe aide \(A\)/)).toBeNull()
  })

  it("le lieu est dans l'en-tête de colonne", () => {
    monte()
    expect(screen.getByRole("columnheader", { name: /10\/12\/2026.*Remparts/ })).toBeTruthy()
  })

  it("en correction : clic, Entrée et Échap", async () => {
    const u = userEvent.setup()
    const { onActiver, onEchap } = monte()
    await u.click(caseDe("A", "03/12/2026"))
    expect(onActiver).toHaveBeenLastCalledWith("eA", "d1")
    act(() => caseDe("C", "10/12/2026").focus())
    await u.keyboard("{Enter}")
    expect(onActiver).toHaveBeenLastCalledWith("eC", "d2")
    await u.keyboard("{Escape}")
    expect(onEchap).toHaveBeenCalled()
  })

  it("en lecture : rien ne s'active, les cases le disent", async () => {
    const u = userEvent.setup()
    const { onActiver } = monte({ mode: "lecture" })
    const c = caseDe("A", "03/12/2026")
    expect(c.getAttribute("aria-disabled")).toBe("true")
    expect(c.getAttribute("aria-pressed")).toBeNull()
    await u.click(c)
    expect(onActiver).not.toHaveBeenCalled()
  })

  it("les cases choisies sont pressées et le disent", () => {
    monte({ choisies: new Set(["eA|d1", "eB|d1"]) })
    expect(caseDe("A", "03/12/2026").getAttribute("aria-pressed")).toBe("true")
    expect(caseDe("A", "03/12/2026").getAttribute("aria-label")).toMatch(/; choisi$/)
    expect(caseDe("C", "03/12/2026").getAttribute("aria-pressed")).toBe("false")
  })

  it("garde le focus quand le calendrier change, et ne fond que le contenu", () => {
    const { rerender, tout } = monte({ fondu: true })
    const bouton = caseDe("B", "03/12/2026")
    act(() => bouton.focus())
    const contenuAvant = bouton.querySelector("[data-contenu]")
    const autre: Planning = { matchs: [{ date: "d1", equipes: ["eC", "eD"] }, { date: "d2", equipes: ["eA", "eB"] }], aides: { d1: "eB", d2: "eC" } }
    rerender(<GrilleCalendrier {...tout} cases={casesCalendrier(tout.saison, autre, [])} />)
    expect(document.activeElement).toBe(bouton)
    const contenuApres = bouton.querySelector("[data-contenu]")
    expect(contenuApres).not.toBe(contenuAvant)
    expect(contenuApres?.className).toMatch(/motion-safe:animate-/)
  })

  it("au passage du fondu à vrai, seules les cases changées fondent", () => {
    const { rerender, tout } = monte({ fondu: false })
    const autre: Planning = { ...P, aides: { d1: "eC", d2: "eA" } }
    rerender(<GrilleCalendrier {...tout} fondu cases={casesCalendrier(tout.saison, autre, [])} />)
    expect(caseDe("B", "03/12/2026").querySelector("[data-contenu]")?.className).not.toMatch(/animate-/)
    expect(caseDe("A", "10/12/2026").querySelector("[data-contenu]")?.className).toMatch(/animate-/)
  })

  it("la ligne de la case active suit le calendrier affiché", () => {
    const { rerender, tout } = monte()
    act(() => caseDe("A", "03/12/2026").focus())
    expect(screen.getByTestId("case-active").textContent).toMatch(/joue contre B/)
    const autre: Planning = { matchs: [{ date: "d2", equipes: ["eA", "eB"] }, { date: "d1", equipes: ["eC", "eD"] }], aides: {} }
    rerender(<GrilleCalendrier {...tout} cases={casesCalendrier(tout.saison, autre, [])} />)
    expect(screen.getByTestId("case-active").textContent).toMatch(/: libre/)
  })

  it("une case qui se vide change sans fondu", () => {
    const { rerender, tout } = monte({ fondu: true })
    const autre: Planning = { matchs: [{ date: "d2", equipes: ["eA", "eB"] }, { date: "d1", equipes: ["eC", "eD"] }], aides: {} }
    rerender(<GrilleCalendrier {...tout} cases={casesCalendrier(tout.saison, autre, [])} />)
    expect(caseDe("A", "03/12/2026").querySelector("[data-contenu]")?.className).not.toMatch(/animate-/)
  })

  it("sans équipe aide, le mode d'emploi n'en parle pas", () => {
    monte({ saison: { ...saison(), avecAide: false } })
    expect(document.getElementById("calendrier-mode-emploi")?.textContent).not.toMatch(/aide/)
  })

  it("pas de fondu quand il est coupé", () => {
    monte({ fondu: false })
    expect(caseDe("A", "03/12/2026").querySelector("[data-contenu]")?.className).not.toMatch(/animate-/)
  })

  it("relie les règles cassées aux cases et aux en-têtes", () => {
    const regles = [
      { message: "A joue trop", equipes: ["eA"], dates: ["d1"] },
      { message: "B joue 0 match", equipes: ["eB"], dates: [] },
      { message: "10/12 : 2 matchs", equipes: [], dates: ["d2"] },
    ]
    monte({ idRegle: (i: number) => `regle-${i}` }, regles)
    expect(caseDe("A", "03/12/2026").getAttribute("aria-describedby")).toBe("regle-0")
    expect(caseDe("A", "03/12/2026").textContent).toContain("!")
    expect(screen.getByRole("rowheader", { name: /B/ }).getAttribute("aria-describedby")).toBe("regle-1")
    expect(screen.getByRole("columnheader", { name: /10\/12\/2026/ }).getAttribute("aria-describedby")).toBe("regle-2")
  })

  it("la ligne sous la grille reprend la case active", () => {
    monte()
    fireEvent.focus(caseDe("B", "03/12/2026"))
    expect(screen.getByTestId("case-active").textContent).toBe("B, jeudi 03/12/2026, Cazard : joue contre A")
  })

  it("marque les matchs bonus d'un +", () => {
    const s = saison()
    monte({ cases: casesCalendrier(s, P, [], new Set([cleMatch(P.matchs[1])])) })
    expect(caseDe("C", "10/12/2026").textContent).toContain("+")
  })

  it("expose aller(i, j) pour « Voir dans la grille »", () => {
    let aller: ((i: number, j: number) => void) | null = null
    monte({ exposerAller: (f) => { aller = f } })
    act(() => aller?.(2, 1))
    expect(document.activeElement).toBe(caseDe("C", "10/12/2026"))
  })
})

describe("GrilleCalendrier dans la zone défilante", () => {
  it("la colonne des équipes ne dépasse pas la marge de défilement des cases (CASE_VISIBLE)", () => {
    monte()
    expect(screen.getAllByRole("rowheader")[0].querySelector("span")?.className.split(" ")).toEqual(
      expect.arrayContaining(["max-w-24", "sm:max-w-44"])
    )
    expect(CASE_VISIBLE).toContain("scroll-ml-28")
    expect(CASE_VISIBLE).toContain("sm:scroll-ml-48")
  })

  it("le cadre prend la largeur du tableau ; la vue n'est pas un arrêt de tabulation", () => {
    monte()
    const grille = screen.getByRole("grid")
    const racine = grille.closest("[data-slot=scroll-area]") as HTMLElement
    expect(racine.className.split(" ")).toEqual(expect.arrayContaining(["w-fit", "max-w-full"]))
    expect(grille.closest("[data-slot=scroll-area-viewport]")?.getAttribute("tabindex")).toBe("-1")
    expect(grille.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
  })

  it("les en-têtes collants portent l'ombre qui apparaît une fois défilé", () => {
    monte()
    const [coin, ...dates] = screen.getAllByRole("columnheader")
    expect(coin.className).toContain("group-data-[overflow-x-start]/cadre:after:opacity-100")
    expect(dates[0].className).toContain("group-data-[overflow-y-start]/cadre:after:opacity-100")
    expect(screen.getAllByRole("rowheader")[0].className).toContain("group-data-[overflow-x-start]/cadre:after:opacity-100")
    expect(document.querySelector("[data-ombre=droite]")?.getAttribute("aria-hidden")).toBe("true")
  })
})
