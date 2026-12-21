// La grille du calendrier (ADR 004, section 2) : une ligne par équipe, une colonne par
// date. Le bouton de chaque case garde une clé stable (le focus ne se perd jamais) ;
// seul son contenu, qui porte le fond et les lettres, est remonté et fond quand il change.
import { Lock } from "lucide-react"
import { memo, useEffect, useMemo, useState } from "react"
import { ecartsMinimaux, etiquetteCase, type CaseCalendrier, type RegleSituee } from "@/calcul/grille"
import { aideEffective, jourSemaine, type Saison } from "@/lib/saison"
import { CadreGrille, OMBRE_COLONNE, OMBRE_ENTETE } from "./cadre-grille"
import { CASE_VISIBLE, useGrilleClavier } from "./grille-clavier"

export type GrilleCalendrierProps = {
  saison: Saison
  cases: Map<string, CaseCalendrier>
  regles: RegleSituee[]
  mode: "lecture" | "correction"
  choisies: Set<string> // clés `equipe|date` des cases du choix en cours
  fondu: boolean
  onActiver?: (equipe: string, date: string) => void
  onEchap?: () => void
  idRegle?: (i: number) => string // id de la règle dans la liste, pour aria-describedby
  exposerAller?: (aller: (i: number, j: number) => void) => void // pour « Voir dans la grille »
}

const FOND: Record<CaseCalendrier["lettres"], string> = {
  "": "",
  J: "bg-avli-cyan",
  J2: "bg-avli-cyan",
  A: "bg-avli-jaune",
  JA: "bg-[linear-gradient(90deg,var(--color-avli-cyan)_50%,var(--color-avli-jaune)_50%)]",
}
const ENTETE_ECART = {
  matchs: "Plus petit écart entre deux matchs",
  mobilisations: "Plus petit écart entre deux mobilisations (jeu ou aide)",
}
// Les rayures se raccordent d'une case à l'autre : à 45°, leur phase dépend de la distance
// au coin bas-gauche de la case. Les cases se suivent tous les 40 px (39 px et une bordure,
// CASE_TAILLE) et les rayures se répètent tous les 8 px à l'horizontale (8/√2 = 5,657 px
// le long du dégradé) : 40 en est un multiple, et un pas entier les dessine toutes pareilles.
// La bande sous J et A part du bas de la case, comme les hachures pleines : elle suit aussi.
// Classes écrites en entier : Tailwind ne voit pas celles qu'on assemble.
const HACHURES_FONCEES =
  "bg-[repeating-linear-gradient(45deg,var(--color-avli-gris)_0_2.8284px,transparent_2.8284px_5.6569px)]"
// 3,4:1 sur blanc : au-dessus des 3:1 de WCAG 1.4.11 pour une case vide indisponible.
const HACHURES_CLAIRES = "bg-[repeating-linear-gradient(45deg,#858b97_0_2.8284px,transparent_2.8284px_5.6569px)]"
/** 39 px et une bordure de 1 px : le pas de 40 px dont dépend le raccord des rayures. */
const CASE_TAILLE = "size-[39px]"

function Legende({ avecAide }: { avecAide: boolean }) {
  const pastille = "inline-block size-4 rounded-sm border border-border align-middle"
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Légende de la grille">
      <li><span className={`${pastille} bg-avli-cyan`} aria-hidden /> joue (J), deux matchs (J2), match bonus (+)</li>
      {avecAide && <li><span className={`${pastille} bg-avli-jaune`} aria-hidden /> équipe aide (A), joue et aide (JA)</li>}
      <li><span className={`${pastille} ${HACHURES_FONCEES}`} aria-hidden /> indisponible (bande hachurée)</li>
      <li>
        <span className={`${pastille} relative`} aria-hidden>
          <span className="absolute top-0 right-0 border-t-[7px] border-l-[7px] border-t-avli-noir border-l-transparent" />
        </span>{" "}
        doit jouer ce jour-là (coin noir ; dans l'onglet Contraintes, c'est le J)
      </li>
      <li><Lock className="inline size-3.5 align-middle" aria-hidden /> fixé</li>
      <li><span className="font-bold">!</span> règle cassée (bordure en tirets)</li>
    </ul>
  )
}

