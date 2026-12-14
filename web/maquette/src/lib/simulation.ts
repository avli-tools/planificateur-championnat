// Calcul simulé pour la maquette : un calendrier plausible, construit sans solveur.
import { lireDate, type Saison } from "./saison"

export type Ligne = { date: string; lieu: string; equipe1: string; equipe2: string; aide: string }

export function calendrierFictif(s: Saison): Ligne[] {
  const equipes = s.equipes.map((e) => e.nom)
  const joues = new Map(equipes.map((e) => [e, 0]))
  const aides = new Map(equipes.map((e) => [e, 0]))
  const deja = new Set<string>()
  const dates = [...s.dates]
    .filter((d) => lireDate(d.texte))
    .sort((a, b) => +lireDate(a.texte)! - +lireDate(b.texte)!)
  const lignes: Ligne[] = []
  for (const d of dates) {
    const libres = (e: string) =>
      s.cases[`${s.equipes.find((x) => x.nom === e)!.id}|${d.id}`] !== "indisponible"
    const pris = new Set<string>()
    for (let k = 0; k < d.matchs; k++) {
      const candidates = equipes
        .filter((e) => libres(e) && !pris.has(e) && joues.get(e)! < s.matchsParEquipe)
        .sort((a, b) => joues.get(a)! - joues.get(b)!)
      const a = candidates[0]
      const b = candidates.find((c) => c !== a && !deja.has([a, c].sort().join("|")))
      if (!a || !b) break
      pris.add(a).add(b)
      deja.add([a, b].sort().join("|"))
      joues.set(a, joues.get(a)! + 1).set(b, joues.get(b)! + 1)
      lignes.push({ date: d.texte, lieu: d.lieu, equipe1: a, equipe2: b, aide: "" })
    }
    if (s.avecAide && pris.size) {
      const aide = equipes
        .filter((e) => libres(e) && !pris.has(e))
        .sort((x, y) => aides.get(x)! - aides.get(y)!)[0]
      if (aide) {
        aides.set(aide, aides.get(aide)! + 1)
        for (const l of lignes) if (l.date === d.texte) l.aide = aide
      }
    }
  }
  return lignes
}

export function csv(lignes: Ligne[], provisoire: boolean): string {
  const en_tete = ["Date", "Lieu", "Équipe 1", "Équipe 2", "Équipe aide"]
  const rangs = lignes.map((l) => [l.date, l.lieu, l.equipe1, l.equipe2, l.aide])
  const texte = [en_tete, ...rangs].map((r) => r.join(";")).join("\n") + "\n"
  return (provisoire ? "CALENDRIER PROVISOIRE : il ne respecte pas toutes les contraintes\n" : "") + texte
}

export function markdown(nom: string, lignes: Ligne[]): string {
  const rangs = lignes.map((l) => `| ${l.date} | ${l.lieu} | ${l.equipe1} | ${l.equipe2} | ${l.aide} |`)
  return [`# Calendrier — ${nom}`, "", "| Date | Lieu | Équipe 1 | Équipe 2 | Équipe aide |", "| --- | --- | --- | --- | --- |", ...rangs, ""].join("\n")
}

export function telecharger(nom: string, contenu: string, type: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + contenu], { type }))
  const a = Object.assign(document.createElement("a"), { href: url, download: nom })
  a.click()
  URL.revokeObjectURL(url)
}
