// Le cadre commun des grilles (disponibilités, lieux, calendrier) : une zone défilante de
// Base UI à la largeur du tableau, au plus celle de la page, avec des ombres aux bords qui
// débordent. Les en-têtes collants posent eux-mêmes OMBRE_COLONNE et OMBRE_ENTETE.
import type { ReactNode } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"

type CadreGrilleProps = {
  children: ReactNode
  /** Avec des cases, la vue n'est pas un arrêt de tabulation : la case tabulable de la grille
   *  y suffit, et le défilement suit le focus (CASE_VISIBLE). Sans case, Base UI la rend
   *  tabulable dès qu'elle déborde, pour lire les en-têtes au clavier. */
  aDesCases: boolean
  /** Hauteur maximale à partir de md, par exemple « md:max-h-[32rem] ». */
  hauteur: string
}

export function CadreGrille({ children, aDesCases, hauteur }: CadreGrilleProps) {
  return (
    <ScrollArea
      className="w-fit max-w-full overflow-hidden rounded-lg border border-border"
      vue={{
        ...(aDesCases ? { tabIndex: -1 } : {}),
        className: `${hauteur} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring`,
      }}
      decor={OMBRE_DROITE}
    >
      {children}
    </ScrollArea>
  )
}

// Il reste des colonnes à droite : décoratif, l'information est aussi dans la barre de défilement.
const OMBRE_DROITE = (
  <div
    aria-hidden="true"
    data-ombre="droite"
    className={
      "pointer-events-none absolute top-0 right-0 bottom-0 w-6 bg-linear-to-l from-avli-noir/15 to-transparent " +
      "opacity-0 motion-safe:transition-opacity group-data-[overflow-x-end]/cadre:opacity-100 " +
      "group-data-[has-overflow-x]/cadre:bottom-6 group-data-[has-overflow-y]/cadre:right-6"
    }
  />
)

// Ombres des en-têtes fixes une fois défilé : le contenu passe dessous. Un dégradé sur un
// pseudo-élément, car Chrome ne dessine pas box-shadow sur une cellule en border-collapse.
// Pas de « truncate » sur une cellule qui les porte : il couperait l'ombre (le mettre sur un span).
export const OMBRE_COLONNE =
  "after:pointer-events-none after:absolute after:inset-y-0 after:-right-2 after:w-2 after:bg-linear-to-r " +
  "after:from-avli-noir/20 after:to-transparent after:opacity-0 group-data-[overflow-x-start]/cadre:after:opacity-100"
export const OMBRE_ENTETE =
  "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-2 after:h-2 after:bg-linear-to-b " +
  "after:from-avli-noir/20 after:to-transparent after:opacity-0 group-data-[overflow-y-start]/cadre:after:opacity-100"
