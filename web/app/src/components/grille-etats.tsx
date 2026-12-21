// Une grille lignes × colonnes dont chaque case passe d'un état au suivant à chaque clic,
// Entrée ou Espace (motif ARIA « grid », crochet partagé useGrilleClavier). Elle sert aux
// disponibilités (équipes × dates) et aux lieux (équipes × lieux).
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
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
  const { cadre, bords, mesurer } = useDebordement(table)

  return (
    // Le cadre prend la largeur du tableau, au plus celle de la page : il défile alors.
    <div className="relative w-fit max-w-full">
      <div ref={cadre} onScroll={mesurer} data-gauche={bords.gauche} data-droite={bords.droite} data-haut={bords.haut}
        className="group/cadre overflow-x-auto rounded-lg border border-border md:max-h-[32rem] md:overflow-auto">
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
                    <td key={c.id} role="gridcell" className="border border-border p-0">
                      <button
                        type="button"
                        {...proprietes(i, j)}
                        onClick={() => onActiver(l.id, c.id)}
                        data-etat={etat.valeur}
                        aria-label={`${l.nom}, ${c.nom} : ${etat.texte}`}
                        className={`flex size-8 items-center justify-center text-xs font-bold ${CASE_VISIBLE} ${etat.classe}`}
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
      </div>
      {/* Il reste des colonnes à droite : décoratif, l'information est aussi dans la barre de défilement. */}
      <div
        aria-hidden="true"
        data-ombre="droite"
        style={{ right: bords.barreVerticale + 1, top: 1, bottom: bords.barreHorizontale + 1 }}
        className={`pointer-events-none absolute w-6 rounded-r-lg bg-linear-to-l from-avli-noir/15 to-transparent motion-safe:transition-opacity ${
          bords.droite ? "opacity-100" : "opacity-0"
        }`}
      />
    </div>
  )
}

// Ombres des en-têtes fixes une fois défilé : le contenu passe dessous. Un dégradé sur un
// pseudo-élément, car Chrome ne dessine pas box-shadow sur une cellule en border-collapse.
const OMBRE_COLONNE =
  "after:pointer-events-none after:absolute after:inset-y-0 after:-right-2 after:w-2 after:bg-linear-to-r " +
  "after:from-avli-noir/20 after:to-transparent after:opacity-0 group-data-[gauche=true]/cadre:after:opacity-100"
const OMBRE_ENTETE =
  "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-2 after:h-2 after:bg-linear-to-b " +
  "after:from-avli-noir/20 after:to-transparent after:opacity-0 group-data-[haut=true]/cadre:after:opacity-100"

type Bords = { gauche: boolean; droite: boolean; haut: boolean; barreVerticale: number; barreHorizontale: number }
const AUCUN: Bords = { gauche: false, droite: false, haut: false, barreVerticale: 0, barreHorizontale: 0 }
const memes = (a: Bords, b: Bords) => (Object.keys(a) as (keyof Bords)[]).every((k) => a[k] === b[k])

/** Ce qui déborde du cadre, mesuré au défilement et quand le cadre ou le tableau change de taille. */
function useDebordement(table: RefObject<HTMLElement | null>) {
  const cadre = useRef<HTMLDivElement>(null)
  const [bords, setBords] = useState<Bords>(AUCUN)
  const mesurer = useCallback(() => {
    const c = cadre.current
    if (!c) return
    const bordure = 2 // 1 px de chaque côté
    const suivant: Bords = {
      gauche: c.scrollLeft > 0,
      droite: Math.ceil(c.scrollLeft + c.clientWidth) < c.scrollWidth,
      haut: c.scrollTop > 0,
      barreVerticale: Math.max(0, c.offsetWidth - c.clientWidth - bordure),
      barreHorizontale: Math.max(0, c.offsetHeight - c.clientHeight - bordure),
    }
    setBords((avant) => (memes(avant, suivant) ? avant : suivant))
  }, [])
  useLayoutEffect(() => {
    mesurer()
    if (typeof ResizeObserver === "undefined") return
    const observateur = new ResizeObserver(mesurer)
    if (cadre.current) observateur.observe(cadre.current)
    if (table.current) observateur.observe(table.current)
    return () => observateur.disconnect()
  }, [mesurer, table])
  return { cadre, bords, mesurer }
}
