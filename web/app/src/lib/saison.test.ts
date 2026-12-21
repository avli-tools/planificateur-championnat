import { describe, expect, it } from "vitest"
import {
  aideEffective,
  basculerDate,
  changerEtatLieu,
  choisirEquipesParMatch,
  etatLieu,
  lieuxUtilises,
  lireAffiches,
  normaliserSaison,
  regleLieu,
  ORDRE_PAR_DEFAUT,
  retirerEquipe,
  saisonVide,
  sansDonnees,
  valider,
  type Saison,
} from "./saison"

const avec = (textes: string[], lieu = "Cazard"): Saison => ({
  ...saisonVide(),
  equipes: [{ id: "e-1", nom: "A", bonus: false }],
  dates: textes.map((texte, i) => ({ id: `d-${i + 1}`, texte, lieu, matchs: 1, reserve: false })),
})
const jour = (a: number, m: number, j: number) => new Date(a, m - 1, j)
const textes = (s: Saison) => s.dates.map((d) => d.texte)

describe("basculerDate", () => {
  it("ajoute une date absente à sa place chronologique", () => {
    const s = basculerDate(avec(["03/12/2026", "12/12/2026"]), jour(2026, 12, 5), "d-n")
    expect(textes(s)).toEqual(["03/12/2026", "05/12/2026", "12/12/2026"])
    expect(s.dates[1]).toEqual({ id: "d-n", texte: "05/12/2026", lieu: "Cazard", matchs: 1, reserve: false })
  })
  it("ajoute à la fin une date plus tardive que toutes les autres", () => {
    expect(textes(basculerDate(avec(["03/12/2026"]), jour(2027, 1, 16), "d-n"))).toEqual(["03/12/2026", "16/01/2027"])
  })
  it("reprend le lieu de la date précédente", () => {
    const s = basculerDate(avec(["23/04/2027"], "Salle des Remparts, La Tour-de-Peilz"), jour(2027, 4, 24), "d-n")
    expect(s.dates[1].lieu).toBe("Salle des Remparts, La Tour-de-Peilz")
  })
  it("retire une date présente, même écrite sans zéros, avec ses indisponibilités", () => {
    const s0 = { ...avec(["3.12.2026", "12/12/2026"]), cases: { "e-1|d-1": "indisponible" as const } }
    const s = basculerDate(s0, jour(2026, 12, 3), "d-n")
    expect(textes(s)).toEqual(["12/12/2026"])
    expect(s.cases).toEqual({})
  })
  it("laisse en place les lignes mal écrites", () => {
    expect(textes(basculerDate(avec(["31/02/2026"]), jour(2026, 12, 3), "d-n"))).toEqual(["31/02/2026", "03/12/2026"])
  })
})

// Matchs à trois équipes (ADR 005) -------------------------------------------------------


const LETTRES = "ABCDEFGHI"
const JOURS_TRIO = ["06/09/2025", "20/09/2025", "04/10/2025", "18/10/2025", "01/11/2025", "15/11/2025", "29/11/2025"]

/** Neuf équipes, trois matchs chacune, sept dates dont deux à deux matchs. */
const trio = (changes: Partial<Saison> = {}): Saison => ({
  ...saisonVide(),
  equipesParMatch: 3,
  matchsParEquipe: 3,
  equipes: [...LETTRES].map((c) => ({ id: `e-${c}`, nom: c, bonus: false })),
  dates: JOURS_TRIO.map((texte, i) => ({ id: `d-${i + 1}`, texte, lieu: "Cazard", matchs: i === 0 || i === 3 ? 2 : 1, reserve: false })),
  ...changes,
})
const textesErreurs = (s: Saison) => valider(s).map((e) => e.texte)

