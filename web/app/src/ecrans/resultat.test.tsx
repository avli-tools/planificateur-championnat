// @vitest-environment happy-dom
// L'écran du résultat corrigeable (ADR 004, sections 4 à 8), avec un faux moteur.
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Calendrier, LigneCalendrier, ResultatVerification } from "@/calcul/evenements"
import { saisonVide, type Saison } from "@/lib/saison"
import { EcranResultat, type ResultatProps } from "./resultat"

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const saison = (): Saison => ({
  ...saisonVide(),
  nom: "Test",
  matchsParEquipe: 1,
  equipes: ["A", "B", "C", "D"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  dates: [
    { id: "d1", texte: "03/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d2", texte: "10/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d3", texte: "17/12/2026", lieu: "Cazard", matchs: 1, reserve: true },
  ],
})
const L = (date: string, texte: string, e1: string, e2: string, aide: string): LigneCalendrier => ({
  date, texte, equipe1: e1, equipe2: e2, aide, bonus: false,
})
const CAL: Calendrier = {
  type: "calendrier", requete: 1, phase: "calcul", etape: 1, valeurs: { jours: 4 },
  lignes: [L("d1", "03/12/2026", "eA", "eB", "eC"), L("d2", "10/12/2026", "eC", "eD", "eA")],
  csv: "Date;calculé\n", markdown: "# Calendrier — Test\n",
}

function monte(props: Partial<ResultatProps> = {}) {
  // L'écran du calcul a déjà gardé le calendrier calculé quand celui-ci s'affiche.
  const sc = props.saisonCalcul ?? JSON.stringify(saison())
  localStorage.setItem("planificateur-championnat:Test", JSON.stringify({ quand: "hier", saison: sc, calendrier: CAL }))
  const resolveurs: ((r: ResultatVerification) => void)[] = []
  const verifierCalendrier = vi.fn(
    (_page: string, _lignes: LigneCalendrier[], _corrige: boolean) =>
      new Promise<ResultatVerification>((r) => { resolveurs.push(r) }),
  )
  const annoncer = vi.fn()
  const tout: ResultatProps = {
    type: "termine", saisonCalcul: JSON.stringify(saison()), page: JSON.stringify(saison()), calendrier: CAL,
    etapes: [{ nom: "jours", statut: "prouve", valeur: 4 }], optimal: true,
    client: { verifierCalendrier }, annoncer, telecharge: false, setTelecharge: vi.fn(),
    recommencer: vi.fn(), titre: (t: string) => <h3>{t}</h3>, ...props,
  }
  const { rerender } = render(<EcranResultat {...tout} />)
  const repondre = (r: ResultatVerification, k = resolveurs.length - 1) => act(async () => resolveurs[k](r))
  return { verifierCalendrier, annoncer, repondre, tout, rerender }
}
const caseDe = (equipe: string, date: string) => screen.getByRole("button", { name: new RegExp(`^${equipe}, \\S+ ${date}`) })

describe("EcranResultat", () => {
  it("affiche le calendrier calculé sans le vérifier", () => {
    const { verifierCalendrier } = monte()
    expect(screen.getByText("Il respecte toutes les règles obligatoires. Téléchargez-le avant de quitter la page.")).toBeTruthy()
    expect(caseDe("A", "03/12/2026").textContent).toContain("J")
    expect(verifierCalendrier).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Annuler la dernière correction" }).getAttribute("aria-disabled")).toBe("true")
  })

  it("une correction s'affiche, se garde, se vérifie et s'annonce", async () => {
    const u = userEvent.setup()
    const { verifierCalendrier, annoncer, repondre } = monte()
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    expect(caseDe("A", "10/12/2026").textContent).toContain("J")
    expect(annoncer).toHaveBeenCalledWith(expect.stringMatching(/^Matchs échangés/))
    expect(screen.getByText("Vérification…")).toBeTruthy()
    const garde = JSON.parse(localStorage.getItem("planificateur-championnat:Test") ?? "null")
    expect(garde?.corrige?.planning.matchs).toHaveLength(2)
    expect(verifierCalendrier).toHaveBeenCalledTimes(1)
    const [, lignes] = verifierCalendrier.mock.calls[0]
    expect(lignes.map((l) => [l.date, l.equipe1])).toEqual([["d1", "eC"], ["d2", "eA"]])
    await repondre({
      ok: true, regles: [{ message: "C aide 0 fois au lieu de 1.", equipes: ["eC"], dates: [] }],
      valeurs: { jours: 3 }, lignes, csv: "CALENDRIER PROVISOIRE\n", markdown: "# Calendrier — Test\n",
    })
    expect(screen.getByText("Corrigé à la main : 1 règle cassée")).toBeTruthy()
    expect(screen.getByText("C aide 0 fois au lieu de 1.")).toBeTruthy()
    expect(annoncer).toHaveBeenCalledWith("1 règle cassée.")
    expect(screen.getByText(/corrigé à la main, non prouvé/)).toBeTruthy()
  })

  it("revenir au calendrier calculé annule tout, sans vérification", async () => {
    const u = userEvent.setup()
    monte()
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    await u.click(screen.getByRole("button", { name: "Revenir au calendrier calculé" }))
    expect(caseDe("A", "03/12/2026").textContent).toContain("J")
    expect(screen.getByText("Il respecte toutes les règles obligatoires. Téléchargez-le avant de quitter la page.")).toBeTruthy()
    expect(JSON.parse(localStorage.getItem("planificateur-championnat:Test") ?? "{}").corrige).toBeUndefined()
  })

  it("une vérification ratée propose Réessayer", async () => {
    const u = userEvent.setup()
    const { verifierCalendrier, repondre } = monte()
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    await repondre({ ok: false, raison: "hors ligne" })
    expect(screen.getByText("La vérification a échoué : hors ligne")).toBeTruthy()
    await u.click(screen.getByRole("button", { name: "Réessayer la vérification" }))
    expect(verifierCalendrier).toHaveBeenCalledTimes(2)
  })

  it("une indisponibilité ajoutée après le calcul relance la vérification sans correction", async () => {
    const actuelle = { ...saison(), cases: { "eA|d1": "indisponible" as const } }
    const { verifierCalendrier, repondre } = monte({ page: JSON.stringify(actuelle) })
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    expect(verifierCalendrier).toHaveBeenCalledTimes(1)
    expect(verifierCalendrier.mock.calls[0][0]).toBe(JSON.stringify(actuelle))
    await repondre({
      ok: true, regles: [{ message: "A est engagée le 03/12/2026 alors qu'elle est indisponible.", equipes: ["eA"], dates: ["d1"] }],
      valeurs: {}, lignes: CAL.lignes, csv: "", markdown: "",
    })
    expect(screen.getByText("La saison a changé depuis ce calcul : 1 règle cassée")).toBeTruthy()
    expect(caseDe("A", "03/12/2026").textContent).toContain("!")
  })

  it("le tableau par date change l'équipe aide", async () => {
    const u = userEvent.setup()
    monte()
    await u.selectOptions(screen.getByLabelText("Équipe aide du 03/12/2026"), "eD")
    expect(caseDe("D", "03/12/2026").textContent).not.toContain("A") // pas encore appliqué
    await u.click(screen.getByRole("button", { name: "Appliquer l'équipe aide du 03/12/2026" }))
    expect(caseDe("D", "03/12/2026").textContent).toContain("A")
  })

  it("reprend une correction gardée", () => {
    const planning = { matchs: [{ date: "d1", equipes: ["eC", "eD"] }, { date: "d2", equipes: ["eA", "eB"] }], aides: { d1: "eC", d2: "eA" } }
    const { verifierCalendrier } = monte({ corrigeGarde: { planning, quand: "hier" } })
    expect(caseDe("A", "10/12/2026").textContent).toContain("J")
    expect(verifierCalendrier).toHaveBeenCalledTimes(1)
  })

  it("une réponse pour une version dépassée est ignorée", async () => {
    const u = userEvent.setup()
    const { verifierCalendrier, repondre } = monte()
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    await u.click(screen.getByRole("button", { name: "Annuler la dernière correction" }))
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    expect(verifierCalendrier).toHaveBeenCalledTimes(2)
    await repondre({ ok: true, regles: [{ message: "Vieille règle.", equipes: [], dates: [] }], valeurs: {}, lignes: CAL.lignes, csv: "", markdown: "" }, 0)
    expect(screen.queryByText("Vieille règle.")).toBeNull()
    expect(screen.getByText("Vérification…")).toBeTruthy()
  })

  it("garde la saison actuelle pour un match déplacé vers une date ajoutée après le calcul", async () => {
    const u = userEvent.setup()
    const actuelle = saison()
    actuelle.dates.push({ id: "d4", texte: "07/01/2027", lieu: "Cazard", matchs: 1, reserve: true })
    const { verifierCalendrier } = monte({ page: JSON.stringify(actuelle) })
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("A", "07/01/2027"))
    expect(caseDe("A", "07/01/2027").textContent).toContain("J")
    const dernier = verifierCalendrier.mock.calls.at(-1)!
    expect(dernier[0]).toBe(JSON.stringify(actuelle))
    expect(dernier[1].map((l) => l.texte)).toContain("07/01/2027")
    expect(dernier[2]).toBe(true)
  })

  it("revient à la saison du calcul quand la saison actuelle ne s'applique plus", async () => {
    const actuelle = saison()
    actuelle.equipes.pop()
    const { verifierCalendrier } = monte({ page: JSON.stringify(actuelle) })
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    expect(verifierCalendrier).not.toHaveBeenCalled()
    expect(screen.getByText(/ne s'y applique plus/)).toBeTruthy()
  })

  it("sans correction, une vérification ratée laisse télécharger le calendrier calculé", async () => {
    const actuelle = { ...saison(), cases: { "eA|d1": "indisponible" as const } }
    const { verifierCalendrier, repondre } = monte({ page: JSON.stringify(actuelle) })
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    expect(verifierCalendrier.mock.calls[0][2]).toBe(false) // pas « Corrigé à la main »
    await repondre({ ok: false, raison: "hors ligne" })
    expect(screen.getByRole("button", { name: "Télécharger le CSV (tableur)" }).hasAttribute("disabled")).toBe(false)
  })

  it("reprend un résultat vérifié gardé sans appeler le moteur", async () => {
    const planning = { matchs: [{ date: "d1", equipes: ["eC", "eD"] }, { date: "d2", equipes: ["eA", "eB"] }], aides: { d1: "eA", d2: "eC" } }
    const ref = JSON.stringify(saison())
    const { lignesDe } = await import("@/calcul/grille")
    const lignes = lignesDe(planning, saison())
    const resultat = { ok: true as const, regles: [{ message: "Règle gardée.", equipes: [], dates: [] }], valeurs: {}, lignes, csv: "x", markdown: "y" }
    const { verifierCalendrier } = monte({ corrigeGarde: { planning, quand: "hier", verifie: { empreinte: JSON.stringify([lignes, ref]), resultat } } })
    await act(async () => {})
    expect(verifierCalendrier).not.toHaveBeenCalled()
    expect(screen.getByText("Règle gardée.")).toBeTruthy()
  })

  it("annuler une correction retrouve l'état téléchargé", async () => {
    const u = userEvent.setup()
    const setTelecharge = vi.fn()
    monte({ telecharge: true, setTelecharge })
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    expect(setTelecharge).toHaveBeenLastCalledWith(false)
    await u.click(screen.getByRole("button", { name: "Annuler la dernière correction" }))
    expect(setTelecharge).toHaveBeenLastCalledWith(true)
  })

  it("n'annonce rien quand l'onglet est caché", async () => {
    const u = userEvent.setup()
    const { annoncer } = monte({ visible: false })
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    expect(annoncer).not.toHaveBeenCalled()
  })

  it("un export d'une autre version ne vaut pas téléchargement de la version affichée", async () => {
    const u = userEvent.setup()
    const setTelecharge = vi.fn()
    const { repondre } = monte({ setTelecharge })
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    await repondre({ ok: true, regles: [], valeurs: {}, lignes: CAL.lignes, csv: "v1", markdown: "m" })
    await u.selectOptions(screen.getByLabelText("Équipe aide du 03/12/2026"), "eA")
    await u.click(screen.getByRole("button", { name: "Appliquer l'équipe aide du 03/12/2026" }))
    await repondre({ ok: false, raison: "hors ligne" })
    expect(screen.getByText(/dernière version vérifiée, qui n'est plus celle affichée/)).toBeTruthy()
    await u.click(screen.getByRole("button", { name: "Télécharger le CSV (tableur)" }))
    expect(setTelecharge).toHaveBeenLastCalledWith(false)
  })

  it("garde le dernier résultat vérifié à travers d'autres corrections et un rechargement", async () => {
    const u = userEvent.setup()
    const { repondre } = monte()
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    await repondre({ ok: true, regles: [], valeurs: {}, lignes: CAL.lignes, csv: "v1", markdown: "m" })
    await u.selectOptions(screen.getByLabelText("Équipe aide du 03/12/2026"), "eA")
    await u.click(screen.getByRole("button", { name: "Appliquer l'équipe aide du 03/12/2026" }))
    await repondre({ ok: false, raison: "hors ligne" })
    const g = JSON.parse(localStorage.getItem("planificateur-championnat:Test")!)
    expect(g.corrige.verifie.resultat.csv).toBe("v1")
    cleanup()
    const { corrigeValide } = await import("@/calcul/garde")
    const r = monte({ corrigeGarde: corrigeValide(g.corrige) })
    await r.repondre({ ok: false, raison: "hors ligne" })
    expect(screen.getByRole("button", { name: "Télécharger le CSV (tableur)" }).hasAttribute("disabled")).toBe(false)
  })

  it("garde le focus sur Appliquer et sur Annuler après leur clic", async () => {
    const u = userEvent.setup()
    monte()
    await u.selectOptions(screen.getByLabelText("Équipe aide du 03/12/2026"), "eD")
    const appliquer = screen.getByRole("button", { name: "Appliquer l'équipe aide du 03/12/2026" })
    await u.click(appliquer)
    expect(document.activeElement).toBe(appliquer)
    const annuler = screen.getByRole("button", { name: "Annuler la dernière correction" })
    await u.click(annuler)
    expect(document.activeElement).toBe(annuler)
    expect(annuler.getAttribute("aria-disabled")).toBe("true")
  })

  it("échange l'aide avec celle d'une autre date depuis le tableau", async () => {
    const u = userEvent.setup()
    monte()
    await u.selectOptions(screen.getByLabelText("Équipe aide du 03/12/2026"), "x:d2")
    await u.click(screen.getByRole("button", { name: "Appliquer l'équipe aide du 03/12/2026" }))
    expect(caseDe("A", "03/12/2026").textContent).toContain("J")
    expect(caseDe("A", "03/12/2026").textContent).toContain("A")
    expect(caseDe("C", "03/12/2026").textContent).not.toContain("A")
    expect(caseDe("C", "10/12/2026").textContent).toBe("JA")
  })

  it("un refus de la saison actuelle revient à la saison du calcul sans annoncer l'échec", async () => {
    const actuelle = { ...saison(), cases: { "eA|d1": "indisponible" as const } }
    const { verifierCalendrier, annoncer, repondre } = monte({ page: JSON.stringify(actuelle) })
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    await repondre({ ok: false, raison: "La saison a des erreurs : nom vide." })
    expect(annoncer).not.toHaveBeenCalledWith(expect.stringMatching(/^Vérification impossible/))
    expect(screen.getByText(/ne s'y applique plus/)).toBeTruthy()
    expect(verifierCalendrier).toHaveBeenCalledTimes(1) // la saison du calcul, sans correction, ne se revérifie pas
  })

  it("changer seulement la durée ne revérifie rien", async () => {
    const { verifierCalendrier } = monte({ page: JSON.stringify({ ...saison(), duree: "approfondi" }) })
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    expect(verifierCalendrier).not.toHaveBeenCalled()
    expect(screen.getByText("Il respecte toutes les règles obligatoires. Téléchargez-le avant de quitter la page.")).toBeTruthy()
  })

  it("un match sur une date ajoutée reste sur la saison actuelle même si elle devient invalide", async () => {
    const u = userEvent.setup()
    const actuelle = saison()
    actuelle.dates.push({ id: "d4", texte: "07/01/2027", lieu: "Cazard", matchs: 1, reserve: true })
    const { tout, rerender } = monte({ page: JSON.stringify(actuelle) })
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("A", "07/01/2027"))
    const invalide = { ...actuelle, equipes: actuelle.equipes.map((t, i) => (i === 1 ? { ...t, nom: "" } : t)) }
    rerender(<EcranResultat {...tout} page={JSON.stringify(invalide)} />)
    await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
    expect(caseDe("A", "07/01/2027").textContent).toContain("J")
    expect(screen.queryByText(/ne s'y applique plus/)).toBeNull()
  })

  it("un calendrier gardé et corrigé montre les valeurs de la version vérifiée", async () => {
    const u = userEvent.setup()
    const { repondre } = monte({ type: "garde", quand: "hier", etapes: undefined })
    await u.click(caseDe("A", "03/12/2026"))
    await u.click(caseDe("C", "10/12/2026"))
    await repondre({ ok: true, regles: [], valeurs: { ecart_matchs: 7 }, lignes: CAL.lignes, csv: "", markdown: "" })
    expect(screen.getByText(/corrigé à la main, non prouvé, 7 jours/)).toBeTruthy()
  })
})
