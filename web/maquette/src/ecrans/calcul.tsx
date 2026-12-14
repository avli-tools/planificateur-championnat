import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  OBJECTIFS, jourSemaine, lireDate, sansDonnees, tempsParObjectif,
  type Erreur, type Onglet, type Saison,
} from "@/lib/saison"
import { calendrierFictif, csv, markdown, telecharger, type Ligne } from "@/lib/simulation"
import { dureeLisible } from "./objectifs"
import { Section } from "./commun"

type Statut = "a_venir" | "en_cours" | "prouve" | "meilleur" | "interrompu"
type Etape = { nom: string; statut: Statut; valeur?: string; duree?: number }
export type TypeEtat = "pret" | "en_cours" | "termine" | "arrete_vide" | "impossible"
type Etat =
  | { type: "pret" }
  | { type: "en_cours"; saison: Saison; etapes: Etape[]; courante: number; ecoule: number; report: number; debut: number; lignes: Ligne[] | null }
  | { type: "termine"; saison: Saison; etapes: Etape[]; arrete: boolean; restaure?: string; lignes: Ligne[] }
  | { type: "arrete_vide" }
  | { type: "impossible"; saison: Saison; lignes: Ligne[] }

// Maquette : une étape simulée dure SIMULATION ms ; les durées affichées sont celles d'un calcul réel plausible.
const SIMULATION = 4000
const VALEURS = ["12 jours", "206 jours", "36", "608", "5 jours", "136 jours", "0", "0", "3"]
const STATUT: Record<Statut, string> = {
  a_venir: "à venir",
  en_cours: "en cours",
  prouve: "certain d'être le meilleur",
  meilleur: "meilleur trouvé dans le temps imparti",
  interrompu: "interrompu",
}
const CLE = "planificateur-dernier-calendrier"
type Enregistre = { quand: string; saison: Saison; etape: number; total: number; lignes: Ligne[] }