describe("matchs à trois équipes", () => {
  it("une saison à trois est valide et n'a pas d'équipe aide, même si l'interrupteur est resté allumé", () => {
    const s = trio()
    expect(s.avecAide).toBe(true)
    expect(aideEffective(s)).toBe(false)
    expect(aideEffective(saisonVide())).toBe(true)
    expect(valider(s)).toEqual([])
  })

  it("compte trois places par match", () => {
    const peu = trio({ dates: trio().dates.slice(0, 5).map((d) => ({ ...d, matchs: 1 })) })
    expect(textesErreurs(peu)).toContain("9 équipes × 3 matchs = 27 places, mais les dates n'en offrent que 15. Ajoutez des dates.")
    const serre = trio({ equipes: trio().equipes.slice(0, 5) })
    expect(textesErreurs(serre).some((t) => t.startsWith("Le 06/09/2025 : 2 match(s) demandent plus d'équipes"))).toBe(true)
  })

  it("demande un multiple de trois places, avec assez d'équipes bonus", () => {
    const dix = trio({ equipes: [...trio().equipes, { id: "e-J", nom: "J", bonus: false }], matchsParEquipe: 2 })
    expect(textesErreurs(dix)).toContain(
      "10 équipes × 2 matchs = 20 places, pas un multiple de 3 : il faut au moins 1 équipe bonus, il y en a 0.",
    )
  })

  it("un match fixé à trois doit avoir ses trois équipes, et l'inverse à deux", () => {
    const incomplet = trio({ fixes: [{ id: "f-1", date: "d-2", equipe1: "e-A", equipe2: "e-B", aide: "" }] })
    expect(valider(incomplet)).toContainEqual({
      onglet: "contraintes",
      texte: "Match fixé du 20/09/2025 : choisissez la troisième équipe.",
    })
    const deTrop = { ...incomplet, equipesParMatch: undefined, fixes: [{ ...incomplet.fixes[0], equipe3: "e-C" }] }
    expect(textesErreurs(deTrop)).toContain("Match fixé du 20/09/2025 : retirez la troisième équipe (matchs à deux équipes).")
    const complet = trio({ fixes: [{ id: "f-1", date: "d-2", equipe1: "e-A", equipe2: "e-B", equipe3: "e-C", aide: "e-D" }] })
    expect(valider(complet)).toEqual([]) // l'aide d'un match fixé est ignorée à trois
  })

  it("refuse à deux une équipe aide qui joue le match fixé", () => {
    const s: Saison = {
      ...saisonVide(),
      equipes: [...LETTRES].slice(0, 5).map((c) => ({ id: `e-${c}`, nom: c, bonus: false })),
      dates: JOURS_TRIO.slice(0, 5).map((texte, i) => ({ id: `d-${i + 1}`, texte, lieu: "Cazard", matchs: 1, reserve: false })),
      fixes: [{ id: "f-1", date: "d-1", equipe1: "e-A", equipe2: "e-B", aide: "e-A" }],
    }
    expect(textesErreurs(s)).toContain("Match fixé du 06/09/2025 : l'équipe aide joue ce match.")
  })

  it("basculer de deux à trois puis revenir ne perd rien", () => {
    const deux: Saison = { ...trio(), equipesParMatch: undefined, objectifs: ORDRE_PAR_DEFAUT.filter((n) => n !== "varier_adversaires") }
    const troisS = choisirEquipesParMatch(deux, 3)
    expect(troisS.equipesParMatch).toBe(3)
    expect(troisS.avecAide).toBe(true)
    expect(troisS.objectifs.indexOf("varier_adversaires")).toBe(troisS.objectifs.indexOf("ecart_matchs_equipes") + 1)
    const retour = choisirEquipesParMatch(troisS, 2)
    expect("equipesParMatch" in retour).toBe(false)
    expect(retour.avecAide).toBe(true)
    expect(retour.objectifs).toEqual(troisS.objectifs)
  })

  it("normalise un ancien lien sans rien changer à une saison à deux", () => {
    const ancien = { ...saisonVide(), objectifs: ["regularite", "jours"] }
    expect(JSON.stringify(normaliserSaison(ancien))).toBe(JSON.stringify(ancien))
    const aTrois = normaliserSaison({ ...ancien, equipesParMatch: 3, objectifs: ["regularite", "inconnu"] })
    expect(aTrois.objectifs).toEqual(["varier_adversaires", "regularite"])
    const vide = normaliserSaison({ ...ancien, fixes: [{ id: "f", date: "d", equipe1: "a", equipe2: "b", equipe3: "", aide: "" }] })
    expect("equipe3" in vide.fixes[0]).toBe(false)
  })

  it("dit pourquoi « varier les adversaires » ne s'applique pas", () => {
    expect(sansDonnees(saisonVide(), "varier_adversaires")).toBe("les matchs se jouent à deux, une paire ne se retrouve qu'une fois")
    expect(sansDonnees(trio({ matchsParEquipe: 1 }), "varier_adversaires")).toBe("un seul match par équipe, aucune paire ne peut se retrouver")
    expect(sansDonnees(trio(), "varier_adversaires")).toBeNull()
    expect(sansDonnees(trio(), "ecart_engagements")).toBe("pas d'équipe aide avec trois équipes par match")
  })

  it("retirer une équipe retire aussi les matchs fixés où elle est la troisième", () => {
    const s = trio({ fixes: [{ id: "f-1", date: "d-2", equipe1: "e-A", equipe2: "e-B", equipe3: "e-C", aide: "" }] })
    expect(retirerEquipe(s, "e-C").fixes).toEqual([])
  })

  it("retirer l'équipe aide cachée d'un match fixé garde le match, sans aide", () => {
    const s = trio({ fixes: [{ id: "f-1", date: "d-2", equipe1: "e-A", equipe2: "e-B", equipe3: "e-C", aide: "e-D" }] })
    expect(retirerEquipe(s, "e-D").fixes).toEqual([{ id: "f-1", date: "d-2", equipe1: "e-A", equipe2: "e-B", equipe3: "e-C", aide: "" }])
  })

  it("à deux, retirer la troisième équipe restée d'un match fixé garde le match", () => {
    const s = { ...trio({ fixes: [{ id: "f-1", date: "d-2", equipe1: "e-A", equipe2: "e-B", equipe3: "e-C", aide: "" }] }), equipesParMatch: undefined }
    expect(retirerEquipe(s, "e-C").fixes).toEqual([{ id: "f-1", date: "d-2", equipe1: "e-A", equipe2: "e-B", aide: "" }])
  })

  it("une équipe deux fois dans un match fixé est une erreur", () => {
    const s = trio({ fixes: [{ id: "f-1", date: "d-2", equipe1: "e-C", equipe2: "e-B", equipe3: "e-C", aide: "" }] })
    expect(textesErreurs(s)).toContain("Match fixé du 20/09/2025 : une équipe y figure deux fois.")
  })

  it("lit les rencontres d'un CSV à trois, chaque paire une fois", () => {
    const csv = "Date;Lieu;Équipe 1;Équipe 2;Équipe 3;Équipe aide\n01/09;X;A;B;C;\n08/09;X;A;C;D;\n15/09;X;E;F;;\n"
    expect(lireAffiches(csv)).toEqual([["A", "B"], ["A", "C"], ["B", "C"], ["A", "D"], ["C", "D"], ["E", "F"]])
    expect(lireAffiches("Date;Équipe 1;Équipe 2\n01/09;A;B\n02/09;B;A\n")).toEqual([["A", "B"]])
    expect(lireAffiches("Date;Équipe 1;Équipe 2;Équipe 3\n01/09;A;A;B\n")).toEqual([["A", "B"]])
  })
})

