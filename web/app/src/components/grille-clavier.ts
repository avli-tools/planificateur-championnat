import { useRef, useState, type KeyboardEvent } from "react"

/** Marges de défilement égales aux en-têtes collants : une case focalisée n'est jamais
 *  cachée dessous (WCAG 2.4.11). À poser sur l'élément qui reçoit le focus. */
export const CASE_VISIBLE = "scroll-mt-28 scroll-ml-28 sm:scroll-ml-48"

/** Le motif ARIA « grid » partagé par les grilles des contraintes et du calendrier
 *  (ADR 004) : une seule case dans l'ordre de tabulation ; les flèches, Début et Fin
 *  déplacent ; Page précédente et suivante vont au bout de la colonne ; Ctrl+Début et
 *  Ctrl+Fin à la première et à la dernière case. Les cases portent `data-case="i-j"`. */
export function useGrilleClavier<T extends HTMLElement = HTMLTableElement>(lignes: number, colonnes: number) {
  const [brut, setFocus] = useState<[number, number]>([0, 0])
  // Borné à chaque rendu : une ligne ou une colonne retirée ne laisse pas la grille sans case atteignable.
  const focus: [number, number] = [
    Math.min(brut[0], Math.max(0, lignes - 1)),
    Math.min(brut[1], Math.max(0, colonnes - 1)),
  ]
  const ref = useRef<T>(null)

  const aller = (i: number, j: number) => {
    const ii = Math.max(0, Math.min(lignes - 1, i))
    const jj = Math.max(0, Math.min(colonnes - 1, j))
    setFocus([ii, jj])
    ref.current?.querySelector<HTMLElement>(`[data-case="${ii}-${jj}"]`)?.focus()
  }

  const clavier = (e: KeyboardEvent, i: number, j: number) => {
    const deplacement: Record<string, [number, number]> = {
      ArrowUp: [i - 1, j], ArrowDown: [i + 1, j], ArrowLeft: [i, j - 1], ArrowRight: [i, j + 1],
      Home: e.ctrlKey ? [0, 0] : [i, 0],
      End: e.ctrlKey ? [lignes - 1, colonnes - 1] : [i, colonnes - 1],
      PageUp: [0, j], PageDown: [lignes - 1, j],
    }
    const cible = deplacement[e.key]
    if (cible) {
      e.preventDefault()
      aller(...cible)
    }
  }

  /** Les propriétés de la case focalisable (i, j). */
  const proprietes = (i: number, j: number) => ({
    "data-case": `${i}-${j}`,
    tabIndex: focus[0] === i && focus[1] === j ? 0 : -1,
    onFocus: () => setFocus([i, j]),
    onKeyDown: (e: KeyboardEvent) => clavier(e, i, j),
  })

  return { ref, focus, aller, proprietes }
}
