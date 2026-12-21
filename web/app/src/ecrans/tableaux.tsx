// Les tableaux du calendrier partagés par l'écran du calcul et celui du résultat.
import type { ReactNode } from "react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { EtapeVue, Statut } from "@/calcul/etat"
import type { LigneCalendrier } from "@/calcul/evenements"
import { casesCalendrier, ecartsMinimaux, equipesDe, planningDe } from "@/calcul/grille"
import { valeurLisible } from "@/calcul/garde"
import { OBJECTIFS, aideEffective, equipesParMatch, jourSemaine, type Saison } from "@/lib/saison"
import { Section } from "./commun"

const STATUT: Record<Statut, string> = {
  a_venir: "à venir",
  en_cours: "en cours",
  a_la_fin: "valeur mesurée à la fin du calcul",
  prouve: "certain d'être le meilleur",
  meilleur: "meilleur trouvé dans le temps imparti",
  interrompu: "interrompu",
  non_traite: "non traité : temps écoulé",
}
/** Le calendrier par date. `choixAide` remplace le nom de l'équipe aide, sur la première
 *  ligne de chaque date, par un choix (correction, ADR 004). */
export function Calendrier({ saison: s, lignes, titre, choixAide }: {
  saison: Saison
  lignes: LigneCalendrier[]
  titre: string
  choixAide?: (date: string) => ReactNode
}) {
  const nom = (id: string) => s.equipes.find((e) => e.id === id)?.nom ?? ""
  const lieu = (id: string) => s.dates.find((d) => d.id === id)?.lieu ?? ""
  const aTrois = equipesParMatch(s) === 3
  const aide = aideEffective(s)
  return (
    <Section titre={titre}>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Jour</TableHead>
              <TableHead>Lieu</TableHead>
              <TableHead>Équipe 1</TableHead>
              <TableHead>Équipe 2</TableHead>
              {aTrois && <TableHead>Équipe 3</TableHead>}
              {aide && <TableHead>Équipe aide</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lignes.map((l, k) => {
              const equipes = equipesDe(l)
              const triees = [...equipes].sort().join("+")
              // Clé stable : un match déplacé ne remonte pas les lignes voisines (focus du choix de l'aide).
              const cle = `${l.date}|${triees}|${lignes.slice(0, k).filter((x) => x.date === l.date && equipesDe(x).sort().join("+") === triees).length}`
              const bonus = l.bonus && (
                <span className="ml-2 rounded bg-avli-jaune px-1.5 text-xs font-bold text-avli-noir">match bonus</span>
              )
              const premiere = k === 0 || lignes[k - 1].date !== l.date
              return (
                <TableRow key={cle}>
                  <TableCell>{l.texte}</TableCell>
                  <TableCell>{jourSemaine(l.texte)}</TableCell>
                  <TableCell>{lieu(l.date)}</TableCell>
                  <TableCell>{nom(equipes[0])}</TableCell>
                  <TableCell>
                    {nom(equipes[1])}
                    {!aTrois && bonus}
                  </TableCell>
                  {aTrois && (
                    <TableCell>
                      {nom(equipes[2] ?? "")}
                      {bonus}
                    </TableCell>
                  )}
                  {aide && <TableCell>{choixAide && premiere ? choixAide(l.date) : nom(l.aide)}</TableCell>}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

export function ParEquipe({ saison: s, lignes }: { saison: Saison; lignes: LigneCalendrier[] }) {
  const avecAide = aideEffective(s)
  // Les mêmes écarts que la grille : des soirs distincts, lus sur les mêmes cases.
  const ecarts = ecartsMinimaux(s, casesCalendrier(s, planningDe(lignes), []))
  const jours = (v: number | null | undefined) => (v == null ? "–" : `${v} ${v > 1 ? "jours" : "jour"}`)
  return (
    <Section titre="Par équipe">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Équipe</TableHead>
              <TableHead>Matchs</TableHead>
              {avecAide && <TableHead>Aides</TableHead>}
              <TableHead>Plus petit écart entre deux matchs</TableHead>
              {avecAide && <TableHead>Plus petit écart entre deux mobilisations (jeu ou aide)</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.equipes.map((e) => {
              const matchs = lignes.filter((l) => equipesDe(l).includes(e.id)).map((l) => l.texte)
              const aides = new Set(lignes.filter((l) => l.aide === e.id).map((l) => l.date)).size
              return (
                <TableRow key={e.id}>
                  <TableCell>{e.nom}</TableCell>
                  <TableCell>{matchs.join(", ")}</TableCell>
                  {avecAide && <TableCell>{aides}</TableCell>}
                  <TableCell>{jours(ecarts.get(e.id)?.matchs)}</TableCell>
                  {avecAide && <TableCell>{jours(ecarts.get(e.id)?.mobilisations)}</TableCell>}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

/** `mention` remplace le statut du solveur : les valeurs sont celles d'un calendrier
 *  corrigé ou revérifié, que le solveur n'a pas prouvé (ADR 004, section 6). */
export function ListeEtapes({ etapes, valeurs, mention }: {
  etapes: EtapeVue[]
  valeurs?: Record<string, number>
  mention?: string
}) {
  return (
    <ol className="space-y-1">
      {etapes.map((e, k) => {
        // Les valeurs du calendrier affiché d'abord : celui du solveur peut différer (ADR 001).
        const v = valeurs?.[e.nom] ?? (mention ? undefined : e.valeur)
        const statut = mention && e.statut !== "a_venir" ? mention : STATUT[e.statut]
        return (
          <li key={e.nom} className="flex flex-wrap items-baseline gap-x-2">
            <span className="w-6 text-right" aria-hidden>
              {k + 1}
            </span>
            <span className={e.statut === "a_venir" ? "text-muted-foreground" : e.statut === "en_cours" ? "font-bold" : ""}>
              {OBJECTIFS[e.nom]?.libelle ?? e.nom}
            </span>
            <span className="text-sm text-muted-foreground">
              : {statut}
              {v !== undefined && e.statut !== "a_venir" && `, ${valeurLisible(e.nom, v)}`}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
