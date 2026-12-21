// Une grille lignes × colonnes dont chaque case passe d'un état au suivant à chaque clic,
// Entrée ou Espace (motif ARIA « grid », crochet partagé useGrilleClavier). Elle sert aux
// disponibilités (équipes × dates) et aux lieux (équipes × lieux).
import type { ReactNode } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { CASE_VISIBLE, useGrilleClavier } from "./grille-clavier"
import { modeEmploi, type EtatsGrille } from "./grille-etats-modele"

export type LigneGrille = { id: string; nom: string }
/** nom : lu dans l'étiquette de chaque case ; entete : ce que montre l'en-tête. */
export type ColonneGrille = { id: string; nom: string; entete: ReactNode }

export type GrilleEtatsProps = {
  id: string
  libelle: string
  /** Ce que sont les lignes et les colonnes ; le clavier et le cycle s'y ajoutent. */
  description: string
  enteteLignes: string
  lignes: LigneGrille[]
  colonnes: ColonneGrille[]
  etats: EtatsGrille
  valeur: (ligne: string, colonne: string) => string
  /** L'écran calcule l'état suivant à partir de la saison la plus récente (etatSuivant). */
  onActiver: (ligne: string, colonne: string) => void
}

export function GrilleEtats({ id, libelle, description, enteteLignes, lignes, colonnes, etats, valeur, onActiver }: GrilleEtatsProps) {
  const { ref: table, proprietes } = useGrilleClavier(lignes.length, colonnes.length)
  const parValeur = new Map(etats.map((e) => [e.valeur, e]))

  return (
    // Le cadre prend la largeur du tableau, au plus celle de la page : il défile alors.
    // Avec des cases, la vue n'est pas un arrêt de tabulation : la case tabulable de la grille
    // y suffit, et le défilement suit le focus (CASE_VISIBLE). Sans case, Base UI la rend
    // tabulable dès qu'elle déborde, pour lire les en-têtes au clavier.
    <ScrollArea
      className="w-fit max-w-full overflow-hidden rounded-lg border border-border"
      vue={{
        ...(lignes.length && colonnes.length ? { tabIndex: -1 } : {}),
        className: "md:max-h-[32rem] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      }}
      decor={OMBRE_DROITE}
    >
        <p id={`${id}-mode-emploi`} className="sr-only">{modeEmploi(description, etats)}</p>
        <table ref={table} role="grid" aria-label={libelle} aria-describedby={`${id}-mode-emploi`}
          aria-rowcount={lignes.length + 1} aria-colcount={colonnes.length + 1} className="border-collapse text-sm">
          <thead>
            <tr role="row">
              <th role="columnheader" scope="col" className={`sticky top-0 left-0 z-20 bg-muted p-2 text-left ${OMBRE_COLONNE}`}>{enteteLignes}</th>
              {colonnes.map((c) => (
                <th key={c.id} role="columnheader" scope="col" className={`sticky top-0 z-10 bg-muted p-1 font-medium ${OMBRE_ENTETE}`}>
                  <span className="block max-h-48 truncate whitespace-nowrap [writing-mode:vertical-rl] rotate-180" title={c.nom}>
                    {c.entete}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lignes.map((l, i) => (
              <tr key={l.id} role="row">
                <th role="rowheader" scope="row" className={`sticky left-0 z-10 bg-background p-2 text-left font-medium ${OMBRE_COLONNE}`} title={l.nom}>
                  {/* La troncature sur le span : sur la cellule, elle couperait l'ombre. */}
                  <span className="block max-w-28 truncate sm:max-w-48">{l.nom}</span>
                </th>
                {colonnes.map((c, j) => {
                  const etat = parValeur.get(valeur(l.id, c.id)) ?? etats[0]
                  return (
                    // h-8 : hauteur minimale ; la cellule suit la ligne, que l'en-tête de ligne peut agrandir.
                    <td key={c.id} role="gridcell" className="h-8 border border-border p-0">
                      <button
                        type="button"
                        {...proprietes(i, j)}
                        onClick={() => onActiver(l.id, c.id)}
                        data-etat={etat.valeur}
                        aria-label={`${l.nom}, ${c.nom} : ${etat.texte}`}
                        className={`flex size-full min-h-8 min-w-8 items-center justify-center text-xs font-bold ${CASE_VISIBLE} ${etat.classe}`}
                      >
                        {etat.contenu}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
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
const OMBRE_COLONNE =
  "after:pointer-events-none after:absolute after:inset-y-0 after:-right-2 after:w-2 after:bg-linear-to-r " +
  "after:from-avli-noir/20 after:to-transparent after:opacity-0 group-data-[overflow-x-start]/cadre:after:opacity-100"
const OMBRE_ENTETE =
  "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-2 after:h-2 after:bg-linear-to-b " +
  "after:from-avli-noir/20 after:to-transparent after:opacity-0 group-data-[overflow-y-start]/cadre:after:opacity-100"
