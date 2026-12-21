import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { choisirEquipesParMatch, equipesParMatch, lireAffiches } from "@/lib/saison"
import { ChampNombre, ErreursOnglet, MessageErreur, Section, type EcranProps } from "./commun"

export function EcranSaison({ saison: s, modifier, erreurs }: EcranProps) {
  const erreur = (champ: string) => erreurs.find((e) => e.champ === champ)?.texte
  const [erreurCsv, setErreurCsv] = useState("")
  const aTrois = equipesParMatch(s) === 3
  return (
    <div className="space-y-6">
      <ErreursOnglet erreurs={erreurs} />
      <Section titre="La saison">
        <div className="max-w-md space-y-1">
          <Label htmlFor="nom">Nom de la saison</Label>
          <Input
            id="nom"
            value={s.nom}
            onChange={(e) => modifier((x) => ({ ...x, nom: e.target.value }))}
            aria-invalid={erreur("nom") ? true : undefined}
            aria-describedby={erreur("nom") ? "nom-erreur" : undefined}
            className="h-9"
          />
          {erreur("nom") && <MessageErreur id="nom-erreur">{erreur("nom")}</MessageErreur>}
        </div>
        <ChampNombre
          id="matchs"
          libelle="Matchs par équipe"
          valeur={s.matchsParEquipe}
          min={1}
          erreur={erreur("matchs")}
          onChange={(v) => modifier((x) => ({ ...x, matchsParEquipe: v }))}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Équipes par match</legend>
          <RadioGroup
            value={aTrois ? "3" : "2"}
            onValueChange={(v) => modifier((x) => choisirEquipesParMatch(x, v === "3" ? 3 : 2))}
            aria-describedby="equipes-par-match-aide"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="2" id="par-match-2" />
              <Label htmlFor="par-match-2">Matchs à deux équipes</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="3" id="par-match-3" />
              <Label htmlFor="par-match-3">Matchs à trois équipes</Label>
            </div>
          </RadioGroup>
          <p id="equipes-par-match-aide" className="text-sm text-muted-foreground">
            {aTrois
              ? "Pas d'équipe aide, matchs fixés à trois équipes. Les réglages de l'aide sont gardés pour un retour à deux."
              : "Chaque match oppose deux équipes."}
          </p>
        </fieldset>
      </Section>

      {!aTrois && (
      <Section
        titre="Équipe aide"
        aide="Une équipe qui ne joue pas ce soir-là aide à l'organisation du match."
      >
        <div className="flex items-center gap-3">
          <Switch
            id="avec-aide"
            checked={s.avecAide}
            onCheckedChange={(v) => modifier((x) => ({ ...x, avecAide: v }))}
          />
          <Label htmlFor="avec-aide">Chaque match a une équipe aide</Label>
        </div>
        {s.avecAide && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Nombre d'aides par équipe</legend>
            <RadioGroup
              value={s.aidesAuPlusJuste ? "juste" : "fixe"}
              onValueChange={(v) => modifier((x) => ({ ...x, aidesAuPlusJuste: v === "juste" }))}
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="juste" id="aides-juste" />
                <Label htmlFor="aides-juste">Au plus juste : chaque équipe aide autant que les autres, à une près</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="fixe" id="aides-fixe" />
                <Label htmlFor="aides-fixe">Un nombre fixe</Label>
              </div>
            </RadioGroup>
            {!s.aidesAuPlusJuste && (
              <ChampNombre
                id="aides"
                libelle="Aides par équipe"
                valeur={s.aidesParEquipe}
                min={1}
                erreur={erreur("aides")}
                onChange={(v) => modifier((x) => ({ ...x, aidesParEquipe: v }))}
              />
            )}
          </fieldset>
        )}
      </Section>
      )}

      <Section
        titre="Pas trop de soirs rapprochés"
        aide="Règles obligatoires. Par exemple : au plus 2 matchs sur toute période de 31 jours."
      >
        <div className="flex flex-wrap gap-6">
          <fieldset className="flex flex-wrap gap-3 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-medium">Matchs d'une équipe</legend>
            <ChampNombre id="cm-max" libelle="Au plus (matchs)" min={1} valeur={s.chargeMatchs.maximum}
              onChange={(v) => modifier((x) => ({ ...x, chargeMatchs: { ...x.chargeMatchs, maximum: v } }))} />
            <ChampNombre id="cm-jours" libelle="Sur une période de (jours)" min={1} valeur={s.chargeMatchs.jours}
              onChange={(v) => modifier((x) => ({ ...x, chargeMatchs: { ...x.chargeMatchs, jours: v } }))} />
          </fieldset>
          {s.avecAide && !aTrois && (
            <fieldset className="flex flex-wrap gap-3 rounded-lg border border-border p-3">
              <legend className="px-1 text-sm font-medium">Soirs où une équipe joue ou aide</legend>
              <ChampNombre id="ce-max" libelle="Au plus (soirs)" min={1} valeur={s.chargeEngagements.maximum}
                onChange={(v) => modifier((x) => ({ ...x, chargeEngagements: { ...x.chargeEngagements, maximum: v } }))} />
              <ChampNombre id="ce-jours" libelle="Sur une période de (jours)" min={1} valeur={s.chargeEngagements.jours}
                onChange={(v) => modifier((x) => ({ ...x, chargeEngagements: { ...x.chargeEngagements, jours: v } }))} />
            </fieldset>
          )}
        </div>
        <ChampNombre
          id="plafond"
          libelle="Écart suffisant entre deux matchs (jours)"
          aide="Deux matchs d'une équipe séparés d'au moins ce nombre de jours sont jugés assez espacés : l'outil ne cherche pas à les éloigner davantage."
          min={1}
          valeur={s.plafondEcart}
          onChange={(v) => modifier((x) => ({ ...x, plafondEcart: v }))}
        />
      </Section>

      <Section
        titre="Saison précédente"
        aide="Facultatif. Le CSV exporté l'an passé, pour éviter de rejouer les mêmes affiches."
      >
        {s.saisonPrecedente ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">
              {s.saisonPrecedente.fichier} :{" "}
              {s.saisonPrecedente.paires.length > 1 ? `${s.saisonPrecedente.paires.length} rencontres gardées` : "1 rencontre gardée"} avec la saison.
            </span>
            <Button variant="outline" size="lg" onClick={() => modifier((x) => ({ ...x, saisonPrecedente: null }))}>
              Retirer
            </Button>
          </div>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="precedente">Choisir le fichier CSV de la saison précédente</Label>
            <Input
              id="precedente"
              type="file"
              accept=".csv,text/csv"
              className="h-9 max-w-md"
              aria-invalid={erreurCsv ? true : undefined}
              aria-describedby={erreurCsv ? "precedente-erreur" : undefined}
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                const paires = lireAffiches(await f.text())
                if (!paires.length) {
                  setErreurCsv(`« ${f.name} » ne contient aucune affiche lisible. Il faut le fichier CSV exporté par l'outil, avec les colonnes « Équipe 1 » et « Équipe 2 ».`)
                  e.target.value = ""
                  return
                }
                setErreurCsv("")
                modifier((x) => ({ ...x, saisonPrecedente: { fichier: f.name, paires } }))
              }}
            />
            {erreurCsv && <MessageErreur id="precedente-erreur">{erreurCsv}</MessageErreur>}
          </div>
        )}
      </Section>
    </div>
  )
}
