// @vitest-environment happy-dom
// La grille à états partagée par les disponibilités et les lieux (21 décembre 2026).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { GrilleEtats } from "./grille-etats"
import { etatSuivant, modeEmploi, type EtatsGrille } from "./grille-etats-modele"

afterEach(cleanup)

const ETATS: EtatsGrille = [
  { valeur: "", texte: "rien", contenu: null, classe: "bg-background" },
  { valeur: "x", texte: "croix", contenu: "X", classe: "bg-avli-gris" },
  { valeur: "o", texte: "rond", contenu: "O", classe: "bg-avli-cyan" },
]

describe("etatSuivant", () => {
  it("passe à l'état suivant, puis revient au premier", () => {
    expect(etatSuivant(ETATS, "")).toBe("x")
    expect(etatSuivant(ETATS, "x")).toBe("o")
    expect(etatSuivant(ETATS, "o")).toBe("")
  })
  it("une valeur inconnue repart du premier état", () => {
    expect(etatSuivant(ETATS, "?")).toBe("x")
  })
})

describe("modeEmploi", () => {
  it("ajoute le clavier et l'ordre du cycle à la description", () => {
    const texte = modeEmploi("Une ligne par essai.", ETATS)
    expect(texte.startsWith("Une ligne par essai. Les flèches déplacent d'une case")).toBe(true)
    expect(texte).toContain("Ctrl+Début et Ctrl+Fin")
    expect(texte.endsWith("Entrée ou Espace change l'état : rien, croix, rond.")).toBe(true)
  })
})

function Banc({ depart = {} as Record<string, string> }) {
  const [v, setV] = useState(depart)
  return (
    <GrilleEtats
      id="essai"
      libelle="Grille d'essai"
      description="Une ligne par essai."
      enteteLignes="Essai"
      lignes={[{ id: "l1", nom: "Un" }, { id: "l2", nom: "Deux" }]}
      colonnes={[{ id: "c1", nom: "Gauche", entete: "G" }, { id: "c2", nom: "Droite", entete: "D" }]}
      etats={ETATS}
      valeur={(l, c) => v[`${l}|${c}`] ?? ""}
      onActiver={(l, c) => setV((x) => ({ ...x, [`${l}|${c}`]: etatSuivant(ETATS, x[`${l}|${c}`] ?? "") }))}
    />
  )
}

