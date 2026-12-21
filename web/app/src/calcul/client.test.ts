import { describe, expect, it } from "vitest"
import { ClientMoteur, type WorkerLike } from "./client"
import type { Evenement } from "./evenements"

class FauxWorker implements WorkerLike {
  recus: unknown[] = []
  termine = false
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  onmessageerror: ((e: MessageEvent) => void) | null = null
  postMessage(m: unknown) { this.recus.push(m) }
  terminate() { this.termine = true }
  envoie(data: unknown) { this.onmessage?.({ data } as MessageEvent) }
}

function monte() {
  const workers: FauxWorker[] = []
  const recus: Evenement[] = []
  const client = new ClientMoteur(() => { const w = new FauxWorker(); workers.push(w); return w }, (e) => recus.push(e))
  return { client, workers, recus }
}

describe("ClientMoteur", () => {
  it("charge un seul worker et annonce qu'il est prêt", () => {
    const { client, workers, recus } = monte()
    client.charger()
    client.charger()
    expect(workers).toHaveLength(1)
    workers[0].envoie({ type: "pret" })
    expect(recus).toEqual([{ type: "pret" }])
  })

  it("une vérification ne répond qu'à la dernière demande", async () => {
    const { client, workers } = monte()
    client.charger()
    const premiere = client.verifier("{}")
    const seconde = client.verifier("{}")
    const [a, b] = workers[0].recus as { requete: number }[]
    workers[0].envoie({ type: "verification", requete: a.requete, erreurs: [], avertissements: [], problemes_certains: [], objectifs: [] })
    workers[0].envoie({ type: "verification", requete: b.requete, erreurs: [], avertissements: ["x"], problemes_certains: [], objectifs: [] })
    expect(await premiere).toBeNull()
    expect((await seconde)?.avertissements).toEqual(["x"])
  })

  it("le calcul passe par le worker déjà chargé, qui est terminé à la fin", () => {
    const { client, workers, recus } = monte()
    client.charger()
    const requete = client.lancer("{}", "rapide")
    expect(workers[0].recus).toEqual([{ type: "run", requete, page: "{}", duree: "rapide" }])
    workers[0].envoie({ type: "signe_de_vie", requete, phase: "calcul" })
    workers[0].envoie({ type: "fin", requete, phase: "calcul", statut: "optimal", etapes: [] })
    expect(recus.map((e) => e.type)).toEqual(["signe_de_vie", "fin"])
    expect(workers[0].termine).toBe(true)
    // Le worker neuf n'est créé qu'à la demande suivante : une panne de chargement ne
    // peut pas effacer le résultat affiché.
    expect(workers).toHaveLength(1)
    client.verifier("{}")
    expect(workers).toHaveLength(2)
  })

  it("arrêter termine le worker sans en recréer", () => {
    const { client, workers } = monte()
    client.charger()
    client.lancer("{}", "rapide")
    client.arreter()
    expect(workers[0].termine).toBe(true)
    expect(workers).toHaveLength(1)
  })

  it("une erreur du worker devient une panne", () => {
    const { client, workers, recus } = monte()
    client.charger()
    workers[0].envoie({ type: "pret" })
    const requete = client.lancer("{}", "rapide")
    workers[0].onerror?.({ message: "out of memory" } as ErrorEvent)
    expect(recus).toEqual([{ type: "pret" }, { type: "panne", requete, phase: "calcul", message: "out of memory" }])
    expect(workers[0].termine).toBe(true)
  })

  it("les événements d'un calcul arrêté sont ignorés", () => {
    const { client, workers, recus } = monte()
    client.charger()
    const requete = client.lancer("{}", "rapide")
    client.arreter()
    workers[0].envoie({ type: "fin", requete, phase: "calcul", statut: "optimal", etapes: [] })
    expect(recus).toEqual([])
  })

  it("une vérification en panne est signalée et le worker remplacé", async () => {
    const { client, workers, recus } = monte()
    client.charger()
    workers[0].envoie({ type: "pret" })
    const v = client.verifier("{}")
    const [{ requete }] = workers[0].recus as { requete: number }[]
    workers[0].envoie({ type: "panne", requete, phase: "calcul", message: "PageError" })
    expect(await v).toBeNull()
    expect(recus.map((e) => e.type)).toEqual(["pret", "panne"])
    expect(workers[0].termine).toBe(true)
  })

  it("un échec de chargement ne relance pas le worker en boucle", () => {
    const { client, workers, recus } = monte()
    client.charger()
    workers[0].envoie({ type: "panne", requete: 0, phase: "calcul", message: "jsDelivr injoignable" })
    // Un échec de chargement porte toujours la demande 0, quelle que soit la demande en cours.
    expect(recus).toEqual([{ type: "panne", requete: 0, phase: "calcul", message: "jsDelivr injoignable" }])
    expect(workers[0].termine).toBe(true)
    expect(workers).toHaveLength(1)
    client.charger() // « Recharger le moteur »
    expect(workers).toHaveLength(2)
  })
})