function Contenu({ c, choisie, fondu }: { c: CaseCalendrier; choisie: boolean; fondu: boolean }) {
  // Figé au montage : seules les cases remontées (contenu changé) fondent, pas celles
  // qui reçoivent la classe au passage de « fondu » à vrai (ADR 004, section 3).
  const [anime] = useState(fondu && c.lettres !== "") // une case qui se vide change sans transition
  const vide = c.lettres === ""
  const fond = choisie ? "bg-avli-noir text-white" : vide && c.indisponible ? HACHURES_CLAIRES : FOND[c.lettres]
  return (
    <span
      data-contenu
      aria-hidden
      className={`absolute inset-0 flex items-center justify-center text-xs font-bold ${fond} ${
        anime ? "motion-safe:animate-[apparition_600ms_ease-out]" : ""
      }`}
    >
      {c.lettres}
      {c.bonus && "+"}
      {c.indisponible && !vide && <span className={`absolute inset-x-0 bottom-0 h-1.5 ${HACHURES_FONCEES}`} />}
      {c.doitJouer && (
        <span
          className={`absolute top-0 right-0 border-t-[8px] border-l-[8px] border-l-transparent ${
            choisie ? "border-t-white" : "border-t-avli-noir"
          }`}
        />
      )}
      {c.fixe && <Lock className="absolute bottom-0.5 left-0.5 size-2.5" />}
      {c.regles.length > 0 && (
        <>
          <span className="absolute top-0 left-0.5 text-[10px] leading-none">!</span>
          <span className={`absolute inset-0.5 border-2 border-dashed ${choisie ? "border-white" : "border-avli-noir"}`} />
        </>
      )}
    </span>
  )
}