describe("GrilleEtats", () => {
  it("est une grille nommée, décrite par son mode d'emploi", () => {
    render(<Banc />)
    const grille = screen.getByRole("grid", { name: "Grille d'essai" })
    const decrit = document.getElementById(grille.getAttribute("aria-describedby") ?? "")
    expect(decrit?.textContent).toBe(modeEmploi("Une ligne par essai.", ETATS))
    expect(grille.getAttribute("aria-rowcount")).toBe("3")
    expect(grille.getAttribute("aria-colcount")).toBe("3")
  })

  it("nomme chaque case par sa ligne, sa colonne et son état", () => {
    render(<Banc depart={{ "l2|c1": "o" }} />)
    expect(screen.getByRole("button", { name: "Un, Gauche : rien" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Deux, Gauche : rond" }).textContent).toBe("O")
  })

  it("un clic fait tourner le cycle et revient au début", async () => {
    const u = userEvent.setup()
    render(<Banc />)
    await u.click(screen.getByRole("button", { name: "Un, Droite : rien" }))
    expect(screen.getByRole("button", { name: "Un, Droite : croix" }).className).toContain("bg-avli-gris")
    await u.click(screen.getByRole("button", { name: "Un, Droite : croix" }))
    await u.click(screen.getByRole("button", { name: "Un, Droite : rond" }))
    expect(screen.getByRole("button", { name: "Un, Droite : rien" })).toBeTruthy()
  })

  it("une seule case tabulable ; les flèches déplacent ; Espace change l'état", async () => {
    const u = userEvent.setup()
    render(<Banc />)
    const grille = screen.getByRole("grid")
    expect([...grille.querySelectorAll("button")].filter((b) => b.tabIndex === 0)).toHaveLength(1)
    act(() => screen.getByRole("button", { name: "Un, Gauche : rien" }).focus())
    await u.keyboard("{ArrowDown}{ArrowRight} ")
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Deux, Droite : croix")
  })

  it("la case porte les classes qui lui font remplir sa cellule, même agrandie par l'en-tête de ligne", () => {
    // jsdom ne calcule pas la mise en page : la hauteur réelle se vérifie dans le navigateur.
    render(<Banc />)
    const bouton = screen.getByRole("button", { name: "Un, Gauche : rien" })
    expect(bouton.className.split(" ")).toEqual(expect.arrayContaining(["size-full", "min-h-8", "min-w-8"]))
    expect(bouton.closest("td")?.className.split(" ")).toContain("h-8")
  })

  it("affiche l'en-tête des lignes et ceux des colonnes", () => {
    render(<Banc />)
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Essai", "G", "D"])
  })
})

describe("cadre ajusté au tableau : zone défilante de Base UI", () => {
  // La zone qui défile (viewport de Base UI) et l'élément racine qui porte les attributs.
  const zone = () => screen.getByRole("grid").closest("[data-slot=scroll-area-viewport]") as HTMLElement
  const racine = () => screen.getByRole("grid").closest("[data-slot=scroll-area]") as HTMLElement
  const dimensions = (el: HTMLElement, d: Record<string, number>) => {
    for (const [cle, valeur] of Object.entries(d)) Object.defineProperty(el, cle, { configurable: true, value: valeur })
  }

  it("le cadre prend la largeur du tableau, au plus celle de la page", () => {
    render(<Banc />)
    expect(racine().className.split(" ")).toEqual(expect.arrayContaining(["w-fit", "max-w-full"]))
  })

  it("la zone n'est pas un arrêt de tabulation : la grille a déjà sa case tabulable", () => {
    render(<Banc />)
    expect(zone().getAttribute("tabindex")).toBe("-1")
    expect(screen.getByRole("button", { name: "Un, Gauche : rien" }).getAttribute("tabindex")).toBe("0")
  })

  it("sans case, la vue qui déborde reste tabulable, pour lire les en-têtes au clavier", () => {
    render(<GrilleEtats id="g" libelle="Vide" description="" enteteLignes="Essai" lignes={[]} colonnes={[{ id: "c1", nom: "Gauche", entete: "G" }]} etats={ETATS} valeur={() => ""} onActiver={() => {}} />)
    const v = zone()
    dimensions(v, { scrollWidth: 800, clientWidth: 300, offsetWidth: 300, scrollLeft: 0, scrollHeight: 100, clientHeight: 100, offsetHeight: 100, scrollTop: 0 })
    fireEvent.scroll(v)
    expect(v.getAttribute("tabindex")).toBe("0")
  })

  it("un coin sépare les deux barres quand la grille déborde dans les deux sens", () => {
    render(<Banc />)
    const v = zone()
    dimensions(v, { scrollWidth: 800, clientWidth: 300, offsetWidth: 300, scrollLeft: 0, scrollHeight: 900, clientHeight: 300, offsetHeight: 300, scrollTop: 0 })
    fireEvent.scroll(v)
    expect(racine().hasAttribute("data-has-overflow-x")).toBe(true)
    expect(racine().hasAttribute("data-has-overflow-y")).toBe(true)
    expect(racine().querySelector("[data-slot=scroll-area-corner]")).not.toBeNull()
  })

  it("les ombres suivent ce qui déborde, d'après les attributs de Base UI", () => {
    render(<Banc />)
    const v = zone()
    dimensions(v, { scrollWidth: 800, clientWidth: 300, offsetWidth: 300, scrollLeft: 0, scrollHeight: 200, clientHeight: 200, offsetHeight: 200, scrollTop: 0 })
    fireEvent.scroll(v)
    expect(racine().hasAttribute("data-overflow-x-end")).toBe(true)
    expect(racine().hasAttribute("data-overflow-x-start")).toBe(false)
    const ombre = document.querySelector("[data-ombre=droite]") as HTMLElement
    expect(ombre.getAttribute("aria-hidden")).toBe("true")
    expect(ombre.className).toContain("group-data-[overflow-x-end]/cadre:opacity-100")

    dimensions(v, { scrollLeft: 500 })
    fireEvent.scroll(v)
    expect(racine().hasAttribute("data-overflow-x-end")).toBe(false)
    expect(racine().hasAttribute("data-overflow-x-start")).toBe(true)
  })
})