describe("ClientMoteur.verifierCalendrier (ADR 004)", () => {
  const LIGNES = [{ date: "d-1", texte: "01/09/2025", equipe1: "e-a", equipe2: "e-b", aide: "e-c", bonus: false }]
  const pret = () => {
    const m = monte()
    m.client.charger()
    m.workers[0].envoie({ type: "pret" })
    return m
  }
  const derniere = (w: FauxWorker) => w.recus[w.recus.length - 1] as { type: string; requete: number; page: string; lignes: string }

  it("envoie la page et les lignes, et rend le résultat", async () => {
    const { client, workers } = pret()
    const p = client.verifierCalendrier("{}", LIGNES)
    const d = derniere(workers[0])
    expect(d).toMatchObject({ type: "verifier_calendrier", page: "{}", corrige: true })
    expect(JSON.parse(d.lignes)).toEqual(LIGNES)
    workers[0].envoie({ type: "calendrier_verifie", requete: d.requete, regles: [], valeurs: { jours: 3 }, lignes: LIGNES, csv: "c", markdown: "m" })
    expect(await p).toEqual({ ok: true, regles: [], valeurs: { jours: 3 }, lignes: LIGNES, csv: "c", markdown: "m" })
  })

  it("transmet une revérification sans correction", () => {
    const { client, workers } = pret()
    void client.verifierCalendrier("{}", LIGNES, false)
    expect(derniere(workers[0])).toMatchObject({ corrige: false })
  })

  it("une erreur de Python devient ok: false", async () => {
    const { client, workers } = pret()
    const p = client.verifierCalendrier("{}", LIGNES)
    workers[0].envoie({ type: "calendrier_verifie", requete: derniere(workers[0]).requete, erreur: "Calendrier illisible" })
    expect(await p).toEqual({ ok: false, raison: "Calendrier illisible" })
  })

  it("une demande remplacée rend ok: false, la suivante sa réponse", async () => {
    const { client, workers } = pret()
    const a = client.verifierCalendrier("{}", LIGNES)
    const b = client.verifierCalendrier("{}", LIGNES)
    expect(await a).toMatchObject({ ok: false })
    workers[0].envoie({ type: "calendrier_verifie", requete: derniere(workers[0]).requete, regles: [], valeurs: {}, lignes: [], csv: "", markdown: "" })
    expect(await b).toMatchObject({ ok: true })
  })

  it("une panne de cette demande rend ok: false sans être une panne du calcul", async () => {
    const { client, workers, recus } = pret()
    const p = client.verifierCalendrier("{}", LIGNES)
    workers[0].envoie({ type: "panne", requete: derniere(workers[0]).requete, phase: "calcul", message: "Traceback" })
    expect(await p).toEqual({ ok: false, raison: "Traceback" })
    expect(recus.map((e) => e.type)).toEqual(["pret"])
    expect(workers[0].termine).toBe(false)
  })

  it("fermer, une erreur du worker ou un échec de chargement rendent ok: false", async () => {
    const m1 = pret()
    const p1 = m1.client.verifierCalendrier("{}", LIGNES)
    m1.client.fermer()
    expect(await p1).toMatchObject({ ok: false })

    const m2 = pret()
    const p2 = m2.client.verifierCalendrier("{}", LIGNES)
    m2.workers[0].onerror?.({ message: "out of memory" } as ErrorEvent)
    expect(await p2).toEqual({ ok: false, raison: "out of memory" })

    const m3 = monte()
    const p3 = m3.client.verifierCalendrier("{}", LIGNES) // recrée le worker, qui ne se charge pas
    m3.workers[0].envoie({ type: "panne", requete: 0, phase: "calcul", message: "jsDelivr injoignable" })
    expect(await p3).toEqual({ ok: false, raison: "jsDelivr injoignable" })
  })

  it("un calendrier du calcul ne répond pas à la vérification, et inversement", async () => {
    const { client, workers, recus } = pret()
    const requete = client.lancer("{}", "rapide")
    const p = client.verifierCalendrier("{}", LIGNES)
    const v = derniere(workers[0]).requete
    workers[0].envoie({ type: "calendrier", requete: v, phase: "calcul", etape: 1, valeurs: {}, lignes: [], csv: "", markdown: "" })
    workers[0].envoie({ type: "calendrier_verifie", requete, regles: [], valeurs: {}, lignes: [], csv: "", markdown: "" })
    expect(recus.map((e) => e.type)).toEqual(["pret"])
    workers[0].envoie({ type: "calendrier_verifie", requete: v, regles: [], valeurs: {}, lignes: [], csv: "", markdown: "" })
    expect(await p).toMatchObject({ ok: true })
  })
})
