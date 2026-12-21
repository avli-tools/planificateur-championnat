import { useState } from "react"
import { House, Trash2, TrainFront } from "lucide-react"
import { fr } from "react-day-picker/locale"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Checkbox } from "@/components/ui/checkbox"
import { GrilleEtats } from "@/components/grille-etats"
import { etatSuivant, type EtatsGrille } from "@/components/grille-etats-modele"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "sonner"
import { annulerDans } from "./equipes"
import { LIEUX_CONNUS, basculerDate, changerEtatLieu, dateSuivante, etatLieu, formaterDate, jourSemaine, lieuxUtilises, lireDate, regleLieu, retirerDate, type DateSaison, type EtatLieu, type RegleLieu } from "@/lib/saison"
import { ErreursOnglet, MessageErreur, Section, type EcranProps } from "./commun"

// L'ordre du cycle (décidé le 21 décembre 2026) : le déplacement long, plus fréquent, d'abord.
const ETATS_LIEU: EtatsGrille = [
  { valeur: "", texte: "aucune indication", contenu: null, classe: "bg-background hover:bg-muted" },
  { valeur: "deplacement", texte: "déplacement long", contenu: <TrainFront className="size-4" aria-hidden />, classe: "bg-avli-glace text-avli-noir" },
  { valeur: "domicile", texte: "équipe du lieu", contenu: <House className="size-4" aria-hidden />, classe: "bg-avli-cyan text-avli-noir" },
]

const REGLES: [RegleLieu, string][] = [
  ["au_moins_un", "Chaque équipe du lieu y joue au moins un match"],
  ["chaque_match", "Chaque match y oppose une équipe du lieu"],
]

// Identifiant tiré au hasard : un compteur repartirait de zéro au rechargement et doublerait ceux du lien.
const nouvelId = () => `d-${crypto.randomUUID().slice(0, 8)}`

export function EcranDates({ saison: s, modifier, erreurs }: EcranProps) {
  const annuler = annulerDans(modifier)
  const [nouveauLieu, setNouveauLieu] = useState("")
  const erreur = (id: string) => erreurs.filter((e) => e.champ === id).map((e) => e.texte).join(" ") || undefined
  const lieux = [...new Set([...s.lieux, ...LIEUX_CONNUS])]
  const utilises = lieuxUtilises(s)
  const avecMaison = s.equipes.length ? utilises.filter((l) => s.equipesDuLieu[l]?.length) : []
  const nomsDuLieu = (lieu: string) =>
    s.equipes.filter((e) => s.equipesDuLieu[lieu]?.includes(e.id)).map((e) => e.nom).join(", ")
  // Seuls les lieux ajoutés à la main peuvent être retirés ; les lieux connus restent proposés.
  const ajoutes = s.lieux.filter((l) => !LIEUX_CONNUS.includes(l))
  const changer = (id: string, c: Partial<DateSaison>) =>
    modifier((x) => ({ ...x, dates: x.dates.map((d) => (d.id === id ? { ...d, ...c } : d)) }))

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
              const utilise = utilises.includes(l)
              return (
                <li key={l} className="flex flex-wrap items-center gap-2">
                  <span>{l}</span>
                  <Button variant="ghost" size="icon-lg" disabled={utilise} aria-label={`Retirer le lieu ${l}`}
                    aria-describedby={utilise ? `lieu-utilise-${l}` : undefined}
                    onClick={() => modifier((x) => {
                      const sans = <V,>(r: Record<string, V>): Record<string, V> => Object.fromEntries(Object.entries(r).filter(([k]) => k !== l))
                      return { ...x, lieux: x.lieux.filter((y) => y !== l), equipesDuLieu: sans(x.equipesDuLieu), deplacementsLongs: sans(x.deplacementsLongs), regleDuLieu: sans(x.regleDuLieu) }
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
        aide={
          <>
            Cliquez une case (ou Entrée, Espace) : <TrainFront className="inline size-4 align-text-bottom" aria-hidden />{" "}
            <strong>déplacement long</strong> (souhait : l'outil évite d'y envoyer l'équipe), puis{" "}
            <House className="inline size-4 align-text-bottom" aria-hidden /> <strong>équipe du lieu</strong> (règle
            obligatoire, choisie lieu par lieu sous la grille), puis plus rien.
          </>
        }
      >
        {utilises.length > 0 && s.equipes.length > 0 ? (
          <GrilleEtats
            id="grille-lieux"
            libelle="Équipes du lieu et déplacements longs"
            description="Une ligne par équipe, une colonne par lieu utilisé par une date."
            enteteLignes="Équipe"
            lignes={s.equipes}
            colonnes={utilises.map((l) => ({ id: l, nom: l, entete: l }))}
            etats={ETATS_LIEU}
            valeur={(e, l) => etatLieu(s, e, l)}
            onActiver={(e, l) =>
              modifier((x) => changerEtatLieu(x, e, l, etatSuivant(ETATS_LIEU, etatLieu(x, e, l)) as EtatLieu))
            }
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            La grille apparaît dès qu'il y a au moins une équipe (onglet Équipes) et une date.
          </p>
        )}
        {avecMaison.map((lieu, i) => (
          <div key={lieu} className="space-y-2">
            <p id={`regle-lieu-${i}`} className="font-medium">
              Règle des équipes du lieu à {lieu} ({nomsDuLieu(lieu)})
            </p>
            <RadioGroup
              aria-labelledby={`regle-lieu-${i}`}
              value={regleLieu(s, lieu)}
              onValueChange={(v) => modifier((x) => ({ ...x, regleDuLieu: { ...x.regleDuLieu, [lieu]: v as RegleLieu } }))}
            >
              {REGLES.map(([valeur, texte]) => (
                <div key={valeur} className="flex items-center gap-2">
                  <RadioGroupItem value={valeur} id={`regle-lieu-${i}-${valeur}`} />
                  <Label htmlFor={`regle-lieu-${i}-${valeur}`}>{texte}</Label>
                </div>
              ))}
            </RadioGroup>
          </div>
        ))}
      </Section>
    </div>
  )
}
