import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ClientMoteur } from "@/calcul/client"
import { etatCalcul, type EtapeVue, type EtatCalcul, type Pendant, type Statut } from "@/calcul/etat"
import type { Calendrier as CalendrierMoteur, Evenement, LigneCalendrier, Verification } from "@/calcul/evenements"
import { telecharger } from "@/lib/fichiers"
import { OBJECTIFS, jourSemaine, lireDate, tempsParObjectif, type Erreur, type Onglet, type Saison } from "@/lib/saison"
import { dureeLisible } from "./objectifs"
import { Section } from "./commun"

export type TypeEtat = EtatCalcul["type"]

const STATUT: Record<Statut, string> = {
  a_venir: "à venir",
  en_cours: "en cours",
  a_la_fin: "valeur mesurée à la fin du calcul",
  prouve: "certain d'être le meilleur",
  meilleur: "meilleur trouvé dans le temps imparti",
  interrompu: "interrompu",
  non_traite: "non traité : temps écoulé",
}
// Les objectifs « chaque équipe » additionnent l'écart de chaque équipe.
const UNITE: Record<string, string> = {
  ecart_matchs: " jours",
  ecart_engagements: " jours",
  ecart_matchs_equipes: " jours, cumulés sur les équipes",
  ecart_engagements_equipes: " jours, cumulés sur les équipes",
}
// Le solveur peut se taire plus d'une minute (mesures de l'ADR 003) : on ne parle de
// blocage qu'après dix minutes sans nouvelle.
const SILENCE_INQUIETANT = 10 * 60 * 1000

/** Une clé par nom de saison : l'adresse github.io est partagée avec d'autres outils. */
const cle = (nom: string) => `planificateur-championnat:${nom}`
type Enregistre = { quand: string; saison: string; calendrier: CalendrierMoteur }

function lireEnregistre(nom: string): Enregistre | null {
  try {
    const e = JSON.parse(localStorage.getItem(cle(nom)) ?? "null")
    return e && typeof e.saison === "string" && e.calendrier ? e : null
  } catch {
    return null
  }
}

const valeurLisible = (nom: string, v: number | null | undefined) =>
  v === null || v === undefined
    ? "–"
    : v.toLocaleString("fr-CH", { maximumFractionDigits: 1 }) + (UNITE[nom] ?? "")

const creerWorker = () => new Worker(new URL("../calcul/moteur.worker.ts", import.meta.url), { type: "module" })