export function EcranCalcul({ saison: s, erreurs, allerA, modifier, annoncer, onEtat }: {
  saison: Saison
  erreurs: Erreur[]
  allerA: (o: Onglet, champ?: string) => void
  modifier: (changement: (s: Saison) => Saison) => void
  annoncer: (message: string) => void
  onEtat: (type: TypeEtat, telecharge: boolean) => void
}) {
  const [etat, setEtat] = useState<Etat>({ type: "pret" })
  const [telecharge, setTelecharge] = useState(false)
  const [maintenant, setMaintenant] = useState(() => Date.now())
  const [veille, setVeille] = useState("")
  const [enregistre, setEnregistre] = useState<Enregistre | null>(() => {
    try {
      const e = JSON.parse(localStorage.getItem(CLE) ?? "null")
      return e && typeof e.saison === "object" ? e : null
    } catch { return null }
  })
  const verrou = useRef<WakeLockSentinel | null>(null)
  const titre = useRef<HTMLHeadingElement>(null)
  const actifs = s.objectifs.filter((n) => !sansDonnees(s, n))
  const budget = tempsParObjectif(s.duree, actifs.length)

  useEffect(() => onEtat(etat.type, telecharge), [etat.type, telecharge, onEtat])
  // Après chaque changement d'état, le focus va au titre de l'état (sauf au tout début).
  const premier = useRef(true)
  useEffect(() => {
    if (premier.current) { premier.current = false; return }
    titre.current?.focus()
  }, [etat.type])

  // Fin d'une étape simulée.
  useEffect(() => {
    if (etat.type !== "en_cours") return
    const t = setTimeout(() => {
      const i = etat.courante
      const derniere = i === etat.etapes.length - 1
      const reel = derniere ? budget + etat.report : Math.round(budget * (0.05 + 0.1 * i))
      const etapes = etat.etapes.map((e, k) =>
        k === i ? { ...e, statut: derniere ? ("meilleur" as const) : ("prouve" as const), valeur: VALEURS[k], duree: reel }
          : k === i + 1 ? { ...e, statut: "en_cours" as const } : e,
      )
      const lignes = calendrierFictif(etat.saison)
      // Le meilleur calendrier est gardé dans ce navigateur à la fin de chaque étape, avec la saison calculée.
      const sauve: Enregistre = { quand: new Date().toLocaleString("fr-CH"), saison: etat.saison, etape: i + 1, total: etapes.length, lignes }
      localStorage.setItem(CLE, JSON.stringify(sauve))
      setEnregistre(sauve)
      if (derniere) {
        setEtat({ type: "termine", saison: etat.saison, etapes, arrete: false, lignes })
        annoncer("Calendrier prêt.")
        if ("Notification" in window && Notification.permission === "granted")
          new Notification("Planificateur : calendrier prêt", { body: etat.saison.nom })
      } else {
        setEtat({ ...etat, etapes, courante: i + 1, ecoule: etat.ecoule + reel, report: etat.report + budget - reel, debut: Date.now(), lignes })
        annoncer(`Étape ${i + 2} sur ${etapes.length} : ${OBJECTIFS[etapes[i + 1].nom].libelle}.`)
      }
    }, SIMULATION)
    return () => clearTimeout(t)
  }, [etat, budget, annoncer])

  // Signe de vie : l'affichage avance chaque seconde pendant le calcul.
  useEffect(() => {
    if (etat.type !== "en_cours") return
    const t = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(t)
  }, [etat.type])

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
          v.addEventListener("release", () => document.visibilityState !== "visible" &&
            setVeille("Page en arrière-plan : la mise en veille n'est plus bloquée par la page."))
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

  const lancer = () => {
    setTelecharge(false)
    setEtat({
      type: "en_cours",
      saison: s,
      etapes: actifs.map((nom, i) => ({ nom, statut: i === 0 ? "en_cours" : "a_venir" })),
      courante: 0, ecoule: 0, report: 0, debut: Date.now(), lignes: null,
    })
    annoncer(`Calcul lancé. Étape 1 sur ${actifs.length}.`)
  }
  const arreter = () => {
    if (etat.type !== "en_cours") return
    if (!etat.lignes) {
      if (!confirm("Aucun calendrier n'a encore été trouvé. Arrêter quand même ?")) return
      setEtat({ type: "arrete_vide" })
      annoncer("Calcul arrêté avant qu'un calendrier soit trouvé.")
      return
    }
    const etapes = etat.etapes.map((e) => (e.statut === "en_cours" ? { ...e, statut: "interrompu" as const } : e))
    setEtat({ type: "termine", saison: etat.saison, etapes, arrete: true, lignes: etat.lignes })
    annoncer("Calcul arrêté : meilleur calendrier gardé.")
  }
  const recommencer = () => {
    if (!telecharge && !confirm("Le calendrier n'a pas été téléchargé : il sera perdu. Recommencer quand même ?")) return
    setEtat({ type: "pret" })
  }
  const prevenir = async () => {
    if (!("Notification" in window)) return
    const r = await Notification.requestPermission()
    annoncer(r === "granted" ? "Une notification s'affichera à la fin du calcul." : "Notifications refusées par le navigateur.")
  }

  if (etat.type === "pret" || etat.type === "arrete_vide") {
    return (
      <div className="space-y-6">
        <h3 ref={titre} tabIndex={-1} className="text-lg outline-none">
          {etat.type === "arrete_vide" ? "Calcul arrêté avant qu'un calendrier soit trouvé" : "Avant de lancer"}
        </h3>
        {etat.type === "arrete_vide" && (
          <p>Relancez le calcul et laissez-le tourner au moins jusqu'à la fin de la première étape.</p>
        )}
        {enregistre && (
          <div className="rounded-lg border-2 border-avli-noir p-3">
            <p>
              Un calendrier du {enregistre.quand} (saison « {enregistre.saison.nom} », étape {enregistre.etape} sur{" "}
              {enregistre.total}) est gardé dans ce navigateur.
            </p>
            {JSON.stringify(enregistre.saison) !== JSON.stringify(s) && (
              <p className="text-sm">Il a été calculé pour une autre version de la saison que celle ouverte ici.</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="lg" onClick={() => setEtat({ type: "termine", saison: enregistre.saison, etapes: [], arrete: true, restaure: enregistre.quand, lignes: enregistre.lignes })}>
                L'afficher
              </Button>
              <Button size="lg" variant="outline" onClick={() => {
                if (!confirm("Jeter ce calendrier ? Il ne pourra pas être récupéré.")) return
                localStorage.removeItem(CLE)
                setEnregistre(null)
              }}>
                Le jeter
              </Button>
            </div>
          </div>
        )}
        <ul className="list-disc space-y-1 pl-5">
          <li>{s.equipes.length} équipes, {s.matchsParEquipe} matchs chacune</li>
          <li>{s.dates.length} dates, dont {s.dates.filter((d) => d.reserve).length} de réserve</li>
          <li>{actifs.length} objectifs, au plus {dureeLisible(actifs.length * budget)} de calcul</li>
        </ul>
        {erreurs.length > 0 ? (
          <div className="rounded-lg border-2 border-destructive p-3">
            <p className="font-medium text-destructive">
              Corrigez d'abord {erreurs.length === 1 ? "cette erreur" : `ces ${erreurs.length} erreurs`} :
            </p>
            <ul className="mt-1 space-y-2 text-sm">
              {erreurs.map((e, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-2">
                  <span id={`erreur-${i}`}>{e.texte}</span>
                  <Button variant="outline" size="sm" className="min-h-7" aria-describedby={`erreur-${i}`}
                    onClick={() => allerA(e.onglet, e.champ)}>
                    Corriger
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm">Aucune erreur : le calcul peut commencer.</p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button size="lg" className="h-11 px-6 text-base" disabled={erreurs.length > 0} onClick={lancer}>
            Lancer le calcul
          </Button>
          <Button variant="outline" size="lg" className="h-11" disabled={erreurs.length > 0}
            onClick={() => { setTelecharge(false); setEtat({ type: "impossible", saison: s, lignes: calendrierFictif(s) }) }}>
            Maquette : simuler un calendrier impossible
          </Button>
        </div>
      </div>
    )
  }

  if (etat.type === "en_cours") {
    const n = etat.etapes.length
    const i = etat.courante
    // Temps simulé de l'étape en cours : l'horloge de la maquette avance 'budget' secondes en SIMULATION ms.
    const dansEtape = Math.min(budget + (i === n - 1 ? etat.report : 0), ((maintenant - etat.debut) / SIMULATION) * budget * 0.4)
    const ecoule = etat.ecoule + dansEtape
    const restant = Math.max(0, (n - i) * budget + etat.report - dansEtape)
    const valeurTexte = `Étape ${i + 1} sur ${n}, au plus ${dureeLisible(restant)} restantes`
    return (
      <div className="space-y-6">
        <div className="rounded-lg bg-avli-jaune p-4 text-avli-noir">
          <p className="font-bold">Gardez l'ordinateur allumé et cette page ouverte.</p>
          <p className="text-sm">La mise en veille suspend le calcul. {veille}</p>
          {"Notification" in window && Notification.permission === "default" && (
            <Button variant="outline" size="lg" className="mt-2 border-avli-noir bg-white" onClick={prevenir}>
              Me prévenir à la fin du calcul
            </Button>
          )}
        </div>
        <h3 ref={titre} tabIndex={-1} className="text-lg outline-none">Calcul en cours</h3>
        <p className="font-medium">
          Étape {i + 1} sur {n} : {OBJECTIFS[etat.etapes[i].nom].libelle}
        </p>
        <Progress
          value={(ecoule / (ecoule + restant)) * 100}
          getAriaValueText={() => valeurTexte}
          aria-label="Progression du calcul"
          className="[&_[data-slot=progress-track]]:h-2"
        />
        <p className="text-sm">
          Écoulé : {dureeLisible(ecoule)}. Étape en cours depuis {dureeLisible(dansEtape)}. Il reste{" "}
          <strong>au plus {dureeLisible(restant)}</strong>.
        </p>
        <p className="text-sm text-muted-foreground">
          Dernière nouvelle du calcul : {new Date(maintenant).toLocaleTimeString("fr-CH")}. Si cette heure n'avance plus,
          l'ordinateur s'est probablement mis en veille.
        </p>
        <ListeEtapes etapes={etat.etapes} />
        <Button size="lg" variant="outline" className="h-11 border-2 border-avli-noir" onClick={arreter}>
          Arrêter et garder le meilleur calendrier trouvé
        </Button>
      </div>
    )
  }

  // Le résultat se lit sur la saison telle qu'elle était au lancement, pas sur la saison modifiée depuis.
  const c = etat.saison
  const change = JSON.stringify(c) !== JSON.stringify(s)
  const provisoire = etat.type === "impossible"
  const indispos = Object.entries(c.cases).filter(([, v]) => v === "indisponible").slice(0, 2)
  const nomEquipe = (id: string) => c.equipes.find((e) => e.id === id)?.nom ?? ""
  const texteDate = (id: string) => c.dates.find((d) => d.id === id)?.texte ?? ""
  const fichier = `${c.nom}${provisoire ? "-provisoire" : ""}`
  return (
    <div className="space-y-6">
      {etat.type === "termine" && (
        <div className="rounded-lg bg-avli-cyan p-4 text-avli-noir">
          <h3 ref={titre} tabIndex={-1} className="text-lg outline-none">
            {etat.restaure ? `Calendrier gardé du ${etat.restaure}`
              : etat.arrete ? "Calcul arrêté : voici le meilleur calendrier trouvé" : "Calendrier prêt"}
          </h3>
          <p className="text-sm">Il respecte toutes les règles obligatoires. Téléchargez-le avant de quitter la page.</p>
          <p className="text-sm italic">Maquette : calendrier fictif, construit sans solveur.</p>
        </div>
      )}
      {provisoire && (
        <div className="rounded-lg border-2 border-destructive p-4">
          <h3 ref={titre} tabIndex={-1} className="text-lg text-destructive outline-none">
            Aucun calendrier ne respecte toutes les règles
          </h3>
          <p>{indispos.length ? "Il suffit d'ignorer une de ces indisponibilités :" : "Revoyez les règles des onglets 1 à 4."}</p>
          <ul className="mt-2 space-y-2">
            {indispos.map(([cle]) => {
              const [e, d] = cle.split("|")
              return (
                <li key={cle} className="flex flex-wrap items-center gap-2">
                  <span>{nomEquipe(e)} indisponible le {texteDate(d)}</span>
                  <Button size="lg" onClick={() => {
                    modifier((x) => {
                      const cases = { ...x.cases }
                      delete cases[cle]
                      return { ...x, cases }
                    })
                    setEtat({ type: "pret" })
                    annoncer(`Indisponibilité de ${nomEquipe(e)} le ${texteDate(d)} retirée. Vous pouvez relancer le calcul.`)
                  }}>
                    Retirer cette indisponibilité
                  </Button>
                  <Button size="lg" variant="outline" onClick={() => allerA("contraintes")}>Voir dans la grille</Button>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-sm">
            Le calendrier ci-dessous est <strong>provisoire</strong> : il ignore la première. Le fichier CSV le dit sur sa
            première ligne.
          </p>
        </div>
      )}
      {change && (
        <p className="rounded-lg border-2 border-avli-noir p-3">
          La saison a changé depuis ce calcul : ce calendrier ne tient pas compte des modifications. Relancez le calcul
          pour en tenir compte.
        </p>
      )}
      {etat.type === "termine" && etat.etapes.length > 0 && <ListeEtapes etapes={etat.etapes} />}
      <div className="flex flex-wrap gap-3">
        <Button size="lg" className={"h-11 px-6 text-base" + (provisoire ? " bg-secondary text-secondary-foreground" : "")}
          onClick={() => { telecharger(`${fichier}.csv`, csv(etat.lignes, provisoire), "text/csv"); setTelecharge(true) }}>
          Télécharger le CSV (tableur)
        </Button>
        <Button size="lg" variant="outline" className="h-11"
          onClick={() => { telecharger(`${fichier}.md`, markdown(c.nom, etat.lignes), "text/markdown"); setTelecharge(true) }}>
          Télécharger le Markdown
        </Button>
      </div>
      <Calendrier saison={c} lignes={etat.lignes} titre={provisoire ? "Calendrier provisoire" : "Calendrier"} />
      <ParEquipe saison={c} lignes={etat.lignes} />
      <div className="border-t border-border pt-4">
        <Button size="lg" variant="ghost" className="h-11" onClick={recommencer}>Recommencer un calcul</Button>
      </div>
    </div>
  )
}

function Calendrier({ saison: s, lignes, titre }: { saison: Saison; lignes: Ligne[]; titre: string }) {
  const compte = new Map<string, number>()
  const bonus = new Set<number>()
  lignes.forEach((l, k) => {
    for (const e of [l.equipe1, l.equipe2]) {
      compte.set(e, (compte.get(e) ?? 0) + 1)
      if (compte.get(e)! > s.matchsParEquipe) bonus.add(k)
    }
  })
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
                <TableCell>{l.date}</TableCell>
                <TableCell>{jourSemaine(l.date)}</TableCell>
                <TableCell>{l.lieu}</TableCell>
                <TableCell>{l.equipe1}</TableCell>
                <TableCell>
                  {l.equipe2}
                  {bonus.has(k) && <span className="ml-2 rounded bg-avli-jaune px-1.5 text-xs font-bold text-avli-noir">match bonus</span>}
                </TableCell>
                {s.avecAide && <TableCell>{l.aide}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

function ParEquipe({ saison: s, lignes }: { saison: Saison; lignes: Ligne[] }) {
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
              const matchs = lignes.filter((l) => l.equipe1 === e.nom || l.equipe2 === e.nom).map((l) => l.date)
              const ecarts = matchs.slice(1).map((d, k) => jours(matchs[k], d))
              const aides = new Set(lignes.filter((l) => l.aide === e.nom).map((l) => l.date)).size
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

function ListeEtapes({ etapes }: { etapes: Etape[] }) {
  return (
    <ol className="space-y-1">
      {etapes.map((e, k) => (
        <li key={e.nom} className="flex flex-wrap items-baseline gap-x-2">
          <span className="w-6 text-right" aria-hidden>{k + 1}</span>
          <span className={e.statut === "a_venir" ? "text-muted-foreground" : e.statut === "en_cours" ? "font-bold" : ""}>
            {OBJECTIFS[e.nom].libelle}
          </span>
          <span className="text-sm text-muted-foreground">
            : {STATUT[e.statut]}
            {e.valeur && `, ${e.valeur}`}
            {e.duree !== undefined && ` (${dureeLisible(e.duree)})`}
          </span>
        </li>
      ))}
    </ol>
  )
}