// Équipes du lieu et déplacements longs : une case, trois états (21 décembre 2026) ----------
describe("etatLieu et changerEtatLieu", () => {
  const base = (): Saison => ({
    ...saisonVide(),
    equipes: ["A", "B"].map((n) => ({ id: `e${n}`, nom: n, bonus: false })),
    lieux: ["Cazard", "Remparts"],
  })

  it("une équipe sans indication n'est dans aucune liste", () => {
    expect(etatLieu(base(), "eA", "Cazard")).toBe("")
  })

  it("lit le déplacement long et l'équipe du lieu", () => {
    const s = { ...base(), deplacementsLongs: { Cazard: ["eA"] }, equipesDuLieu: { Remparts: ["eA"] } }
    expect(etatLieu(s, "eA", "Cazard")).toBe("deplacement")
    expect(etatLieu(s, "eA", "Remparts")).toBe("domicile")
    expect(etatLieu(s, "eB", "Cazard")).toBe("")
  })

  it("passer en équipe du lieu retire le déplacement long du même lieu, et lui seul", () => {
    const s0 = { ...base(), deplacementsLongs: { Cazard: ["eA", "eB"], Remparts: ["eA"] } }
    const s = changerEtatLieu(s0, "eA", "Cazard", "domicile")
    expect(s.equipesDuLieu).toEqual({ Cazard: ["eA"] })
    expect(s.deplacementsLongs).toEqual({ Cazard: ["eB"], Remparts: ["eA"] })
  })

  it("passer en déplacement long retire l'équipe du lieu", () => {
    const s0 = { ...base(), equipesDuLieu: { Cazard: ["eA", "eB"] } }
    const s = changerEtatLieu(s0, "eA", "Cazard", "deplacement")
    expect(s.equipesDuLieu).toEqual({ Cazard: ["eB"] })
    expect(s.deplacementsLongs).toEqual({ Cazard: ["eA"] })
  })

  it("revenir à vide retire l'équipe des deux listes et ne laisse pas de liste vide", () => {
    const s0 = { ...base(), equipesDuLieu: { Cazard: ["eA"] }, deplacementsLongs: { Remparts: ["eB"] } }
    const s = changerEtatLieu(s0, "eA", "Cazard", "")
    expect(s.equipesDuLieu).toEqual({})
    expect(s.deplacementsLongs).toEqual({ Remparts: ["eB"] })
  })

  it("ne modifie pas la saison reçue", () => {
    const s0 = { ...base(), deplacementsLongs: { Cazard: ["eA"] } }
    changerEtatLieu(s0, "eA", "Cazard", "domicile")
    expect(s0.deplacementsLongs).toEqual({ Cazard: ["eA"] })
    expect(s0.equipesDuLieu).toEqual({})
  })

  it("garde l'ordre des équipes déjà listées et n'ajoute pas de doublon", () => {
    const s0 = { ...base(), equipesDuLieu: { Cazard: ["eB", "eA"] } }
    expect(changerEtatLieu(s0, "eA", "Cazard", "domicile").equipesDuLieu).toEqual({ Cazard: ["eB", "eA"] })
  })
})