export function EcranCalcul({ saison: s, erreurs, visible, allerA, annoncer, onEtat }: {
  saison: Saison
  erreurs: Erreur[]
  visible: boolean
  allerA: (o: Onglet, champ?: string) => void
  annoncer: (message: string) => void
  onEtat: (type: TypeEtat, telecharge: boolean) => void
}) {
  const [etat, envoyer] = useReducer(etatCalcul, { type: "chargement" })
  const [verification, setVerification] = useState<Verification | null>(null)
  const [telecharge, setTelecharge] = useState(false)
  const [maintenant, setMaintenant] = useState(() => Date.now())
  const [veille, setVeille] = useState("")
  const [enregistre, setEnregistre] = useState<Enregistre | null>(() => lireEnregistre(s.nom))
  const [chargementLong, setChargementLong] = useState(false)
  const verrou = useRef<WakeLockSentinel | null>(null)
  const titre = useRef<HTMLHeadingElement>(null)
  const page = JSON.stringify(s)

  // Une panne passe toujours par l'action « panne » : celle d'un chargement ou d'une
  // vérification n'appartient à aucun calcul, mais doit s'afficher.
  const typeEtat = useRef(etat.type)
  typeEtat.current = etat.type
  const ecouter = useCallback((e: Evenement) => {
    if (e.type === "panne") {
      // La demande 0 est le chargement du moteur, quel que soit l'état de l'écran.
      const t = typeEtat.current
      const pendant: Pendant =
        e.requete === 0 ? "chargement" : t === "en_cours" ? "calcul" : "verification"
      envoyer({ type: "panne", message: e.message, pendant })
    } else envoyer({ type: "evenement", evenement: e, maintenant: Date.now() })
  }, [])
  const client = useRef<ClientMoteur | null>(null)
  client.current ??= new ClientMoteur(creerWorker, ecouter)

  useEffect(() => () => client.current?.fermer(), [])

  // Le moteur (une trentaine de Mo, gardés en cache) n'est chargé qu'à l'ouverture de l'onglet.
  useEffect(() => {
    if (visible && etat.type === "chargement") client.current!.charger()
  }, [visible, etat.type])

  // Vérification Python de la saison, une fois la saisie calmée, dans tous les états d'avant lancement.
  const avantLancement = etat.type === "pret" || etat.type === "sans_resultat" || etat.type === "refusee"
  useEffect(() => {
    if (!avantLancement || erreurs.length > 0) return
    setVerification(null)
    let perimee = false // une réponse arrivée après une nouvelle saisie est ignorée
    const t = setTimeout(() => {
      client.current!.verifier(page).then((v) => v && !perimee && setVerification(v))
    }, 400)
    return () => {
      perimee = true
      clearTimeout(t)
    }
  }, [page, avantLancement, erreurs.length])

  // Le meilleur calendrier est gardé dans ce navigateur à chaque amélioration.
  const calendrier = etat.type === "en_cours" ? etat.calendrier : null
  const saisonCalculee = etat.type === "en_cours" ? etat.saison : ""
  useEffect(() => {
    if (!calendrier || calendrier.phase === "provisoire") return
    const sauve: Enregistre = { quand: new Date().toLocaleString("fr-CH"), saison: saisonCalculee, calendrier }
    try {
      localStorage.setItem(cle(JSON.parse(saisonCalculee).nom), JSON.stringify(sauve))
      setEnregistre(sauve)
    } catch {
      // stockage plein ou refusé : le calendrier reste affiché et téléchargeable
    }
  }, [calendrier, saisonCalculee])
  useEffect(() => setEnregistre(lireEnregistre(s.nom)), [s.nom])

  useEffect(() => onEtat(etat.type, telecharge), [etat.type, telecharge, onEtat])
  const premier = useRef(true)
  useEffect(() => {
    if (premier.current) {
      premier.current = false
      return
    }
    titre.current?.focus()
  }, [etat.type])

  // Annonces et notification de fin.
  const nomSaison = s.nom
  useEffect(() => {
    if (etat.type === "termine") {
      annoncer("Calendrier prêt.")
      if ("Notification" in window && Notification.permission === "granted")
        new Notification("Planificateur : calendrier prêt", { body: nomSaison })
    } else if (etat.type === "impossible") annoncer("Aucun calendrier ne respecte toutes les règles.")
    else if (etat.type === "panne") annoncer("Le moteur de calcul s'est arrêté.")
  }, [etat.type, annoncer, nomSaison])
  const courante = etat.type === "en_cours" ? etat.courante : 0
  const nbEtapes = etat.type === "en_cours" ? etat.etapes.length : 0
  const nomCourant = etat.type === "en_cours" ? etat.nomCourant : ""
  useEffect(() => {
    if (courante > 0) annoncer(`Étape ${courante} sur ${nbEtapes} : ${OBJECTIFS[nomCourant]?.libelle ?? nomCourant}.`)
  }, [courante, nbEtapes, nomCourant, annoncer])

  useEffect(() => {
    if (etat.type !== "en_cours") return
    const t = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(t)
  }, [etat.type])

  // Un chargement qui ne répond pas (connexion qui pend) est signalé après une minute.
  useEffect(() => {
    setChargementLong(false)
    if (etat.type !== "chargement" || !visible) return
    const t = setTimeout(() => setChargementLong(true), 60_000)
    return () => clearTimeout(t)
  }, [etat.type, visible])

  const silencieux = etat.type === "en_cours" && maintenant - etat.derniereNouvelle > SILENCE_INQUIETANT
  useEffect(() => {
    if (silencieux) annoncer("Aucune nouvelle du calcul depuis plus de dix minutes.")
  }, [silencieux, annoncer])

  // Garder l'écran allumé ; le navigateur libère ce verrou dès que la page passe en arrière-plan,
  // il est donc redemandé à chaque retour au premier plan.
  useEffect(() => {
    if (etat.type !== "en_cours") return
    if (!("wakeLock" in navigator)) {
      setVeille("Ce navigateur ne peut pas empêcher la mise en veille : réglez-la vous-même.")
      return
    }
    const demander = () => {
      if (document.visibilityState !== "visible") {
        setVeille("Page en arrière-plan : la mise en veille n'est plus bloquée par la page.")
        return
      }
      navigator.wakeLock.request("screen").then(
        (v) => {
          verrou.current = v
          setVeille("L'écran restera allumé tant que cette page est au premier plan.")
        },
        () => setVeille("La mise en veille n'a pas pu être bloquée : réglez-la vous-même."),
      )
    }
    demander()
    document.addEventListener("visibilitychange", demander)
    return () => {
      document.removeEventListener("visibilitychange", demander)
      verrou.current?.release()
      verrou.current = null
    }
  }, [etat.type])

  const actifs = verification ? verification.objectifs.filter((o) => o.actif).map((o) => o.nom) : s.objectifs
  const budget = tempsParObjectif(s.duree, actifs.length)
  const erreursPython = verification?.erreurs ?? []
  const bloquant = erreurs.length > 0 || erreursPython.length > 0 || (verification?.problemes_certains.length ?? 0) > 0

  const lancer = () => {
    setTelecharge(false)
    const requete = client.current!.lancer(page, s.duree)
    envoyer({ type: "lancer", requete, saison: page, objectifs: actifs, maintenant: Date.now() })
    annoncer("Calcul lancé.")
  }
  const arreter = () => {
    if (etat.type !== "en_cours") return
    if (!etat.calendrier && !confirm("Aucun calendrier n'a encore été trouvé. Arrêter quand même ?")) return
    client.current!.arreter()
    envoyer({ type: "arreter" })
    annoncer(etat.calendrier ? "Calcul arrêté : meilleur calendrier gardé." : "Calcul arrêté avant qu'un calendrier soit trouvé.")
  }
  const recommencer = () => {
    const resultat = etat.type === "termine" || etat.type === "arrete"
    if (resultat && !telecharge && !confirm("Le calendrier n'a pas été téléchargé : il sera perdu. Recommencer quand même ?"))
      return
    if (etat.type === "panne") client.current!.arreter()
    envoyer({ type: "recommencer" })
  }
  const prevenir = async () => {
    if (!("Notification" in window)) return
    const r = await Notification.requestPermission()
    annoncer(r === "granted" ? "Une notification s'affichera à la fin du calcul." : "Notifications refusées par le navigateur.")
  }
  const titreEtat = (texte: string, classe = "") => (
    <h3 ref={titre} tabIndex={-1} className={"text-lg outline-none " + classe}>
      {texte}
    </h3>
  )

  if (etat.type === "chargement") {
    return (
      <div className="space-y-3" aria-busy="true">
        {titreEtat("Chargement du moteur de calcul")}
        <p>
          Le moteur (Python et le solveur HiGHS, une trentaine de Mo) se télécharge une fois, puis reste dans le cache
          du navigateur. La saison, elle, ne quitte jamais cet ordinateur.
        </p>
        {chargementLong && (
          <div className="rounded-lg border-2 border-avli-noir p-3" role="status">
            <p>
              Le chargement prend plus d'une minute. Vérifiez la connexion : le moteur se télécharge depuis jsDelivr.
            </p>
            <Button
              size="lg"
              className="mt-2"
              onClick={() => {
                client.current!.arreter()
                client.current!.charger()
                setChargementLong(false)
              }}>
              Recharger le moteur
            </Button>
          </div>
        )}
      </div>
    )
  }

  if (etat.type === "panne") {
    // Le message Python est une trace complète : sa dernière ligne dit l'essentiel.
    const lignes = etat.message.trim().split("\n")
    const resume = lignes[lignes.length - 1]
    const explication = {
      chargement:
        "Le moteur n'a pas pu être chargé. Il se télécharge depuis jsDelivr : vérifiez la connexion, puis rechargez-le.",
      verification:
        "La vérification de la saison a échoué : c'est un défaut de l'outil, pas de votre saison. Rechargez le moteur ; si l'arrêt revient, signalez-le avec ce message.",
      calcul:
        "Le calcul s'est arrêté avant qu'un calendrier soit trouvé. Rechargez le moteur et relancez ; si l'arrêt revient, signalez-le avec ce message.",
    }[etat.pendant]
    return (
      <div className="space-y-3">
        {titreEtat("Le moteur de calcul s'est arrêté", "text-destructive")}
        <p>{explication}</p>
        <p className="text-sm">Message : {resume}</p>
        {lignes.length > 1 && (
          <details className="text-sm">
            <summary>Détails techniques</summary>
            <pre className="overflow-x-auto rounded bg-muted p-2 whitespace-pre-wrap">{etat.message}</pre>
          </details>
        )}
        <Button size="lg" onClick={recommencer}>
          Recharger le moteur
        </Button>
      </div>
    )
  }

  if (etat.type === "pret" || etat.type === "sans_resultat" || etat.type === "refusee") {
    // Les erreurs de la page d'abord ; puis la dernière vérification Python, plus récente qu'un refus.
    const erreursVisibles =
      erreurs.length > 0
        ? erreurs.map((e) => ({ texte: e.texte, onglet: e.onglet, champ: e.champ }))
        : (verification ? erreursPython : etat.type === "refusee" ? etat.erreurs : []).map((e) => ({
            texte: e.message,
            onglet: e.onglet as Onglet,
            champ: undefined,
          }))
    return (
      <div className="space-y-6">
        {titreEtat(
          etat.type === "sans_resultat"
            ? etat.cause === "temps"
              ? "Temps écoulé sans calendrier"
              : "Calcul arrêté sans calendrier"
            : "Avant de lancer",
        )}
        {etat.type === "sans_resultat" && etat.cause === "temps" && (
          <div className="space-y-2">
            <p>Aucun calendrier n'a été trouvé dans le temps donné. Choisissez une durée plus longue, puis relancez.</p>
            <Button size="lg" variant="outline" onClick={() => allerA("objectifs")}>
              Choisir une durée plus longue
            </Button>
          </div>
        )}
        {etat.type === "sans_resultat" && etat.cause === "arret" && (
          <p>Le calcul a été arrêté avant qu'un calendrier soit trouvé. Relancez-le quand vous voulez.</p>
        )}
        {enregistre && (
          <div className="rounded-lg border-2 border-avli-noir p-3">
            <p>
              Un calendrier du {enregistre.quand} pour la saison « {s.nom} » est gardé dans ce navigateur.
            </p>
            {enregistre.saison !== page && (
              <p className="text-sm">Il a été calculé pour une autre version de la saison que celle ouverte ici.</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="lg"
                onClick={() => {
                  setTelecharge(false)
                  envoyer({ type: "afficher_garde", ...enregistre })
                }}>
                L'afficher
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => {
                  if (!confirm("Jeter ce calendrier ? Il ne pourra pas être récupéré.")) return
                  localStorage.removeItem(cle(s.nom))
                  setEnregistre(null)
                }}>
                Le jeter
              </Button>
            </div>
          </div>
        )}
        <ul className="list-disc space-y-1 pl-5">
          <li>
            {s.equipes.length} équipes, {s.matchsParEquipe} matchs chacune
          </li>
          <li>
            {s.dates.length} dates, dont {s.dates.filter((d) => d.reserve).length} de réserve
          </li>
          <li>
            {actifs.length} objectifs{verification ? "" : " (estimation)"}, au plus {dureeLisible(actifs.length * budget)}{" "}
            de calcul
          </li>
        </ul>
        {erreursVisibles.length > 0 ? (
          <div className="rounded-lg border-2 border-destructive p-3">
            <p className="font-medium text-destructive">
              Corrigez d'abord {erreursVisibles.length === 1 ? "cette erreur" : `ces ${erreursVisibles.length} erreurs`} :
            </p>
            <ul className="mt-1 space-y-2 text-sm">
              {erreursVisibles.map((e, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-2">
                  <span id={`erreur-${i}`}>{e.texte}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-7"
                    aria-describedby={`erreur-${i}`}
                    onClick={() => allerA(e.onglet, e.champ)}>
                    Corriger
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm" role="status">
            {!verification
              ? "Vérification de la saison…"
              : verification.problemes_certains.length > 0
                ? "La saison est impossible : voir ci-dessous."
                : "Aucune erreur : le calcul peut commencer."}
          </p>
        )}
        {verification && verification.problemes_certains.length > 0 && (
          <div className="rounded-lg border-2 border-destructive p-3">
            <p className="font-medium">Cette saison est impossible, sans même lancer le calcul. Corrigez d'abord :</p>
            <ul className="mt-1 list-disc pl-5 text-sm">
              {verification.problemes_certains.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        )}
        {verification && verification.avertissements.length > 0 && (
          <ul className="list-disc pl-5 text-sm">
            {verification.avertissements.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        )}
        <Button size="lg" className="h-11 px-6 text-base" disabled={bloquant || !verification} onClick={lancer}>
          Lancer le calcul
        </Button>
      </div>
    )
  }

  if (etat.type === "en_cours") {
    const n = etat.etapes.length
    const i = Math.max(1, etat.courante)
    const dansEtape = (maintenant - etat.debutEtape) / 1000
    const ecoule = (maintenant - etat.debut) / 1000
    const restant = Math.max(0, (etat.secondesRestantes ?? n * budget) - dansEtape)
    const silence = maintenant - etat.derniereNouvelle
    const valeurTexte = `Étape ${i} sur ${n}, au plus ${dureeLisible(restant)} restantes`
    return (
      <div className="space-y-6">
        {titreEtat("Calcul en cours")}
        <div className="rounded-lg bg-avli-jaune p-4 text-avli-noir">
          <p className="font-bold">Gardez l'ordinateur allumé et cette page ouverte.</p>
          <p className="text-sm">La mise en veille suspend le calcul. {veille}</p>
          {"Notification" in window && Notification.permission === "default" && (
            <Button variant="outline" size="lg" className="mt-2 border-avli-noir bg-white" onClick={prevenir}>
              Me prévenir à la fin du calcul
            </Button>
          )}
        </div>
        <p className="font-medium">
          {etat.courante === 0
            ? "Préparation du calcul"
            : `Étape ${i} sur ${n} : ${OBJECTIFS[etat.nomCourant]?.libelle ?? etat.nomCourant}`}
        </p>
        <Progress
          value={(ecoule / Math.max(1, ecoule + restant)) * 100}
          getAriaValueText={() => valeurTexte}
          aria-label="Progression du calcul"
          className="[&_[data-slot=progress-track]]:h-2"
        />
        <p className="text-sm">
          Écoulé : {dureeLisible(ecoule)}. Il reste <strong>au plus {dureeLisible(restant)}</strong>
          {etat.calendrier ? " ; un calendrier valable est déjà trouvé." : "."}
        </p>
        <p className="text-sm text-muted-foreground">
          Dernière nouvelle du calcul : {new Date(etat.derniereNouvelle).toLocaleTimeString("fr-CH")}. Le moteur peut
          rester silencieux une minute ou deux.
        </p>
        {silencieux && (
          <p className="rounded-lg border-2 border-avli-noir p-3 text-sm">
            Aucune nouvelle depuis {dureeLisible(silence / 1000)}. Si l'ordinateur s'est mis en veille, le calcul a été
            suspendu. Vous pouvez attendre ou arrêter : le meilleur calendrier trouvé est gardé.
          </p>
        )}
        <ListeEtapes etapes={etat.etapes} />
        <Button size="lg" variant="outline" className="h-11 border-2 border-avli-noir" onClick={arreter}>
          Arrêter et garder le meilleur calendrier trouvé
        </Button>
      </div>
    )
  }

  if (etat.type === "impossible") {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border-2 border-destructive p-4">
          {titreEtat("Aucun calendrier ne respecte toutes les règles", "text-destructive")}
          {etat.problemes.length > 0 ? (
            <ul className="mt-2 list-disc pl-5">
              {etat.problemes.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2">
              Le solveur a prouvé qu'aucun calendrier n'est possible, sans trouver de cause simple. Revoyez les
              indisponibilités, les présences imposées et les matchs fixés (onglet 4), ou relâchez une règle de l'onglet
              1.
            </p>
          )}
          <p className="mt-3 text-sm">
            La recherche des changements qui suffiraient, et le calendrier provisoire, arrivent dans une prochaine
            version.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button size="lg" variant="outline" onClick={() => allerA("contraintes")}>
            Voir les contraintes
          </Button>
          <Button size="lg" variant="ghost" onClick={recommencer}>
            Revenir au lancement
          </Button>
        </div>
      </div>
    )
  }

  // termine, arrete ou garde : un calendrier valable, lu sur la saison de son calcul.
  const c: Saison = JSON.parse(etat.saison)
  const change = etat.saison !== page
  const cal = etat.calendrier
  const entete =
    etat.type === "garde"
      ? `Calendrier gardé du ${etat.quand}`
      : etat.type === "arrete"
        ? "Calcul arrêté : voici le meilleur calendrier trouvé"
        : "Calendrier prêt"
  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-avli-cyan p-4 text-avli-noir">
        {titreEtat(entete)}
        <p className="text-sm">Il respecte toutes les règles obligatoires. Téléchargez-le avant de quitter la page.</p>
        {etat.type === "arrete" && etat.message && (
          <p className="text-sm">Le moteur s'est arrêté : {etat.message.trim().split("\n").pop()}</p>
        )}
        {etat.type === "termine" && !etat.optimal && (
          <p className="text-sm">
            Tous les objectifs n'ont pas pu être prouvés les meilleurs dans le temps donné : voir le détail ci-dessous. Une
            durée plus longue peut donner un meilleur calendrier.
          </p>
        )}
      </div>
      {change && (
        <p className="rounded-lg border-2 border-avli-noir p-3">
          La saison a changé depuis ce calcul : ce calendrier ne tient pas compte des modifications. Relancez le calcul
          pour en tenir compte.
        </p>
      )}
      {etat.type !== "garde" && <ListeEtapes etapes={etat.etapes} valeurs={cal.valeurs} />}
      <div className="flex flex-wrap gap-3">
        <Button
          size="lg"
          className="h-11 px-6 text-base"
          onClick={() => {
            telecharger(`${c.nom}.csv`, cal.csv, "text/csv")
            setTelecharge(true)
          }}>
          Télécharger le CSV (tableur)
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="h-11"
          onClick={() => {
            telecharger(`${c.nom}.md`, cal.markdown, "text/markdown")
            setTelecharge(true)
          }}>
          Télécharger le Markdown
        </Button>
      </div>
      <Calendrier saison={c} lignes={cal.lignes} titre="Calendrier" />
      <ParEquipe saison={c} lignes={cal.lignes} />
      <div className="border-t border-border pt-4">
        <Button size="lg" variant="ghost" className="h-11" onClick={recommencer}>
          Recommencer un calcul
        </Button>
      </div>
    </div>
  )
}

function Calendrier({ saison: s, lignes, titre }: { saison: Saison; lignes: LigneCalendrier[]; titre: string }) {
  const nom = (id: string) => s.equipes.find((e) => e.id === id)?.nom ?? ""
  const lieu = (id: string) => s.dates.find((d) => d.id === id)?.lieu ?? ""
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
              {s.avecAide && <TableHead>Équipe aide</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lignes.map((l, k) => (
              <TableRow key={k}>
                <TableCell>{l.texte}</TableCell>
                <TableCell>{jourSemaine(l.texte)}</TableCell>
                <TableCell>{lieu(l.date)}</TableCell>
                <TableCell>{nom(l.equipe1)}</TableCell>
                <TableCell>
                  {nom(l.equipe2)}
                  {l.bonus && (
                    <span className="ml-2 rounded bg-avli-jaune px-1.5 text-xs font-bold text-avli-noir">match bonus</span>
                  )}
                </TableCell>
                {s.avecAide && <TableCell>{nom(l.aide)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

function ParEquipe({ saison: s, lignes }: { saison: Saison; lignes: LigneCalendrier[] }) {
  const jours = (a: string, b: string) => Math.round((+lireDate(b)! - +lireDate(a)!) / 86400000)
  return (
    <Section titre="Par équipe">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Équipe</TableHead>
              <TableHead>Matchs</TableHead>
              {s.avecAide && <TableHead>Aides</TableHead>}
              <TableHead>Plus petit écart entre deux matchs</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.equipes.map((e) => {
              const matchs = lignes.filter((l) => l.equipe1 === e.id || l.equipe2 === e.id).map((l) => l.texte)
              const ecarts = matchs.slice(1).map((d, k) => jours(matchs[k], d))
              const aides = new Set(lignes.filter((l) => l.aide === e.id).map((l) => l.date)).size
              return (
                <TableRow key={e.id}>
                  <TableCell>{e.nom}</TableCell>
                  <TableCell>{matchs.join(", ")}</TableCell>
                  {s.avecAide && <TableCell>{aides}</TableCell>}
                  <TableCell>{ecarts.length ? `${Math.min(...ecarts)} jours` : "–"}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

function ListeEtapes({ etapes, valeurs }: { etapes: EtapeVue[]; valeurs?: Record<string, number> }) {
  return (
    <ol className="space-y-1">
      {etapes.map((e, k) => {
        // Les valeurs du calendrier affiché d'abord : celui du solveur peut différer (ADR 001).
        const v = valeurs?.[e.nom] ?? e.valeur
        return (
          <li key={e.nom} className="flex flex-wrap items-baseline gap-x-2">
            <span className="w-6 text-right" aria-hidden>
              {k + 1}
            </span>
            <span className={e.statut === "a_venir" ? "text-muted-foreground" : e.statut === "en_cours" ? "font-bold" : ""}>
              {OBJECTIFS[e.nom]?.libelle ?? e.nom}
            </span>
            <span className="text-sm text-muted-foreground">
              : {STATUT[e.statut]}
              {v !== undefined && e.statut !== "a_venir" && `, ${valeurLisible(e.nom, v)}`}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
