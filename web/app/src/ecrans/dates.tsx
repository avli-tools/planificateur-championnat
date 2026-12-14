import { useState } from "react"
import { Trash2 } from "lucide-react"
import { fr } from "react-day-picker/locale"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "sonner"
import { annulerDans } from "./equipes"
import { LIEUX_CONNUS, basculerDate, dateSuivante, formaterDate, lireDate, jourSemaine, retirerDate, type DateSaison } from "@/lib/saison"
import { ErreursOnglet, MessageErreur, Section, type EcranProps } from "./commun"

// Identifiant tiré au hasard : un compteur repartirait de zéro au rechargement et doublerait ceux du lien.
const nouvelId = () => `d-${crypto.randomUUID().slice(0, 8)}`

export function EcranDates({ saison: s, modifier, erreurs }: EcranProps) {
  const annuler = annulerDans(modifier)
  const [nouveauLieu, setNouveauLieu] = useState("")
  const erreur = (id: string) => erreurs.filter((e) => e.champ === id).map((e) => e.texte).join(" ") || undefined
  const lieux = [...new Set([...s.lieux, ...LIEUX_CONNUS])]
  const lieuxUtilises = [...new Set(s.dates.map((d) => d.lieu))]
  // Seuls les lieux ajoutés à la main peuvent être retirés ; les lieux connus restent proposés.
  const ajoutes = s.lieux.filter((l) => !LIEUX_CONNUS.includes(l))
  const changer = (id: string, c: Partial<DateSaison>) =>
    modifier((x) => ({ ...x, dates: x.dates.map((d) => (d.id === id ? { ...d, ...c } : d)) }))
  const basculer = (champ: "equipesDuLieu" | "deplacementsLongs", lieu: string, equipe: string, oui: boolean) =>
    modifier((x) => {
      const liste = new Set(x[champ][lieu] ?? [])
      if (oui) liste.add(equipe)
      else liste.delete(equipe)
      return { ...x, [champ]: { ...x[champ], [lieu]: [...liste] } }
    })

  const choisies = s.dates.map((d) => lireDate(d.texte)).filter((d): d is Date => d !== null)
  // Sans date, le calendrier s'ouvre sur le mois en cours.
  const premiere = choisies.length ? new Date(Math.min(...choisies.map(Number))) : undefined
  const cocher = (jour: Date) => {
    const avant = s
    const apres = basculerDate(s, jour, nouvelId())
    modifier(() => apres)
    if (apres.dates.length < avant.dates.length)
      toast(`Date ${formaterDate(jour)} retirée, avec ses indisponibilités.`, {
        duration: 15000,
        action: { label: "Annuler", onClick: () => annuler(avant, apres) },
      })
  }

  return (
    <div className="space-y-6">
      <ErreursOnglet erreurs={erreurs} />
      <Section
        titre="Calendrier"
        aide="Cliquez un jour pour l'ajouter aux dates, cliquez une date déjà choisie pour la retirer. Au clavier : les flèches changent de jour, Entrée coche ou décoche. Vous pouvez aussi écrire les dates dans le tableau ci-dessous."
      >
        <Calendar
          mode="multiple"
          locale={fr}
          numberOfMonths={3}
          // Sans les jours des mois voisins : sinon un même jour apparaît deux fois.
          showOutsideDays={false}
          defaultMonth={premiere}
          selected={choisies}
          onSelect={(_, jour) => cocher(jour)}
          className="rounded-lg border border-border [--cell-size:--spacing(9)]"
        />
      </Section>
      <Section
        titre={`Dates (${s.dates.length})`}
        aide="Une date de réserve a le droit de rester vide : l'outil la remplit autant que possible avec des matchs bonus. Les autres dates sont toujours jouées, avec tous leurs matchs."
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date (JJ/MM/AAAA)</TableHead>
                <TableHead>Jour</TableHead>
                <TableHead>Lieu</TableHead>
                <TableHead>Matchs</TableHead>
                <TableHead>Date de réserve</TableHead>
                <TableHead><span className="sr-only">Retirer</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.dates.map((d, i) => {
                const quand = d.texte.trim() ? `le ${d.texte}` : `la date de la ligne ${i + 1}`
                return (
                <TableRow key={d.id}>
                  <TableCell>
                    <Input
                      id={`date-${d.id}`}
                      aria-label={`Date, ligne ${i + 1}`}
                      value={d.texte}
                      onChange={(e) => changer(d.id, { texte: e.target.value })}
                      aria-invalid={erreur(d.id) ? true : undefined}
                      aria-describedby={erreur(d.id) ? `${d.id}-erreur` : undefined}
                      className="h-9 w-32"
                    />
                    {erreur(d.id) && <MessageErreur id={`${d.id}-erreur`}>{erreur(d.id)}</MessageErreur>}
                  </TableCell>
                  <TableCell>{jourSemaine(d.texte)}</TableCell>
                  <TableCell>
                    <Select value={d.lieu} onValueChange={(v) => v && changer(d.id, { lieu: v })}>
                      <SelectTrigger aria-label={`Lieu, ${quand}`} className="h-9 w-56 sm:w-64">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {lieux.map((l) => (
                          <SelectItem key={l} value={l}>{l}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min={1}
                      id={`matchs-${d.id}`}
                      aria-invalid={erreur(`matchs-${d.id}`) ? true : undefined}
                      aria-describedby={erreur(`matchs-${d.id}`) ? `matchs-${d.id}-erreur` : undefined}
                      aria-label={`Nombre de matchs, ${quand}`}
                      value={Number.isNaN(d.matchs) ? "" : d.matchs}
                      onChange={(e) => changer(d.id, { matchs: e.target.valueAsNumber })}
                      className="h-9 w-20"
                    />
                    {erreur(`matchs-${d.id}`) && (
                      <MessageErreur id={`matchs-${d.id}-erreur`}>{erreur(`matchs-${d.id}`)}</MessageErreur>
                    )}
                  </TableCell>
                  <TableCell>
                    <Checkbox
                      aria-label={`Date de réserve, ${quand}`}
                      checked={d.reserve}
                      onCheckedChange={(v) => changer(d.id, { reserve: v })}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      aria-label={`Retirer ${quand}`}
                      onClick={() => {
                        const avant = s
                        const apres = retirerDate(s, d.id)
                        modifier(() => apres)
                        toast(`Date ${d.texte} retirée, avec ses indisponibilités.`, {
                          duration: 15000,
                          action: { label: "Annuler", onClick: () => annuler(avant, apres) },
                        })
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        <Button
          variant="outline"
          size="lg"
          onClick={() =>
            modifier((x) => ({ ...x, dates: [...x.dates, { id: nouvelId(), texte: dateSuivante(x), lieu: "Cazard", matchs: 1, reserve: false }] }))
          }
        >
          Ajouter une date
        </Button>
      </Section>

      <Section titre="Lieux" aide="Les lieux des trois dernières saisons sont déjà dans la liste ; « Cazard » par défaut.">
        {ajoutes.length > 0 && (
          <ul className="space-y-1">
            {ajoutes.map((l) => {
              const utilise = lieuxUtilises.includes(l)
              return (
                <li key={l} className="flex flex-wrap items-center gap-2">
                  <span>{l}</span>
                  <Button variant="ghost" size="icon-lg" disabled={utilise} aria-label={`Retirer le lieu ${l}`}
                    aria-describedby={utilise ? `lieu-utilise-${l}` : undefined}
                    onClick={() => modifier((x) => {
                      const sans = (r: Record<string, string[]>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== l))
                      return { ...x, lieux: x.lieux.filter((y) => y !== l), equipesDuLieu: sans(x.equipesDuLieu), deplacementsLongs: sans(x.deplacementsLongs) }
                    })}>
                    <Trash2 aria-hidden />
                  </Button>
                  {utilise && <span id={`lieu-utilise-${l}`} className="text-sm text-muted-foreground">utilisé par une date : changez d'abord son lieu</span>}
                </li>
              )
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="nouveau-lieu">Nom du lieu</Label>
            <Input id="nouveau-lieu" value={nouveauLieu} onChange={(e) => setNouveauLieu(e.target.value)} className="h-9 w-72" />
          </div>
          <Button
            variant="outline"
            size="lg"
            disabled={!nouveauLieu.trim() || lieux.includes(nouveauLieu.trim())}
            onClick={() => {
              modifier((x) => ({ ...x, lieux: [...x.lieux, nouveauLieu.trim()] }))
              setNouveauLieu("")
            }}
          >
            Ajouter le lieu
          </Button>
        </div>
      </Section>

      <Section
        titre="Équipes du lieu et déplacements longs"
        aide="Équipe du lieu (règle obligatoire) : chaque match joué dans ce lieu oppose au moins une de ces équipes. Déplacement long (souhait) : l'outil évite d'y envoyer l'équipe."
      >
        {lieuxUtilises.map((lieu) => (
          <fieldset key={lieu} className="rounded-lg border border-border p-3">
            <legend className="px-1 font-medium">{lieu}</legend>
            <table className="text-sm">
              <thead>
                <tr>
                  <th scope="col" className="pr-4 text-left">Équipe</th>
                  <th scope="col" className="px-2">Équipe du lieu</th>
                  <th scope="col" className="px-2">Déplacement long</th>
                </tr>
              </thead>
              <tbody>
                {s.equipes.map((e) => (
                  <tr key={e.id}>
                    <th scope="row" className="max-w-40 truncate pr-4 text-left font-normal" title={e.nom}>{e.nom}</th>
                    <td className="px-2 text-center">
                      <Checkbox
                        aria-label={`${e.nom} est une équipe du lieu ${lieu}`}
                        checked={(s.equipesDuLieu[lieu] ?? []).includes(e.id)}
                        onCheckedChange={(v) => basculer("equipesDuLieu", lieu, e.id, v)}
                      />
                    </td>
                    <td className="px-2 text-center">
                      <Checkbox
                        aria-label={`${lieu} est un déplacement long pour ${e.nom}`}
                        checked={(s.deplacementsLongs[lieu] ?? []).includes(e.id)}
                        onCheckedChange={(v) => basculer("deplacementsLongs", lieu, e.id, v)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </fieldset>
        ))}
      </Section>
    </div>
  )
}
