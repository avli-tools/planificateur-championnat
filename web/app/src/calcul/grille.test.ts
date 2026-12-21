import { describe, expect, it } from "vitest"
import { saisonVide, type Saison } from "@/lib/saison"
import type { LigneCalendrier } from "./evenements"
import {
  casesCalendrier,
  changerAide,
  cleMatch,
  deplacer,
  doitAfficher,
  echanger,
  echangerAides,
  ecartsMinimaux,
  equipesDe,
  etiquetteCase,
  heureLisible,
  lignesDe,
  memesPlannings,
  planningDe,
  saisonDeReference,
  type Planning,
} from "./grille"

// Quatre équipes, quatre dates d'un match, dont une de réserve.
const saison = (): Saison => ({
  ...saisonVide(),
  nom: "Test",
  matchsParEquipe: 1,
  equipes: ["A", "B", "C", "D"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  dates: [
    { id: "d1", texte: "03/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d2", texte: "10/12/2026", lieu: "Cazard", matchs: 1, reserve: false },
    { id: "d3", texte: "17/12/2026", lieu: "Remparts", matchs: 1, reserve: true },
  ],
})
const ligne = (date: string, texte: string, e1: string, e2: string, aide: string, bonus = false): LigneCalendrier => ({
  date, texte, equipe1: e1, equipe2: e2, aide, bonus,
})
const lignes = (): LigneCalendrier[] => [
  ligne("d1", "03/12/2026", "eA", "eB", "eC"),
  ligne("d2", "10/12/2026", "eC", "eD", "eA"),
]
const P = (): Planning => planningDe(lignes())

describe("modèle", () => {
  it("equipesDe lit les équipes d'une ligne", () => {
    expect(equipesDe(lignes()[0])).toEqual(["eA", "eB"])
  })

  it("planningDe sépare les matchs et une aide par date", () => {
    expect(P()).toEqual({
      matchs: [{ date: "d1", equipes: ["eA", "eB"] }, { date: "d2", equipes: ["eC", "eD"] }],
      aides: { d1: "eC", d2: "eA" },
    })
  })

  it("lignesDe refait les lignes, triées par jour calendaire, texte repris de la saison", () => {
    const s = saison()
    s.dates[0].texte = "3.12.2026" // écrit autrement : le texte vient de la saison
    const p: Planning = { matchs: [{ date: "d2", equipes: ["eC", "eD"] }, { date: "d1", equipes: ["eA", "eB"] }], aides: { d1: "eC" } }
    expect(lignesDe(p, s)).toEqual([
      ligne("d1", "3.12.2026", "eA", "eB", "eC"),
      ligne("d2", "10/12/2026", "eC", "eD", ""),
    ])
  })

  it("lignesDe trie sur le jour, pas sur l'ordre des dates de la saison", () => {
    const s = saison()
    s.dates.reverse()
    expect(lignesDe(P(), s).map((l) => l.date)).toEqual(["d1", "d2"])
  })

  it("lignesDe garde l'ordre d'origine sur une même date", () => {
    const p: Planning = { matchs: [{ date: "d1", equipes: ["eC", "eD"] }, { date: "d1", equipes: ["eA", "eB"] }], aides: {} }
    expect(lignesDe(p, saison()).map((l) => l.equipe1)).toEqual(["eC", "eA"])
  })

  it("cleMatch identifie un match par sa date et ses équipes, dans n'importe quel ordre", () => {
    expect(cleMatch({ date: "d1", equipes: ["eA", "eB"] })).toBe(cleMatch({ date: "d1", equipes: ["eB", "eA"] }))
    expect(cleMatch({ date: "d1", equipes: ["eA", "eB"] })).not.toBe(cleMatch({ date: "d2", equipes: ["eA", "eB"] }))
  })

  it("memesPlannings compare par valeur et ignore l'aide d'une date sans match", () => {
    const p = P()
    const q: Planning = { matchs: [...p.matchs].reverse(), aides: { ...p.aides, d3: "eB" } }
    expect(memesPlannings(p, q)).toBe(true)
    expect(memesPlannings(p, changerAide(p, "d1", "eD"))).toBe(false)
  })
})

describe("corrections", () => {
  it("deplacer change la date du match, l'aide reste à sa date", () => {
    const p = deplacer(P(), cleMatch({ date: "d2", equipes: ["eC", "eD"] }), "d3")
    expect(p.matchs).toEqual([{ date: "d1", equipes: ["eA", "eB"] }, { date: "d3", equipes: ["eC", "eD"] }])
    expect(p.aides).toEqual({ d1: "eC", d2: "eA" })
  })

  it("une aide revient avec un match ramené sur sa date", () => {
    const k = cleMatch({ date: "d2", equipes: ["eC", "eD"] })
    const p = deplacer(deplacer(P(), k, "d3"), cleMatch({ date: "d3", equipes: ["eC", "eD"] }), "d2")
    expect(lignesDe(p, saison())[1].aide).toBe("eA")
  })

  it("echanger intervertit les dates de deux matchs", () => {
    const p = echanger(P(), cleMatch(P().matchs[0]), cleMatch(P().matchs[1]))
    expect(p.matchs).toEqual([{ date: "d2", equipes: ["eA", "eB"] }, { date: "d1", equipes: ["eC", "eD"] }])
  })

  it("changerAide et echangerAides", () => {
    expect(changerAide(P(), "d3", "eB").aides).toEqual({ d1: "eC", d2: "eA", d3: "eB" })
    expect(echangerAides(P(), "d1", "d2").aides).toEqual({ d1: "eA", d2: "eC" })
  })

  it("une clé inconnue ne change rien", () => {
    expect(deplacer(P(), "rien", "d3")).toEqual(P())
    expect(echanger(P(), "rien", cleMatch(P().matchs[0]))).toEqual(P())
  })

  it("les corrections ne modifient pas le planning d'origine", () => {
    const p = P()
    deplacer(p, cleMatch(p.matchs[0]), "d3")
    echangerAides(p, "d1", "d2")
    expect(p).toEqual(P())
  })

  it("un match à trois équipes se déplace en entier", () => {
    const p: Planning = { matchs: [{ date: "d1", equipes: ["eA", "eB", "eC"] }], aides: {} }
    expect(deplacer(p, cleMatch(p.matchs[0]), "d2").matchs).toEqual([{ date: "d2", equipes: ["eA", "eB", "eC"] }])
  })
})

describe("ecartsMinimaux", () => {
  // d1 03/12, d2 10/12, d3 17/12 : sept jours entre deux dates voisines.
  const ecarts = (s: Saison, p: Planning) => ecartsMinimaux(s, casesCalendrier(s, p, []))

  it("compte les jours entre deux soirs joués, et entre deux soirs joués ou aidés", () => {
    const p: Planning = {
      matchs: [{ date: "d1", equipes: ["eA", "eB"] }, { date: "d3", equipes: ["eA", "eC"] }, { date: "d2", equipes: ["eC", "eD"] }],
      aides: { d2: "eA" },
    }
    const e = ecarts(saison(), p)
    expect(e.get("eA")).toEqual({ matchs: 14, mobilisations: 7 })
    expect(e.get("eC")).toEqual({ matchs: 7, mobilisations: 7 })
    expect(e.get("eB")).toEqual({ matchs: null, mobilisations: null })
  })

  it("compte des soirs : deux matchs le même soir (J2) ou jouer et aider (JA) ne font pas 0 jour", () => {
    const p: Planning = {
      matchs: [{ date: "d1", equipes: ["eA", "eB"] }, { date: "d1", equipes: ["eA", "eC"] }, { date: "d3", equipes: ["eA", "eD"] }],
      aides: { d1: "eB" },
    }
    const e = ecarts(saison(), p)
    expect(e.get("eA")).toEqual({ matchs: 14, mobilisations: 14 })
    expect(e.get("eB")).toEqual({ matchs: null, mobilisations: null })
  })

  it("suit l'ordre du calendrier, pas l'ordre des dates dans la saison", () => {
    const s = saison()
    s.dates = [s.dates[2], s.dates[0], s.dates[1]]
    const p: Planning = { matchs: [{ date: "d3", equipes: ["eA", "eB"] }, { date: "d1", equipes: ["eA", "eC"] }], aides: {} }
    expect(ecarts(s, p).get("eA")?.matchs).toBe(14)
  })

  it("dans une ligue sans aide, l'écart des mobilisations est celui des matchs", () => {
    // A joue le 3/12 et aide le 10/12 : l'aide ne compte que si la ligue en a.
    expect(ecarts(saison(), P()).get("eA")).toEqual({ matchs: null, mobilisations: 7 })
    expect(ecarts({ ...saison(), avecAide: false }, P()).get("eA")).toEqual({ matchs: null, mobilisations: null })
  })
})

describe("casesCalendrier", () => {
  it("donne le rôle de chaque case, les contraintes et les règles", () => {
    const s = saison()
    s.cases = { "eA|d2": "indisponible", "eB|d1": "joue" }
    s.fixes = [{ id: "f", date: "d1", equipe1: "eB", equipe2: "eA", aide: "" }]
    const cases = casesCalendrier(s, P(), [
      { message: "A joue trop", equipes: ["eA"], dates: ["d1"] },
      { message: "Sans lieu", equipes: [], dates: [] },
    ], new Set([cleMatch(P().matchs[1])]))
    expect(cases.get("eA|d1")).toMatchObject({ lettres: "J", adversaires: ["eB"], aide: false, fixe: true, regles: [0] })
    expect(cases.get("eB|d1")).toMatchObject({ lettres: "J", doitJouer: true, regles: [] })
    expect(cases.get("eC|d1")).toMatchObject({ lettres: "A", aide: true })
    expect(cases.get("eA|d2")).toMatchObject({ lettres: "A", indisponible: true })
    expect(cases.get("eC|d2")).toMatchObject({ lettres: "J", bonus: true })
    expect(cases.get("eD|d3")).toMatchObject({ lettres: "", matchs: [] })
  })

  it("marque les cases qui portent deux choses : JA et J2", () => {
    const p: Planning = {
      matchs: [{ date: "d1", equipes: ["eA", "eB"] }, { date: "d1", equipes: ["eA", "eC"] }],
      aides: { d1: "eB" },
    }
    const cases = casesCalendrier(saison(), p, [])
    expect(cases.get("eA|d1")).toMatchObject({ lettres: "J2", adversaires: ["eB", "eC"] })
    expect(cases.get("eB|d1")).toMatchObject({ lettres: "JA" })
  })

  it("n'affiche pas l'aide d'une date sans match, ni d'aide dans une ligue sans aide", () => {
    const p = changerAide(P(), "d3", "eB")
    expect(casesCalendrier(saison(), p, []).get("eB|d3")?.lettres).toBe("")
    expect(casesCalendrier({ ...saison(), avecAide: false }, P(), []).get("eC|d1")?.lettres).toBe("")
  })

  it("une aide fixée est marquée", () => {
    const s = { ...saison(), fixes: [{ id: "f", date: "d1", equipe1: "eA", equipe2: "eB", aide: "eC" }] }
    expect(casesCalendrier(s, P(), []).get("eC|d1")?.fixe).toBe(true)
  })
})

describe("etiquetteCase", () => {
  it("suit l'ordre équipe, date, lieu, rôle, bonus, contrainte, fixé, choisi", () => {
    const s = saison()
    s.cases = { "eA|d1": "joue" }
    s.fixes = [{ id: "f", date: "d1", equipe1: "eA", equipe2: "eB", aide: "" }]
    const c = casesCalendrier(s, P(), [], new Set([cleMatch(P().matchs[0])])).get("eA|d1")!
    expect(etiquetteCase(s, c, true)).toBe(
      "A, jeudi 03/12/2026, Cazard : joue contre B ; match bonus ; doit jouer ce jour-là ; fixé ; choisi",
    )
  })

  it("nomme tous les adversaires et les deux rôles", () => {
    const p: Planning = { matchs: [{ date: "d1", equipes: ["eA", "eB", "eC"] }], aides: { d1: "eA" } }
    const c = casesCalendrier(saison(), p, []).get("eA|d1")!
    expect(etiquetteCase(saison(), c, false)).toBe("A, jeudi 03/12/2026, Cazard : joue contre B et C ; équipe aide")
  })

  it("dit indisponible et libre", () => {
    const s = { ...saison(), cases: { "eD|d3": "indisponible" as const } }
    expect(etiquetteCase(s, casesCalendrier(s, P(), []).get("eD|d3")!, false)).toBe(
      "D, jeudi 17/12/2026, Remparts : libre ; indisponible",
    )
  })
})

describe("saisonDeReference", () => {
  it("garde la saison actuelle quand le calendrier s'y applique encore", () => {
    const actuelle = { ...saison(), cases: { "eA|d1": "indisponible" as const } }
    actuelle.dates.push({ id: "d4", texte: "07/01/2027", lieu: "Cazard", matchs: 1, reserve: true })
    expect(saisonDeReference(saison(), actuelle, P())).toBe("actuelle")
  })

  it("accepte une date sans match retirée, ou une date jouée réécrite au même jour", () => {
    const actuelle = saison()
    actuelle.dates = actuelle.dates.filter((d) => d.id !== "d3")
    actuelle.dates[0].texte = "3/12/2026"
    expect(saisonDeReference(saison(), actuelle, P())).toBe("actuelle")
  })

  it("garde la saison actuelle quand un match est déplacé vers une date ajoutée après le calcul", () => {
    const actuelle = saison()
    actuelle.dates.push({ id: "d4", texte: "07/01/2027", lieu: "Cazard", matchs: 1, reserve: true })
    const affiche = { ...P(), matchs: P().matchs.map((m, i) => (i === 0 ? { ...m, date: "d4" } : m)) }
    expect(saisonDeReference(saison(), actuelle, P(), affiche)).toBe("actuelle")
    expect(saisonDeReference(saison(), saison(), P(), affiche)).toBe("calcul")
  })

  it("revient à la saison du calcul sinon", () => {
    const cas: ((s: Saison) => void)[] = [
      (s) => { s.equipes.pop() }, // équipe retirée
      (s) => { s.equipes.push({ id: "eE", nom: "E", bonus: false }) }, // équipe ajoutée
      (s) => { s.dates = s.dates.filter((d) => d.id !== "d2") }, // date jouée retirée
      (s) => { s.dates[0].texte = "04/12/2026" }, // date jouée déplacée
      (s) => { s.matchsParEquipe = 2 },
      (s) => { s.equipes[0].nom = "" }, // erreur de saisie
    ]
    for (const changer of cas) {
      const actuelle = saison()
      changer(actuelle)
      expect(saisonDeReference(saison(), actuelle, P())).toBe("calcul")
    }
  })
})

describe("direct et heures", () => {
  it("doitAfficher : tout de suite la première fois, puis toutes les 5 secondes", () => {
    expect(doitAfficher(null, 1000)).toBe(true)
    expect(doitAfficher(1000, 5999)).toBe(false)
    expect(doitAfficher(1000, 6000)).toBe(true)
  })

  it("heureLisible écrit « 14 h 32 » et « 9 h 05 »", () => {
    expect(heureLisible(new Date(2026, 11, 20, 14, 32, 59))).toBe("14 h 32")
    expect(heureLisible(new Date(2026, 11, 20, 9, 5))).toBe("9 h 05")
  })
})

// Matchs à trois équipes (ADR 005) -------------------------------------------------------

const trio = (): Saison => ({
  ...saison(),
  equipesParMatch: 3,
  equipes: ["A", "B", "C", "D", "E", "F"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
  fixes: [{ id: "f1", date: "d1", equipe1: "eC", equipe2: "eA", equipe3: "eB", aide: "" }],
})
const planTrio: Planning = {
  matchs: [
    { date: "d1", equipes: ["eA", "eB", "eC"] },
    { date: "d2", equipes: ["eD", "eE", "eF"] },
  ],
  aides: {},
}

describe("matchs à trois équipes", () => {
  it("une ligne à trois rend ses trois équipes, une ligne à deux n'a pas de clé equipe3", () => {
    const [l1] = lignesDe(planTrio, trio())
    expect(l1.equipe3).toBe("eC")
    expect(equipesDe(l1)).toEqual(["eA", "eB", "eC"])
    expect(planningDe(lignesDe(planTrio, trio()))).toEqual(planTrio)
    const deux = lignesDe({ matchs: [{ date: "d1", equipes: ["eA", "eB"] }], aides: {} }, saison())
    expect("equipe3" in deux[0]).toBe(false)
  })

  it("marque fixé le trio fixé, quel que soit l'ordre de ses équipes", () => {
    const cases = casesCalendrier(trio(), planTrio, [])
    expect(cases.get("eB|d1")?.fixe).toBe(true)
    expect(cases.get("eD|d2")?.fixe).toBe(false)
    expect(cases.get("eA|d1")?.adversaires).toEqual(["eB", "eC"])
  })

  it("ne montre jamais d'équipe aide à trois", () => {
    const cases = casesCalendrier(trio(), { ...planTrio, aides: { d1: "eD" } }, [])
    expect(cases.get("eD|d1")?.aide).toBe(false)
    expect(cases.get("eD|d1")?.lettres).toBe("")
  })

  it("garde la saison du calcul si le nombre d'équipes par match a changé", () => {
    const calcul = trio()
    const actuelle = { ...trio(), equipesParMatch: undefined }
    expect(saisonDeReference(calcul, actuelle, planTrio)).toBe("calcul")
  })
})
