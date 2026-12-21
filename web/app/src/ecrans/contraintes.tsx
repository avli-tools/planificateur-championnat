import { useState } from "react"
import { Trash2 } from "lucide-react"
import { GrilleEtats } from "@/components/grille-etats"
import { etatSuivant, type EtatsGrille } from "@/components/grille-etats-modele"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { aideEffective, equipesDuFixe, equipesParMatch, jourSemaine, type EtatCase, type MatchFixe, type Saison } from "@/lib/saison"
import { ErreursOnglet, Section, type EcranProps } from "./commun"

const ETATS_DISPONIBILITE: EtatsGrille = [
  { valeur: "", texte: "disponible", contenu: "", classe: "bg-background text-muted-foreground hover:bg-muted" },
  { valeur: "indisponible", texte: "indisponible", contenu: "I", classe: "bg-avli-gris text-white" },
  { valeur: "joue", texte: "doit jouer", contenu: "J", classe: "bg-avli-cyan text-avli-noir" },
]

/** Grille équipes × dates : disponible, indisponible, doit jouer. */
function Grille({ saison: s, modifier }: { saison: Saison; modifier: EcranProps["modifier"] }) {
  return (
    <GrilleEtats
      id="grille-disponibilites"
      libelle="Disponibilités des équipes"
      description="Une ligne par équipe, une colonne par date."
      enteteLignes="Équipe"
      lignes={s.equipes}
      colonnes={s.dates.map((d) => ({
        id: d.id,
        nom: `${jourSemaine(d.texte)} ${d.texte}`,
        entete: <><span className="sr-only">{jourSemaine(d.texte)} </span>{d.texte}</>,
      }))}
      etats={ETATS_DISPONIBILITE}
      valeur={(e, d) => s.cases[`${e}|${d}`] ?? ""}
      onActiver={(e, d) =>
        modifier((x) => {
          const cle = `${e}|${d}`
          const cases = { ...x.cases }
          const suivant = etatSuivant(ETATS_DISPONIBILITE, cases[cle] ?? "") as EtatCase | ""
          if (suivant) cases[cle] = suivant
          else delete cases[cle]
          return { ...x, cases }
        })
      }
    />
  )
}

