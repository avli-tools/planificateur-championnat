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
