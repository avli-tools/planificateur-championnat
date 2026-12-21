import type { ReactNode } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { Erreur, Saison } from "@/lib/saison"

export type EcranProps = {
  saison: Saison
  modifier: (changement: (s: Saison) => Saison) => void
  erreurs: Erreur[]
}

/** Une section titrée d'un onglet. */
export function Section({ titre, aide, children }: { titre: string; aide?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-lg">{titre}</h3>
        {aide && <p className="text-sm text-muted-foreground">{aide}</p>}
      </div>
      {children}
    </section>
  )
}

/** Un nombre entier avec son étiquette, son aide et son erreur, reliées au champ. */
export function ChampNombre({
  id, libelle, aide, valeur, min = 0, erreur, onChange,
}: {
  id: string
  libelle: string
  aide?: string
  valeur: number
  min?: number
  erreur?: string
  onChange: (v: number) => void
}) {
  const decrit = [aide && `${id}-aide`, erreur && `${id}-erreur`].filter(Boolean).join(" ")
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{libelle}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        value={Number.isNaN(valeur) ? "" : valeur}
        onChange={(e) => onChange(e.target.valueAsNumber)}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={decrit || undefined}
        className="h-9 w-28"
      />
      {aide && <p id={`${id}-aide`} className="text-sm text-muted-foreground">{aide}</p>}
      {erreur && <MessageErreur id={`${id}-erreur`}>{erreur}</MessageErreur>}
    </div>
  )
}

export function MessageErreur({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="text-sm font-medium text-destructive">
      Erreur : {children}
    </p>
  )
}

export function ErreursOnglet({ erreurs }: { erreurs: Erreur[] }) {
  if (!erreurs.length) return null
  return (
    <div className="rounded-lg border-2 border-destructive p-3" role="region" aria-label="Erreurs de cet onglet">
      <p className="font-medium text-destructive">
        {erreurs.length === 1 ? "Une erreur à corriger" : `${erreurs.length} erreurs à corriger`}
      </p>
      <ul className="mt-1 list-disc pl-5 text-sm">
        {erreurs.map((e, i) => (
          <li key={i}>{e.texte}</li>
        ))}
      </ul>
    </div>
  )
}