function ChoixEquipe({ id, libelle, valeur, options, onChange, vide }: {
  id: string; libelle: string; valeur: string; options: { id: string; nom: string }[]; onChange: (v: string) => void; vide?: string
}) {
  const nom = (v: string) => options.find((o) => o.id === v)?.nom ?? vide ?? "Choisir"
  return (
    <div className="space-y-1">
      <Label id={`${id}-libelle`}>{libelle}</Label>
      <Select value={valeur} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger aria-labelledby={`${id}-libelle`} className="h-9 w-48">
          <SelectValue>{nom(valeur)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {vide !== undefined && <SelectItem value="">{vide}</SelectItem>}
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>{o.nom}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function Paires({ titre, aide, champ, saison: s, modifier }: {
  titre: string; aide: string; champ: "interdites" | "imposees"; saison: Saison; modifier: EcranProps["modifier"]
}) {
  const [a, setA] = useState("")
  const [b, setB] = useState("")
  const nom = (id: string) => s.equipes.find((e) => e.id === id)?.nom ?? "?"
  const autre = champ === "interdites" ? "imposees" : "interdites"
  const meme = (p: [string, string]) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a)
  const motif = !a || !b ? "" : s[champ].some(meme) ? "Cette rencontre est déjà dans la liste."
    : s[autre].some(meme) ? `Cette rencontre est déjà ${autre === "interdites" ? "interdite" : "imposée"} : retirez-la d'abord de l'autre liste.` : ""
  return (
    <Section titre={titre} aide={aide}>
      {s[champ].length > 0 && (
        <ul className="space-y-1">
          {s[champ].map(([x, y], i) => (
            <li key={i} className="flex items-center gap-2">
              <span>{nom(x)} – {nom(y)}</span>
              <Button variant="ghost" size="icon-lg" aria-label={`Retirer ${nom(x)} – ${nom(y)}`}
                onClick={() => modifier((z) => ({ ...z, [champ]: z[champ].filter((_, k) => k !== i) }))}>
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <ChoixEquipe id={`${champ}-a`} libelle="Équipe" valeur={a} options={s.equipes} onChange={setA} />
        <ChoixEquipe id={`${champ}-b`} libelle="contre" valeur={b} options={s.equipes.filter((e) => e.id !== a)} onChange={setB} />
        <Button variant="outline" size="lg" disabled={!a || !b || a === b || !!motif}
          aria-describedby={motif ? `${champ}-motif` : undefined}
          onClick={() => { modifier((z) => ({ ...z, [champ]: [...z[champ], [a, b]] })); setA(""); setB("") }}>
          Ajouter
        </Button>
      </div>
      {motif && <p id={`${champ}-motif`} className="text-sm font-medium">{motif}</p>}
    </Section>
  )
}

const FIXE_VIDE = { date: "", equipe1: "", equipe2: "", equipe3: "", aide: "" }

export function EcranContraintes({ saison: s, modifier, erreurs }: EcranProps) {
  const [fixe, setFixe] = useState(FIXE_VIDE)
  const nom = (id: string) => s.equipes.find((e) => e.id === id)?.nom ?? ""
  const texteDate = (id: string) => s.dates.find((d) => d.id === id)?.texte ?? ""
  const aTrois = equipesParMatch(s) === 3
  const aide = aideEffective(s)
  const changerFixe = (id: string, change: (f: MatchFixe) => MatchFixe) =>
    modifier((z) => ({ ...z, fixes: z.fixes.map((y) => (y.id === id ? change(y) : y)) }))
  const complet = fixe.date && fixe.equipe1 && fixe.equipe2 && (!aTrois || fixe.equipe3)
  return (
    <div className="space-y-6">
      <ErreursOnglet erreurs={erreurs} />
      <Section
        titre="Disponibilités"
        aide={
          <>
            Cliquez une case pour passer de « disponible » à <strong>I</strong> (indisponible : ni jouer ni aider) puis à{" "}
            <strong>J</strong> (doit jouer ce jour-là).
          </>
        }
      >
        <Grille saison={s} modifier={modifier} />
      </Section>
      <Paires titre="Rencontres interdites"
        aide={aTrois ? "Ces deux équipes ne sont jamais dans un même match." : "Ces deux équipes ne s'affrontent pas."}
        champ="interdites" saison={s} modifier={modifier} />
      <Paires titre="Rencontres imposées"
        aide={aTrois
          ? "Ces deux équipes jouent au moins une fois dans un même match ; l'outil choisit la date et la troisième équipe."
          : "Ces deux équipes s'affrontent une fois ; l'outil choisit la date."}
        champ="imposees" saison={s} modifier={modifier} />
      <Section titre="Matchs fixés" aide="Décidés à l'avance, repris tels quels.">
        {s.fixes.length > 0 && (
          <ul className="space-y-1">
            {s.fixes.map((f) => {
              return (
                <li key={f.id} className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      {texteDate(f.date)} : {equipesDuFixe(f).map(nom).join(" – ")}
                      {aide && f.aide && `, aide : ${nom(f.aide)}`}
                    </span>
                    <Button variant="ghost" size="icon-lg" aria-label={`Retirer le match fixé du ${texteDate(f.date)}`}
                      onClick={() => modifier((z) => ({ ...z, fixes: z.fixes.filter((y) => y.id !== f.id) }))}>
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                  {aTrois && !f.equipe3 && (
                    <ChoixEquipe id={`${f.id}-3`} libelle={`Troisième équipe du match fixé du ${texteDate(f.date)}`} valeur=""
                      options={s.equipes.filter((e) => !equipesDuFixe(f).includes(e.id))}
                      onChange={(v) => changerFixe(f.id, (y) => ({ ...y, equipe3: v }))} />
                  )}
                  {!aTrois && f.equipe3 && (
                    <Button variant="outline" size="lg"
                      onClick={() => changerFixe(f.id, (y) => { const z = { ...y }; delete z.equipe3; return z })}>
                      Retirer la troisième équipe
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <ChoixEquipe id="fixe-date" libelle="Date" valeur={fixe.date}
            options={s.dates.map((d) => ({ id: d.id, nom: d.texte }))} onChange={(v) => setFixe({ ...fixe, date: v })} />
          <ChoixEquipe id="fixe-1" libelle="Équipe 1" valeur={fixe.equipe1} options={s.equipes}
            onChange={(v) => setFixe({ ...fixe, equipe1: v })} />
          <ChoixEquipe id="fixe-2" libelle="Équipe 2" valeur={fixe.equipe2} options={s.equipes.filter((e) => e.id !== fixe.equipe1)}
            onChange={(v) => setFixe({ ...fixe, equipe2: v })} />
          {aTrois && (
            <ChoixEquipe id="fixe-3" libelle="Équipe 3" valeur={fixe.equipe3}
              options={s.equipes.filter((e) => e.id !== fixe.equipe1 && e.id !== fixe.equipe2)}
              onChange={(v) => setFixe({ ...fixe, equipe3: v })} />
          )}
          {aide && (
            <ChoixEquipe id="fixe-aide" libelle="Équipe aide (facultatif)" valeur={fixe.aide} vide="Au choix de l'outil"
              options={s.equipes.filter((e) => e.id !== fixe.equipe1 && e.id !== fixe.equipe2)}
              onChange={(v) => setFixe({ ...fixe, aide: v })} />
          )}
          <Button variant="outline" size="lg" disabled={!complet}
            onClick={() => {
              const { equipe3, aide: choisie, ...base } = fixe
              const nouveau: MatchFixe = { id: `f${Date.now()}`, ...base, aide: aide ? choisie : "", ...(aTrois ? { equipe3 } : {}) }
              modifier((z) => ({ ...z, fixes: [...z.fixes, nouveau] }))
              setFixe(FIXE_VIDE)
            }}>
            Fixer ce match
          </Button>
        </div>
      </Section>
    </div>
  )
}
