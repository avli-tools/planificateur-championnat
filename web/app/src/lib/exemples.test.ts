/// <reference types="node" />
// Les quatre exemples de l'accueil : la saison 2025-2026 de chaque ligue (21 décembre 2026).
import { readFileSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { EXEMPLES } from "./exemples"
import { decoder, encoder } from "./partage"
import { lireDate, normaliserSaison, valider, type Saison } from "./saison"

const exemple = (id: string) => {
  const e = EXEMPLES.find((x) => x.id === id)
  if (!e) throw new Error(id)
  return e.saison()
}

describe("exemples de l'accueil", () => {
  it("propose les quatre ligues, dans cet ordre", () => {
    expect(EXEMPLES.map((e) => e.titre)).toEqual(["Ligue A", "LIJU", "LIEV", "Poussins"])
  })

  it.each(EXEMPLES.map((e) => [e.titre, e] as const))("%s : aucune erreur de saisie", (_, e) => {
    expect(valider(e.saison())).toEqual([])
  })

  it.each(EXEMPLES.map((e) => [e.titre, e] as const))("%s : dates de la saison 2025-2026, dans l'ordre", (_, e) => {
    const jours = e.saison().dates.map((d) => lireDate(d.texte)?.getTime() ?? NaN)
    expect(jours.every((j, i) => i === 0 || j > jours[i - 1])).toBe(true)
    expect(jours[0]).toBeGreaterThanOrEqual(new Date(2025, 7, 1).getTime())
    expect(jours.at(-1)).toBeLessThan(new Date(2026, 6, 1).getTime())
  })

  // Le diagnostic Python le refuse avant tout calcul ; valider() ne le voit pas.
  it.each(EXEMPLES.map((e) => [e.titre, e] as const))("%s : aucune période ne demande plus de places que la charge n'en permet", (_, e) => {
    const s = e.saison()
    const q = s.equipesParMatch ?? 2
    const { maximum, jours } = s.chargeMatchs
    // En jours entiers UTC : le changement d'heure ne décale pas la fenêtre.
    const jour = (texte: string) => {
      const d = lireDate(texte)!
      return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
    }
    const dates = s.dates.map((d) => ({ jour: jour(d.texte), places: q * d.matchs }))
    for (const debut of dates) {
      const places = dates.filter((d) => d.jour >= debut.jour && d.jour < debut.jour + jours).reduce((t, d) => t + d.places, 0)
      expect(places).toBeLessThanOrEqual(s.equipes.length * maximum)
    }
  })

  it.each(EXEMPLES.map((e) => [e.titre, e] as const))("%s : rend toujours la même saison, déjà normalisée", (_, e) => {
    const s = e.saison()
    expect(e.saison()).toEqual(s)
    expect(normaliserSaison(s)).toEqual(s)
  })

  it.each(EXEMPLES.map((e) => [e.titre, e] as const))("%s : traverse le lien partagé sans perte", async (_, e) => {
    const s = e.saison()
    expect(await decoder<Saison>(await encoder(s))).toEqual(s)
  })

  // Les mêmes fichiers servent au test Python qui demande au moteur un calendrier valable
  // (tests/test_exemples_accueil.py). GOLDEN_UPDATE=1 les réécrit.
  it.each(EXEMPLES.map((e) => [e.id, e] as const))("%s : identique à tests/pages/exemple-%s.json", (id, e) => {
    const chemin = new URL(`../../../../tests/pages/exemple-${id}.json`, import.meta.url)
    const texte = `${JSON.stringify(e.saison(), null, 2)}\n`
    if (process.env.GOLDEN_UPDATE) writeFileSync(chemin, texte)
    expect(texte).toBe(readFileSync(chemin, "utf-8"))
  })

  it.each([
    ["ligue-a", 22, ["Cazard", "Salle des Remparts, La Tour-de-Peilz", "Aula du Belvédère", "Aula de l'Élysée"]],
    ["liju", 18, ["Cazard", "Salle des Remparts, La Tour-de-Peilz", "Aula de l'Élysée"]],
    ["liev", 32, ["Cazard", "Salle des Remparts, La Tour-de-Peilz", "Aula du Belvédère", "Aula de l'Élysée"]],
    ["poussins", 9, ["Cazard", "Aula de l'Élysée"]],
  ] as const)("%s : %i matchs, dans les lieux de 2025-2026", (id, matchs, lieux) => {
    const s = exemple(id)
    expect(s.dates.reduce((t, d) => t + d.matchs, 0)).toBe(matchs)
    expect(s.lieux).toEqual(lieux)
  })

  it("le résumé sans tirage dit la même chose que la saison tirée", () => {
    for (const e of EXEMPLES) {
      const s = e.saison()
      expect(e.resume).toBe(`${s.equipes.length} équipes, ${s.dates.length} dates${s.equipesParMatch === 3 ? ", matchs à trois" : ""}`)
    }
  })

  it("chaque appel rend une copie : modifier l'une ne touche pas la suivante", () => {
    const a = exemple("ligue-a")
    a.equipes.pop()
    expect(exemple("ligue-a").equipes).toHaveLength(11)
  })

  it("Ligue A : 11 équipes, 4 matchs, 22 dates, deux aides par équipe", () => {
    const s = exemple("ligue-a")
    expect(s.equipes.map((e) => e.nom)).toContain("Rictus Impra")
    expect([s.equipes.length, s.matchsParEquipe, s.dates.length, s.avecAide, s.aidesAuPlusJuste, s.aidesParEquipe])
      .toEqual([11, 4, 22, true, false, 2])
  })

  it("LIJU : 9 équipes, 4 matchs, 16 dates, aides réparties au plus juste", () => {
    const s = exemple("liju")
    expect(s.equipes.map((e) => e.nom)).toContain("GAP 2")
    expect([s.equipes.length, s.matchsParEquipe, s.dates.length, s.avecAide, s.aidesAuPlusJuste]).toEqual([9, 4, 16, true, true])
  })

  it("LIEV : 21 équipes, 3 matchs, Belvédère en bonus, équipes du lieu dans les aulas", () => {
    const s = exemple("liev")
    expect([s.equipes.length, s.matchsParEquipe, s.dates.length, s.avecAide]).toEqual([21, 3, 20, false])
    expect(s.equipes.filter((e) => e.bonus).map((e) => e.nom)).toEqual(["Belvédère"])
    const nom = (id: string) => s.equipes.find((e) => e.id === id)?.nom
    expect(Object.fromEntries(Object.entries(s.equipesDuLieu).map(([l, ids]) => [l, ids.map(nom)]))).toEqual({
      "Salle des Remparts, La Tour-de-Peilz": ["Tour-de-Peilz"],
      "Aula du Belvédère": ["Belvédère"],
      "Aula de l'Élysée": ["Élysée"],
    })
  })

  it("Poussins : matchs à trois, 9 équipes, 3 matchs, 7 dates", () => {
    const s = exemple("poussins")
    expect([s.equipesParMatch, s.equipes.length, s.matchsParEquipe, s.dates.length, s.avecAide]).toEqual([3, 9, 3, 7, false])
  })

  it("chaque exemple a des contraintes tirées au hasard, et le dit dans son nom", () => {
    for (const e of EXEMPLES) {
      const s = e.saison()
      expect(s.nom).toMatch(/2025-2026.*contraintes tirées au hasard/)
      expect(Object.values(s.cases)).toContain("indisponible")
      expect(Object.values(s.cases)).toContain("joue")
      expect(s.interdites.length + s.imposees.length).toBeGreaterThan(0)
    }
  })
})
