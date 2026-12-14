import { ArrowDown, ArrowUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { DUREES, OBJECTIFS, TOTAL_MAX, sansDonnees, tempsParObjectif, type Duree } from "@/lib/saison"
import { ErreursOnglet, Section, type EcranProps } from "./commun"

export function dureeLisible(secondes: number): string {
  // Arrondi à la minute d'abord : 43 197 s donnent « 12 h », pas « 11 h 60 ».
  const minutes = Math.round(secondes / 60)
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`
}

export function EcranObjectifs({ saison: s, modifier, erreurs }: EcranProps) {
  const actifs = s.objectifs.filter((n) => !sansDonnees(s, n))
  const deplacer = (i: number, sens: -1 | 1) => {
    const nom = s.objectifs[i]
    modifier((x) => {
      const o = [...x.objectifs]
      ;[o[i], o[i + sens]] = [o[i + sens], o[i]]
      return { ...x, objectifs: o }
    })
    // Arrivé en haut ou en bas, le bouton se désactive : le focus passe à l'autre flèche du même objectif.
    const j = i + sens
    setTimeout(() => {
      const bord = j === 0 || j === s.objectifs.length - 1
      const vers = bord ? (sens < 0 ? "descendre" : "monter") : sens < 0 ? "monter" : "descendre"
      document.getElementById(`${vers}-${nom}`)?.focus()
    }, 0)
  }
  const parObjectif = tempsParObjectif(s.duree, actifs.length)
  const total = actifs.length * parObjectif

  return (
    <div className="space-y-6">
      <ErreursOnglet erreurs={erreurs} />
      <Section
        titre="Ordre des objectifs"
        aide="L'outil optimise le premier, le fige, puis passe au suivant : un objectif ne cède jamais au profit d'un objectif plus bas."
      >
        <ol className="space-y-2">
          {s.objectifs.map((nom, i) => {
            const o = OBJECTIFS[nom]
            const raison = sansDonnees(s, nom)
            return (
              <li
                key={nom}
                className={"flex items-center gap-3 rounded-lg border p-3 " + (raison ? "border-dashed bg-muted" : "border-border")}
              >
                <span className="w-6 text-right font-heading text-lg" aria-hidden>{i + 1}</span>
                <div className="flex-1">
                  <p className="font-medium">{o.libelle}</p>
                  <p className="text-sm text-muted-foreground">
                    {o.explication}
                    {raison && <> Ignoré pour cette saison : {raison}.</>}
                  </p>
                </div>
                <Button id={`monter-${nom}`} variant="outline" size="icon-lg" disabled={i === 0}
                  aria-label={`Monter « ${o.libelle} », actuellement en position ${i + 1} sur ${s.objectifs.length}`}
                  onClick={() => deplacer(i, -1)}>
                  <ArrowUp aria-hidden />
                </Button>
                <Button variant="outline" size="icon-lg" disabled={i === s.objectifs.length - 1}
                  id={`descendre-${nom}`}
                  aria-label={`Descendre « ${o.libelle} », actuellement en position ${i + 1} sur ${s.objectifs.length}`} onClick={() => deplacer(i, 1)}>
                  <ArrowDown aria-hidden />
                </Button>
              </li>
            )
          })}
        </ol>
      </Section>

      <Section
        titre="Temps de calcul"
        aide="Un objectif prouvé optimal avant la fin de son temps laisse le reste aux suivants."
      >
        <RadioGroup value={s.duree} onValueChange={(v) => modifier((x) => ({ ...x, duree: v as Duree }))}>
          {(Object.keys(DUREES) as Duree[]).map((d) => (
            <div key={d} className="flex items-center gap-2">
              <RadioGroupItem value={d} id={`duree-${d}`} />
              <Label htmlFor={`duree-${d}`}>
                <span className="font-medium">{DUREES[d].libelle}</span>
                <span className="font-normal text-muted-foreground"> : {DUREES[d].aide}</span>
              </Label>
            </div>
          ))}
        </RadioGroup>
        <p className="text-sm">
          {actifs.length} objectifs actifs : le calcul dure <strong>au plus {dureeLisible(total)}</strong>, souvent
          beaucoup moins.
          {parObjectif < DUREES[s.duree].secondes &&
            ` Le total étant limité à ${dureeLisible(TOTAL_MAX)}, chaque objectif reçoit au plus ${dureeLisible(parObjectif)}.`}
        </p>
      </Section>
    </div>
  )
}
