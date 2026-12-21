import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { GrilleCalendrier } from "@/components/grille-calendrier"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { ClientMoteur } from "@/calcul/client"
import { casesCalendrier, doitAfficher, heureLisible, planningDe, type RegleSituee } from "@/calcul/grille"
import { etatCalcul, type EtatCalcul, type Pendant } from "@/calcul/etat"
import type { Calendrier as CalendrierMoteur, Evenement, LigneCalendrier, Verification } from "@/calcul/evenements"
import { OBJECTIFS, tempsParObjectif, type Erreur, type Onglet, type Saison } from "@/lib/saison"
import { dureeLisible } from "./objectifs"
import { Section } from "./commun"
import { EcranResultat } from "./resultat"
import { bonusDe, cleSaison as cle, corrigeValide, type CorrigeGarde } from "@/calcul/garde"
import { ListeEtapes } from "./tableaux"

export type TypeEtat = EtatCalcul["type"]

// Le solveur peut se taire plus d'une minute (mesures de l'ADR 003) : on ne parle de
// blocage qu'après dix minutes sans nouvelle.
const SILENCE_INQUIETANT = 10 * 60 * 1000

type Enregistre = { quand: string; saison: string; calendrier: CalendrierMoteur; corrige?: CorrigeGarde }

function lireEnregistre(nom: string): Enregistre | null {
  try {
    const e = JSON.parse(localStorage.getItem(cle(nom)) ?? "null")
    if (!(e && typeof e.saison === "string" && e.calendrier)) return null
    // Un « corrige » mal formé est ignoré : le calendrier calculé reste utilisable.
    return { ...e, corrige: corrigeValide(e.corrige) }
  } catch {
    return null
  }
}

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
  const verificateur = useMemo(
    () => ({
      verifierCalendrier: (page: string, lignes: LigneCalendrier[], corrige: boolean) =>
        client.current!.verifierCalendrier(page, lignes, corrige),
    }),
    [],
  )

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
  // Relu à chaque changement d'écran : l'écran du résultat y écrit la version corrigée.
  useEffect(() => setEnregistre(lireEnregistre(s.nom)), [s.nom, etat.type])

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
    const g = lireEnregistre(s.nom)
    if (
      g?.corrige && !g.corrige.telecharge &&
      !confirm("Une version corrigée à la main est gardée et n'a pas été téléchargée : le nouveau calcul la remplacera. Lancer quand même ?")
    )
      return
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
    if (resultat && !telecharge && !confirm("Le calendrier affiché n'a pas été téléchargé. Il reste gardé dans ce navigateur jusqu'au prochain calcul. Recommencer quand même ?"))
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
              Un calendrier du {enregistre.quand} pour la saison « {s.nom} » est gardé dans ce navigateur
              {enregistre.corrige ? `, avec une version corrigée à la main le ${enregistre.corrige.quand}` : ""}.
            </p>
            {enregistre.saison !== page && (
              <p className="text-sm">Il a été calculé pour une autre version de la saison que celle ouverte ici.</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="lg"
                onClick={() => {
                  const g = lireEnregistre(s.nom) ?? enregistre
                  setEnregistre(g)
                  setTelecharge(!!g.corrige?.telecharge)
                  envoyer({ type: "afficher_garde", saison: g.saison, calendrier: g.calendrier, quand: g.quand })
                }}>
                L'afficher
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => {
                  const quoi = enregistre.corrige ? "Jeter ce calendrier et sa version corrigée ?" : "Jeter ce calendrier ?"
                  if (!confirm(`${quoi} Ils ne pourront pas être récupérés.`)) return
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
        <GrilleEnDirect saison={etat.saison} calendrier={etat.calendrier} maintenant={maintenant} />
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

  // termine, arrete ou garde : un calendrier valable, corrigeable (ADR 004).
  return (
    <EcranResultat
      key={etat.type === "garde" ? `garde-${etat.quand}` : `calcul-${etat.requete}`}
      type={etat.type}
      saisonCalcul={etat.saison}
      page={page}
      calendrier={etat.calendrier}
      etapes={etat.type === "garde" ? undefined : etat.etapes}
      optimal={etat.type === "termine" ? etat.optimal : undefined}
      message={etat.type === "arrete" ? etat.message : undefined}
      quand={etat.type === "garde" ? etat.quand : undefined}
      corrigeGarde={etat.type === "garde" && enregistre?.saison === etat.saison ? enregistre.corrige : undefined}
      client={verificateur}
      annoncer={annoncer}
      telecharge={telecharge}
      setTelecharge={setTelecharge}
      recommencer={recommencer}
      visible={visible}
      titre={(texte) => titreEtat(texte)}
    />
  )
}

/** Le meilleur calendrier trouvé, affiché au plus toutes les cinq secondes au tic de
 *  l'horloge de l'écran, avec un fondu sur les cases qui changent (ADR 004, section 3). */
export function GrilleEnDirect({ saison, calendrier, maintenant }: {
  saison: string
  calendrier: CalendrierMoteur | null
  maintenant: number
}) {
  const s: Saison = useMemo(() => JSON.parse(saison), [saison])
  const [affiche, setAffiche] = useState<{ calendrier: CalendrierMoteur; quand: number; premier: boolean } | null>(null)
  const [fige, setFige] = useState(false)
  // La phase « provisoire » (saison impossible) n'est pas montrée en direct.
  const recu = calendrier && calendrier.phase !== "provisoire" ? calendrier : null
  // Mis à jour pendant le rendu (motif « état dérivé » de React) : chaque tic de
  // l'horloge rend l'écran, et le plus récent s'affiche si cinq secondes sont passées.
  if (!fige && recu && recu !== affiche?.calendrier && doitAfficher(affiche?.quand ?? null, maintenant))
    setAffiche({ calendrier: recu, quand: maintenant, premier: affiche === null })
  const cases = useMemo(
    () => casesCalendrier(s, planningDe(affiche?.calendrier.lignes ?? []), [], bonusDe(affiche?.calendrier.lignes ?? [])),
    [s, affiche],
  )
  const heure = affiche ? heureLisible(new Date(affiche.quand)) : ""
  return (
    <Section titre="Meilleur calendrier trouvé">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm">
          {!affiche
            ? "La grille se remplira dès le premier calendrier valable."
            : fige
              ? `Figée à ${heure} ; le calcul continue.`
              : `Meilleur calendrier trouvé, affiché à ${heure}.`}
        </p>
        {affiche && (
          <Button size="lg" variant="outline" onClick={() => setFige(!fige)}>
            {fige ? "Reprendre l'affichage" : "Figer la grille"}
          </Button>
        )}
      </div>
      <GrilleCalendrier saison={s} cases={cases} regles={AUCUNE} mode="lecture" choisies={VIDE} fondu={!!affiche && !affiche.premier} />
    </Section>
  )
}
const VIDE = new Set<string>()
const AUCUNE: RegleSituee[] = []

