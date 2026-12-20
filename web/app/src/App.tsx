import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { FilePlus2, Link2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { saisonExemple } from "@/lib/exemple"
import { decoder, encoder } from "@/lib/partage"
import { normaliserSaison, saisonVide, valider, type Onglet, type Saison } from "@/lib/saison"
import { Verrou } from "@/lib/verrou"
import { EcranCalcul, type TypeEtat } from "@/ecrans/calcul"
import { EcranContraintes } from "@/ecrans/contraintes"
import { EcranDates } from "@/ecrans/dates"
import { EcranEquipes } from "@/ecrans/equipes"
import { EcranObjectifs } from "@/ecrans/objectifs"
import { EcranSaison } from "@/ecrans/saison"

const ONGLETS: { id: Onglet; titre: string }[] = [
  { id: "saison", titre: "Saison" },
  { id: "equipes", titre: "Équipes" },
  { id: "dates", titre: "Dates et lieux" },
  { id: "contraintes", titre: "Contraintes" },
  { id: "objectifs", titre: "Objectifs" },
  { id: "calcul", titre: "Calcul" },
]
const TITRE = "Planificateur de championnat — AVLI"
// États où un calendrier vient d'être calculé : le quitter sans le télécharger le perd.
// Un calendrier « garde » est déjà enregistré dans le navigateur.
const RESULTATS: TypeEtat[] = ["termine", "arrete"]

function Accueil({ choisir }: { choisir: (s: Saison) => void }) {
  return (
    <section className="space-y-4" aria-labelledby="accueil">
      <h2 id="accueil" className="text-xl">Par quoi commencer ?</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <button type="button" onClick={() => choisir(saisonVide())}
          className="rounded-lg border-2 border-avli-noir p-4 text-left hover:bg-accent">
          <span className="block font-heading text-lg">Nouvelle saison</span>
          <span className="text-sm">Une page vide : vous saisissez vos équipes, vos dates et vos règles.</span>
        </button>
        <button type="button" onClick={() => choisir(saisonExemple())}
          className="rounded-lg border-2 border-border p-4 text-left hover:bg-accent">
          <span className="block font-heading text-lg">Partir de l'exemple</span>
          <span className="text-sm">La Ligue A 2025-2026, avec des noms d'équipes fictifs, pour découvrir l'outil.</span>
        </button>
      </div>
      <p className="text-sm text-muted-foreground">
        Pour reprendre une saison partagée, ouvrez simplement le lien reçu.
      </p>
    </section>
  )
}

export default function App() {
  const [saison, setSaison] = useState<Saison | null>(null)
  const [accueil, setAccueil] = useState(false)
  const [onglet, setOnglet] = useState<Onglet>("saison")
  const [calcul, setCalcul] = useState<{ type: TypeEtat; telecharge: boolean }>({ type: "chargement", telecharge: false })
  const [annonce, setAnnonce] = useState("")
  const titres = useRef<Record<string, HTMLHeadingElement | null>>({})
  const enCours = calcul.type === "en_cours"

  // La configuration est lue dans l'adresse au chargement, puis y est réécrite à chaque saisie.
  useEffect(() => {
    const fragment = location.hash.slice(1)
    if (!fragment) return setAccueil(true)
    decoder<Partial<Saison>>(fragment).then((lu) => {
      // Un lien d'une version plus ancienne peut manquer de champs : ils prennent leur valeur par défaut.
      const s = lu && typeof lu === "object" && Array.isArray(lu.equipes) ? normaliserSaison({ ...saisonVide(), ...lu }) : null
      if (!s) {
        toast.error("Le lien est abîmé : choisissez par quoi commencer.")
        return setAccueil(true)
      }
      setSaison(s)
    })
  }, [])
  useEffect(() => {
    if (!saison) return
    const t = setTimeout(() => encoder(saison).then((h) => history.replaceState(null, "", `#${h}`)), 300)
    return () => clearTimeout(t)
  }, [saison])

  // Pendant un calcul de plusieurs heures : titre de l'onglet à jour, et avertissement avant de fermer.
  useEffect(() => {
    document.title =
      calcul.type === "en_cours" ? `Calcul en cours — ${TITRE}`
        : RESULTATS.includes(calcul.type) && !calcul.telecharge ? `Calendrier prêt — ${TITRE}` : TITRE
    const risque = calcul.type === "en_cours" || (RESULTATS.includes(calcul.type) && !calcul.telecharge)
    if (!risque) return
    const retenir = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener("beforeunload", retenir)
    return () => removeEventListener("beforeunload", retenir)
  }, [calcul])

  const erreurs = useMemo(() => (saison ? valider(saison) : []), [saison])
  // Une erreur liée à un champ n'apparaît qu'une fois le champ quitté, ou dès que l'onglet Calcul a été ouvert.
  const [touches, setTouches] = useState<Set<string>>(() => new Set())
  const [toutMontrer, setToutMontrer] = useState(false)
  const toucher = (id: string) => id && !touches.has(id) && setTouches((t) => new Set(t).add(id))
  const visibles = useMemo(
    () => toutMontrer ? erreurs : erreurs.filter((e) =>
      !e.champ || [e.champ, `nom-${e.champ}`, `date-${e.champ}`].some((id) => touches.has(id))),
    [erreurs, touches, toutMontrer],
  )
  // Vider puis remplir : un message identique au précédent est quand même relu.
  const annoncer = useCallback((m: string) => {
    setAnnonce("")
    setTimeout(() => setAnnonce(m), 50)
  }, [])
  const surEtat = useCallback((type: TypeEtat, telecharge: boolean) => setCalcul({ type, telecharge }), [])

  const modifier = useCallback((changement: (s: Saison) => Saison) => setSaison((s) => (s ? changement(s) : s)), [])
  const allerA = useCallback((o: Onglet, champ?: string) => {
    setOnglet(o)
    if (o === "calcul") setToutMontrer(true)
    // Après l'affichage de l'onglet : focus sur le champ fautif, sinon sur le titre de l'onglet.
    setTimeout(() => {
      const cible = champ
        ? (document.getElementById(champ) ?? document.getElementById(`nom-${champ}`) ?? document.getElementById(`date-${champ}`))
        : null
      ;(cible ?? titres.current[o])?.focus()
      if (!cible) window.scrollTo({ top: 0 })
    }, 50)
  }, [])
  const choisir = (s: Saison) => {
    setSaison(s)
    setAccueil(false)
    setTouches(new Set())
    setToutMontrer(false)
    allerA("saison")
  }
  const nouvelle = () => {
    if (enCours) return
    const perdu = RESULTATS.includes(calcul.type) && !calcul.telecharge
      ? " Le calendrier calculé n'a pas été téléchargé : il sera perdu." : ""
    if (confirm(`Commencer une nouvelle saison ? La saison actuelle reste accessible par son lien, si vous l'avez copié.${perdu}`)) {
      setCalcul({ type: "chargement", telecharge: false })
      history.replaceState(null, "", location.pathname)
      setSaison(null)
      setAccueil(true)
    }
  }
  const copierLien = async () => {
    await navigator.clipboard.writeText(location.href)
    toast.success("Lien copié. Il contient toute la saison, indisponibilités comprises.")
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Pas d'ancre : le fragment de l'adresse contient la saison. */}
      <button type="button" onClick={() => document.getElementById("contenu")?.focus()}
        className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded focus:bg-avli-jaune focus:p-2">
        Aller au contenu
      </button>
      <div aria-live="polite" className="sr-only">{annonce}</div>
      <header className="border-b-4 border-avli-cyan bg-avli-noir text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <p className="text-sm uppercase tracking-wide">AVLI</p>
            <h1 className="text-2xl">Planificateur de championnat</h1>
          </div>
          {saison && (
            <div className="flex flex-wrap gap-2">
              <Button size="lg" variant="ghost" disabled={enCours}
                className="h-10 text-white hover:bg-white/15 hover:text-white focus-visible:ring-avli-cyan" onClick={nouvelle}>
                <FilePlus2 aria-hidden /> Nouvelle saison
              </Button>
              <Button size="lg" className="h-10 bg-white text-avli-noir hover:bg-avli-cyan focus-visible:ring-avli-cyan" onClick={copierLien}>
                <Link2 aria-hidden /> Copier le lien de la saison
              </Button>
            </div>
          )}
        </div>
      </header>

      <main id="contenu" tabIndex={-1} className="outline-none mx-auto max-w-6xl space-y-4 px-4 py-6">
        <p className="rounded-lg bg-muted p-3 text-sm">
          La saison reste dans votre navigateur : elle n'est envoyée à aucun serveur (seul le moteur de calcul se télécharge, depuis jsDelivr). Elle est enregistrée dans l'adresse de
          la page ; <strong>partager le lien partage aussi les indisponibilités des équipes</strong>.
        </p>

        {accueil && <Accueil choisir={choisir} />}
        {!saison && !accueil && <p>Chargement…</p>}
        {saison && (
          <Tabs value={onglet} onValueChange={(v) => allerA(v as Onglet)}>
            <TabsList className="h-auto! w-full flex-wrap justify-start gap-1 bg-muted p-1">
              {ONGLETS.map((o, i) => {
                const n = visibles.filter((e) => e.onglet === o.id).length
                return (
                  <TabsTrigger key={o.id} value={o.id} className="h-10 flex-none px-3 data-active:bg-avli-cyan data-active:text-avli-noir">
                    {i + 1}. {o.titre}
                    {n > 0 && (
                      <span className="ml-1 rounded-full bg-destructive px-1.5 text-xs font-bold text-white">
                        {n}<span className="sr-only"> {n === 1 ? "erreur" : "erreurs"}</span>
                      </span>
                    )}
                  </TabsTrigger>
                )
              })}
            </TabsList>
            {ONGLETS.map((o, i) => {
              const props = { saison, modifier, erreurs: visibles.filter((e) => e.onglet === o.id) }
              return (
                <TabsContent key={o.id} value={o.id} keepMounted className="space-y-6 pt-4"
                  onBlur={(e) => toucher((e.target as HTMLElement).id)}>
                  <h2 ref={(el) => { titres.current[o.id] = el }} tabIndex={-1} className="text-xl outline-none">{o.titre}</h2>
                  {o.id === "calcul" ? (
                    <EcranCalcul saison={saison} erreurs={erreurs} visible={onglet === "calcul"} allerA={allerA}
                      annoncer={annoncer} onEtat={surEtat} />
                  ) : (
                    <>
                      {enCours && (
                        <p className="rounded-lg bg-avli-jaune p-3 text-avli-noir">
                          Calcul en cours : la saison ne peut pas être modifiée. Arrêtez le calcul (onglet 6) pour la changer.
                        </p>
                      )}
                      <Verrou.Provider value={enCours}>
                      <fieldset disabled={enCours} className="min-w-0 disabled:opacity-60">
                        <legend className="sr-only">{o.titre}</legend>
                        {o.id === "saison" && <EcranSaison {...props} />}
                        {o.id === "equipes" && <EcranEquipes {...props} />}
                        {o.id === "dates" && <EcranDates {...props} />}
                        {o.id === "contraintes" && <EcranContraintes {...props} />}
                        {o.id === "objectifs" && <EcranObjectifs {...props} />}
                      </fieldset>
                      </Verrou.Provider>
                    </>
                  )}
                  {i < ONGLETS.length - 1 && (
                    <div className="flex justify-end border-t border-border pt-4">
                      <Button size="lg" className="h-11 px-6" onClick={() => allerA(ONGLETS[i + 1].id)}>
                        Suivant : {ONGLETS[i + 1].titre}
                      </Button>
                    </div>
                  )}
                </TabsContent>
              )
            })}
          </Tabs>
        )}
      </main>
      <footer className="mx-auto max-w-6xl border-t border-border px-4 py-4 text-sm text-muted-foreground">
        <a href="https://github.com/avli-tools/planificateur-championnat" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
          Voir le code source sur GitHub
        </a>
      </footer>
      <Toaster position="bottom-center" />
    </div>
  )
}