function Grille({
  saison: s, cases, regles, mode, choisies, fondu, onActiver, onEchap, idRegle, exposerAller,
}: GrilleCalendrierProps) {
  // À droite des dates, le plus petit écart entre deux matchs, et entre deux mobilisations
  // (jeu ou aide) dans une ligue avec aide. Ces cases sont dans la grille clavier.
  const colonnesEcart = aideEffective(s)
    ? (["matchs", "mobilisations"] as const)
    : (["matchs"] as const)
  const ecarts = useMemo(() => ecartsMinimaux(s, cases), [s, cases])
  const { ref, aller, proprietes } = useGrilleClavier<HTMLTableElement>(
    s.equipes.length,
    s.dates.length + colonnesEcart.length,
  )
  useEffect(() => {
    exposerAller?.(aller)
  })
  // La clé de la case active : son étiquette est recalculée à chaque rendu.
  const [active, setActive] = useState("")
  const caseActive = active ? cases.get(active) : undefined
  const decrites = (indices: number[]) => (idRegle && indices.length ? indices.map(idRegle).join(" ") : undefined)
  const parEquipe = (id: string) => regles.flatMap((r, i) => (r.equipes.includes(id) && !r.dates.length ? [i] : []))
  const parDate = (id: string) => regles.flatMap((r, i) => (r.dates.includes(id) && !r.equipes.length ? [i] : []))
  const lecture = mode === "lecture"

  return (
    <div className="space-y-2">
      <Legende avecAide={aideEffective(s)} />
      <CadreGrille aDesCases={s.equipes.length > 0 && (cases.size > 0 || colonnesEcart.length > 0)} hauteur="md:max-h-[36rem]">
        <p id="calendrier-mode-emploi" className="sr-only">
          Une ligne par équipe, une colonne par date. Les flèches déplacent d'une case, Début et Fin vont au bout de la
          ligne, Page précédente et Page suivante au bout de la colonne. Les dernières colonnes donnent, pour chaque
          équipe, le plus petit écart en jours entre deux soirs où elle est mobilisée.
          {lecture
            ? " La grille se met à jour pendant le calcul."
            : aideEffective(s)
              ? " Entrée choisit un match ou une équipe aide, puis une autre case le déplace, l'échange ou le change ; Échap annule."
              : " Entrée choisit un match, puis une autre case le déplace ou l'échange ; Échap annule."}
        </p>
        <table ref={ref} role="grid" aria-label="Calendrier par équipe" aria-describedby="calendrier-mode-emploi"
          aria-readonly={lecture || undefined} aria-rowcount={s.equipes.length + 1} aria-colcount={s.dates.length + 1 + colonnesEcart.length}
          className="border-collapse text-sm">
          <thead>
            <tr role="row">
              <th role="columnheader" scope="col" className={`sticky top-0 left-0 z-20 bg-muted p-2 text-left ${OMBRE_COLONNE}`}>Équipe</th>
              {s.dates.map((d) => {
                const r = parDate(d.id)
                return (
                  <th key={d.id} role="columnheader" scope="col" title={d.lieu} aria-describedby={decrites(r)}
                    className={`sticky top-0 z-10 bg-muted p-1 font-medium ${OMBRE_ENTETE}`}>
                    <span className="block whitespace-nowrap [writing-mode:vertical-rl] rotate-180">
                      <span className="sr-only">{jourSemaine(d.texte)} </span>
                      {d.texte}
                      <span className="sr-only">, {d.lieu}</span>
                      {r.length > 0 && <span aria-hidden> !</span>}
                    </span>
                  </th>
                )
              })}
              {colonnesEcart.map((k) => (
                <th key={k} role="columnheader" scope="col"
                  className={`sticky top-0 z-10 w-28 bg-muted p-2 text-left align-bottom text-xs font-medium ${OMBRE_ENTETE}`}>
                  {ENTETE_ECART[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.equipes.map((e, i) => {
              const r = parEquipe(e.id)
              return (
                <tr key={e.id} role="row">
                  <th role="rowheader" scope="row" title={e.nom} aria-describedby={decrites(r)}
                    className={`sticky left-0 z-10 bg-background p-2 text-left font-medium ${OMBRE_COLONNE}`}>
                    {/* La troncature sur le span : sur la cellule, elle couperait l'ombre. */}
                    {/* 24 + p-2 = 28 (44 + p-2 = 48) : la largeur que vise CASE_VISIBLE. Le « ! »
                        reste visible même quand le nom est tronqué. */}
                    <span className="flex max-w-24 sm:max-w-44">
                      <span className="truncate">{e.nom}</span>
                      {r.length > 0 && <span aria-hidden className="shrink-0">&nbsp;!</span>}
                    </span>
                  </th>
                  {s.dates.map((d, j) => {
                    const cle = `${e.id}|${d.id}`
                    const c = cases.get(cle)
                    if (!c) return <td key={d.id} role="gridcell" className="border border-border" />
                    const choisie = choisies.has(cle)
                    const etiquette = etiquetteCase(s, c, choisie)
                    const p = proprietes(i, j)
                    return (
                      <td key={d.id} role="gridcell" className="border border-border p-0">
                        <button
                          type="button"
                          {...p}
                          onFocus={() => { p.onFocus(); setActive(`${c.equipe}|${c.date}`) }}
                          onMouseEnter={() => setActive(`${c.equipe}|${c.date}`)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Escape") onEchap?.()
                            else p.onKeyDown(ev)
                          }}
                          onClick={() => { if (!lecture) onActiver?.(e.id, d.id) }}
                          aria-label={etiquette}
                          aria-disabled={lecture || undefined}
                          aria-pressed={lecture ? undefined : choisie}
                          aria-describedby={decrites(c.regles)}
                          className={`relative block ${CASE_TAILLE} ${CASE_VISIBLE} ${lecture ? "cursor-default" : "hover:brightness-95"}`}
                        >
                          <Contenu key={`${c.lettres}|${c.bonus}|${c.regles.length}|${choisie}`} c={c} choisie={choisie} fondu={fondu} />
                        </button>
                      </td>
                    )
                  })}
                  {colonnesEcart.map((k, n) => {
                    const v = ecarts.get(e.id)?.[k] ?? null
                    const p = proprietes(i, s.dates.length + n)
                    return (
                      <td key={k} role="gridcell" {...p}
                        onKeyDown={(ev) => {
                          if (ev.key === "Escape") onEchap?.()
                          else p.onKeyDown(ev)
                        }}
                        className={`border border-border px-2 whitespace-nowrap ${CASE_VISIBLE}`}>
                        {v === null ? (
                          <>
                            <span aria-hidden>–</span>
                            <span className="sr-only">moins de deux soirs</span>
                          </>
                        ) : (
                          `${v} ${v > 1 ? "jours" : "jour"}`
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </CadreGrille>
      <p data-testid="case-active" aria-hidden className="min-h-5 text-sm">{caseActive && etiquetteCase(s, caseActive, false)}</p>
    </div>
  )
}

export const GrilleCalendrier = memo(Grille)
