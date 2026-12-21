// Le cycle des états d'une GrilleEtats et son mode d'emploi : fonctions pures, à part
// du composant pour que le rafraîchissement à chaud de Vite le garde.
import type { ReactNode } from "react"

/** Le premier état est celui d'une case vide ; le dernier ramène au premier. */
export type EtatGrille = { valeur: string; texte: string; contenu: ReactNode; classe: string }
/** Au moins deux états : sinon la case ne change jamais. */
export type EtatsGrille = readonly [EtatGrille, EtatGrille, ...EtatGrille[]]

export function etatSuivant(etats: EtatsGrille, valeur: string): string {
  const i = Math.max(0, etats.findIndex((e) => e.valeur === valeur)) // inconnue : comme une case vide
  return etats[(i + 1) % etats.length].valeur
}

/** La description de la grille, puis le clavier (useGrilleClavier) et l'ordre du cycle. */
export function modeEmploi(description: string, etats: EtatsGrille): string {
  return (
    `${description} Les flèches déplacent d'une case, Début et Fin vont au bout de la ligne, Page précédente et ` +
    "Page suivante au bout de la colonne, Ctrl+Début et Ctrl+Fin à la première et à la dernière case. Entrée ou " +
    `Espace change l'état : ${etats.map((e) => e.texte).join(", ")}.`
  )
}