describe("lieux utilisés", () => {
  const saison = (): Saison => ({
    ...saisonVide(),
    equipes: [{ id: "eA", nom: "A", bonus: false }],
    dates: [
      { id: "d1", texte: "16/01/2027", lieu: "Cazard", matchs: 1, reserve: false },
      { id: "d2", texte: "21/04/2027", lieu: "Remparts", matchs: 1, reserve: true },
      { id: "d3", texte: "24/04/2027", lieu: "Cazard", matchs: 1, reserve: false },
    ],
  })

  it("une fois chacun, dans l'ordre des dates, dates de réserve comprises", () => {
    expect(lieuxUtilises(saison())).toEqual(["Cazard", "Remparts"])
  })

  it("un déplacement long sur un lieu sans date ne donne pas de données à l'objectif, comme en Python", () => {
    expect(sansDonnees({ ...saison(), deplacementsLongs: { Ailleurs: ["eA"] } }, "deplacements")).toBe(
      "aucun déplacement long indiqué (onglet Dates et lieux)",
    )
    expect(sansDonnees({ ...saison(), deplacementsLongs: { Remparts: ["eA"] } }, "deplacements")).toBeNull()
  })
})

// Deux règles pour les équipes du lieu (ADR 006) -------------------------------------------
describe("regleLieu", () => {
  it("par défaut, chaque équipe du lieu y joue au moins un match", () => {
    expect(saisonVide().regleDuLieu).toEqual({})
    expect(regleLieu(saisonVide(), "Cazard")).toBe("au_moins_un")
  })

  it("lit la règle choisie", () => {
    expect(regleLieu({ ...saisonVide(), regleDuLieu: { Cazard: "chaque_match" } }, "Cazard")).toBe("chaque_match")
  })
})
