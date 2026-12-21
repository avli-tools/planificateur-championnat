// Une grille lignes × colonnes dont chaque case passe d'un état au suivant à chaque clic,
// Entrée ou Espace (motif ARIA « grid », crochet partagé useGrilleClavier). Elle sert aux
// disponibilités (équipes × dates) et aux lieux (équipes × lieux).
import type { ReactNode } from "react"
import { CadreGrille, OMBRE_COLONNE, OMBRE_ENTETE } from "./cadre-grille"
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
    <CadreGrille aDesCases={lignes.length > 0 && colonnes.length > 0} hauteur="md:max-h-[32rem]">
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
                  {/* La troncature sur le span (sur la cellule, elle couperait l'ombre) ; 24 + p-2 = 28
                      (44 + p-2 = 48) : la largeur que vise CASE_VISIBLE. */}
                  <span className="block max-w-24 truncate sm:max-w-44">{l.nom}</span>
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
    </CadreGrille>
  )
}
