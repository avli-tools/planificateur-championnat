// Le seul lien entre la page et le moteur Python (ADR 003, points 2 et 15).
// Un seul worker vivant à la fois : il sert aux vérifications, devient le worker de
// calcul au lancement, puis est terminé (la mémoire WebAssembly ne se rend jamais).
// Le suivant n'est créé qu'à la demande suivante : un échec de son chargement ne
// peut pas effacer le calendrier affiché.
import type { Demande, Evenement, Verification } from "./evenements"

export type WorkerLike = {
  postMessage(message: Demande): void
  terminate(): void
  onmessage: ((e: MessageEvent) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
  onmessageerror: ((e: MessageEvent) => void) | null
}

type Attente<T> = { requete: number; resoudre: (v: T | null) => void }
export type Paires = { paires: [string, string][]; erreur: string | null }

export class ClientMoteur {
  private worker: WorkerLike | null = null
  private charge = false // le worker actuel a annoncé « pret »
  private requete = 0
  private calcul: number | null = null
  private verification: Attente<Verification> | null = null
  private paires: Attente<Paires> | null = null

  private creer: () => WorkerLike
  private ecouter: (e: Evenement) => void

  constructor(creer: () => WorkerLike, ecouter: (e: Evenement) => void) {
    this.creer = creer
    this.ecouter = ecouter
  }

  /** Démarre le worker s'il n'y en a pas ; il annonce « pret » une fois chargé. */
  charger(): void {
    if (this.worker) return
    this.charge = false
    const w = this.creer()
    w.onmessage = (e) => this.recevoir(w, e.data as Evenement & { requete?: number })
    w.onerror = (e) => this.panne(w, e.message || "Le moteur de calcul s'est arrêté.")
    w.onmessageerror = () => this.panne(w, "Message illisible du moteur de calcul.")
    this.worker = w
  }

  /** La vérification Python de la page ; null si une demande plus récente l'a remplacée. */
  verifier(page: string): Promise<Verification | null> {
    this.charger()
    this.verification?.resoudre(null)
    const requete = ++this.requete
    const p = new Promise<Verification | null>((resoudre) => (this.verification = { requete, resoudre }))
    this.worker!.postMessage({ type: "check", requete, page })
    return p
  }

  /** Les affiches d'un CSV de saison précédente, lues par Python. */
  lirePaires(texte: string): Promise<Paires | null> {
    this.charger()
    this.paires?.resoudre(null)
    const requete = ++this.requete
    const p = new Promise<Paires | null>((resoudre) => (this.paires = { requete, resoudre }))
    this.worker!.postMessage({ type: "paires", requete, texte })
    return p
  }

  /** Lance un calcul ; renvoie le numéro de la demande, que portent ses événements. */
  lancer(page: string, duree: string): number {
    this.charger()
    const requete = ++this.requete
    this.calcul = requete
    this.worker!.postMessage({ type: "run", requete, page, duree })
    return requete
  }

  /** Arrête le calcul en cours : le worker est terminé ; le prochain sera créé à la demande. */
  arreter(): void {
    this.fermer()
  }

  /** Termine le worker sans le remplacer : la page quitte l'écran du calcul. */
  fermer(): void {
    this.calcul = null
    this.worker?.terminate()
    this.worker = null
    this.verification?.resoudre(null)
    this.paires?.resoudre(null)
    this.verification = this.paires = null
  }

  private recevoir(w: WorkerLike, m: Evenement & { requete?: number }): void {
    if (w !== this.worker) return
    if (m.type === "pret") {
      this.charge = true
      return this.ecouter(m)
    }
    if (m.type === "panne" && !this.charge) return this.echecChargement(m.message)
    const r = m.requete
    if (this.verification?.requete === r && (m as { type: string }).type === "verification") {
      this.verification.resoudre(m as unknown as Verification)
      this.verification = null
      return
    }
    if (this.paires?.requete === r && (m as { type: string }).type === "paires") {
      this.paires.resoudre(m as unknown as Paires)
      this.paires = null
      return
    }
    if (m.type === "panne" && r !== this.calcul) {
      // Une vérification a échoué : un bug de la page ou du moteur, signalé comme une panne.
      this.fermer()
      this.ecouter(m)
      return
    }
    if (r !== this.calcul) return
    this.ecouter(m)
    if (["fin", "impossible", "erreurs", "panne"].includes(m.type)) {
      this.fermer()
    }
  }

  /** Le moteur ne se charge pas : pas de nouvel essai automatique, la page propose de recharger. */
  private echecChargement(message: string): void {
    this.fermer()
    this.ecouter({ type: "panne", requete: 0, phase: "calcul", message })
  }

  private panne(w: WorkerLike, message: string): void {
    if (w !== this.worker) return
    if (!this.charge) return this.echecChargement(message)
    const requete = this.calcul
    this.calcul = null
    this.fermer()
    this.ecouter({ type: "panne", requete: requete ?? -1, phase: "calcul", message })
  }
}
