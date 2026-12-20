import { useState } from "react"
import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "sonner"
import { equipesParMatch, retirerEquipe, type Saison } from "@/lib/saison"
import { ErreursOnglet, MessageErreur, Section, type EcranProps } from "./commun"

// Identifiant tiré au hasard : un compteur repartirait de zéro au rechargement et doublerait ceux du lien.
const nouvelId = () => `e-${crypto.randomUUID().slice(0, 8)}`

export function annulerDans(modifier: EcranProps["modifier"]) {
  // L'annulation remet la saison d'avant la suppression, seulement si rien n'a changé depuis.
  return (avant: Saison, apres: Saison) =>
    modifier((x) => {
      if (x !== apres) {
        toast.error("Impossible d'annuler : la saison a changé depuis la suppression.")
        return x
      }
      return avant
    })
}

export function EcranEquipes({ saison: s, modifier, erreurs }: EcranProps) {
  const annuler = annulerDans(modifier)
  const [colle, setColle] = useState("")
  const erreur = (id: string) => erreurs.find((e) => e.champ === id)?.texte
  const ajouter = (noms: string[]) =>
    modifier((x) => ({ ...x, equipes: [...x.equipes, ...noms.map((nom) => ({ id: nouvelId(), nom, bonus: false }))] }))

  return (
    <div className="space-y-6">
      <ErreursOnglet erreurs={erreurs} />
      <Section
        titre={`Équipes (${s.equipes.length})`}
        aide={
          equipesParMatch(s) === 3
            ? "« Peut jouer un match bonus » : l'équipe peut jouer un match de plus. À trois équipes par match, il faut parfois plusieurs équipes bonus pour que les places tombent juste."
            : "« Peut jouer un match bonus » : l'équipe peut jouer un match de plus pour remplir une date de réserve."
        }
      >
        <ul className="space-y-2">
          {s.equipes.map((e, i) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3">
              <Label htmlFor={`nom-${e.id}`} className="sr-only">Nom de l'équipe {i + 1}</Label>
              <Input
                id={`nom-${e.id}`}
                value={e.nom}
                onChange={(ev) =>
                  modifier((x) => ({ ...x, equipes: x.equipes.map((y) => (y.id === e.id ? { ...y, nom: ev.target.value } : y)) }))
                }
                aria-invalid={erreur(e.id) ? true : undefined}
                aria-describedby={erreur(e.id) ? `nom-${e.id}-erreur` : undefined}
                className="h-9 w-64"
              />
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`bonus-${e.id}`}
                  checked={e.bonus}
                  onCheckedChange={(v) =>
                    modifier((x) => ({ ...x, equipes: x.equipes.map((y) => (y.id === e.id ? { ...y, bonus: v } : y)) }))
                  }
                />
                <Label htmlFor={`bonus-${e.id}`}>Peut jouer un match bonus</Label>
              </div>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={`Retirer ${e.nom || "cette équipe"}`}
                onClick={() => {
                  const avant = s
                  const apres = retirerEquipe(s, e.id)
                  modifier(() => apres)
                  toast(`${e.nom || "Équipe"} retirée, avec ses indisponibilités et ses rencontres.`, {
                    duration: 15000,
                    action: { label: "Annuler", onClick: () => annuler(avant, apres) },
                  })
                }}
              >
                <Trash2 aria-hidden />
              </Button>
              {erreur(e.id) && <MessageErreur id={`nom-${e.id}-erreur`}>{erreur(e.id)}</MessageErreur>}
            </li>
          ))}
        </ul>
        <Button variant="outline" size="lg" onClick={() => ajouter([`Équipe ${s.equipes.length + 1}`])}>
          Ajouter une équipe
        </Button>
      </Section>

      <Section titre="Coller une liste" aide="Un nom par ligne, par exemple copié d'un tableur.">
        <Label htmlFor="coller" className="sr-only">Noms d'équipes, un par ligne</Label>
        <Textarea id="coller" value={colle} onChange={(e) => setColle(e.target.value)} rows={4} className="max-w-md" />
        <Button
          variant="outline"
          size="lg"
          disabled={!colle.trim()}
          onClick={() => {
            ajouter(colle.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))
            setColle("")
          }}
        >
          Ajouter ces équipes
        </Button>
      </Section>
    </div>
  )
}
