// L'état des corrections d'un calendrier affiché (ADR 004, section 5) : réducteur pur,
// tenu par l'écran Calcul à côté de etatCalcul. La table de décision du geste
// « choisir, puis viser » est dans `activer`.

import { aideEffective, equipesDuFixe, type Saison } from "@/lib/saison"
import type { ResultatVerification } from "./evenements"
import {
  changerAide,
  cleMatch,
  deplacer,
  echanger,
  echangerAides,
  memesPlannings,
  type Planning,
} from "./grille"

export type Choix = { type: "match"; cle: string; date: string } | { type: "aide"; date: string; equipe: string }

export type { ResultatVerification }

export type Verification =
  | { type: "aucune" }
  | { type: "en_cours" }
  | { type: "faite"; resultat: Extract<ResultatVerification, { ok: true }> }
  | { type: "echouee"; raison: string }

export type EtatCorrection = {
  actif: boolean
  calcule: Planning
  affiche: Planning
  historique: Planning[]
  corrige: boolean
  choix: Choix | null
  saisonCalcul: string
  reference: string
  version: number
  verification: Verification
  // Le dernier résultat vérifié et ce qu'il a vérifié (repris s'il correspond encore).
  dernierVerifie: { planning: Planning; reference: string; resultat: Extract<ResultatVerification, { ok: true }> } | null
  message: string
  nMessage: number // augmente à chaque message, pour l'annoncer même s'il se répète
}

export type ActionCorrection =
  | { type: "initialiser"; calcule: Planning; saisonCalcul: string; corrige?: Planning }
  | { type: "vider" }
  | { type: "reference"; saison: string }
  | { type: "activer"; equipe: string; date: string; saison: Saison }
  | { type: "echap" }
  | { type: "aide_date"; date: string; equipe: string }
  | { type: "echanger_aides"; d1: string; d2: string }
  | { type: "annuler" }
  | { type: "revenir" }
  | { type: "verification_recue"; version: number; resultat: ResultatVerification }
  | { type: "reessayer" }

const VIDE: Planning = { matchs: [], aides: {} }

export function correctionVide(version = 0): EtatCorrection {
  return {
    actif: false, calcule: VIDE, affiche: VIDE, historique: [], corrige: false, choix: null,
    saisonCalcul: "", reference: "", version, verification: { type: "aucune" }, dernierVerifie: null,
    message: "", nMessage: 0,
  }
}

/** Ce qu'il faut envoyer au moteur, ou null si rien n'est à vérifier. */
export function demandeVerification(e: EtatCorrection): { version: number; planning: Planning; reference: string } | null {
  return e.actif && e.verification.type === "en_cours" ? { version: e.version, planning: e.affiche, reference: e.reference } : null
}

function dire(e: EtatCorrection, message: string): EtatCorrection {
  return { ...e, message, nMessage: e.nMessage + 1 }
}

/** Nouvelle version : planning affiché ou référence changés. */
function versionNeuve(e: EtatCorrection, affiche: Planning, reference: string): EtatCorrection {
  const corrige = !memesPlannings(affiche, e.calcule)
  const valable = !corrige && reference === e.saisonCalcul
  return {
    ...e, affiche, reference, corrige, version: e.version + 1,
    verification: valable ? { type: "aucune" } : { type: "en_cours" },
  }
}

function corriger(e: EtatCorrection, affiche: Planning, message: string): EtatCorrection {
  const suivant = versionNeuve({ ...e, historique: [...e.historique, e.affiche], choix: null }, affiche, e.reference)
  return dire(suivant, message)
}

function noms(s: Saison) {
  const equipe = (id: string) => s.equipes.find((x) => x.id === id)?.nom ?? id
  const date = (id: string) => s.dates.find((x) => x.id === id)?.texte ?? id
  const match = (cle: string, p: Planning) => {
    const m = p.matchs.find((x) => cleMatch(x) === cle)
    return m ? m.equipes.map(equipe).join(" – ") : ""
  }
  return { equipe, date, match }
}

function activer(e: EtatCorrection, a: Extract<ActionCorrection, { type: "activer" }>): EtatCorrection {
  const s = a.saison
  const p = e.affiche
  const n = noms(s)
  const matchsCase = p.matchs.filter((m) => m.date === a.date && m.equipes.includes(a.equipe))
  const jouee = p.matchs.some((m) => m.date === a.date)
  const estAide = aideEffective(s) && jouee && p.aides[a.date] === a.equipe
  const matchsDate = p.matchs.filter((m) => m.date === a.date)

  const choisirMatch = (cle: string) => {
    const fixe = s.fixes.some((f) => f.date === a.date && cleMatch({ date: f.date, equipes: equipesDuFixe(f) }) === cle)
    const texte =
      `Match ${n.match(cle, p)} du ${n.date(a.date)} choisi : visez une autre date pour le déplacer, ` +
      "ou un autre match pour l'échanger. Échap pour annuler." +
      (fixe ? " Ce match est fixé : le déplacer casse une règle." : "")
    return dire({ ...e, choix: { type: "match", cle, date: a.date } }, texte)
  }
  const choisirAide = () => {
    const fixe = s.fixes.some((f) => f.date === a.date && f.aide === a.equipe)
    const texte =
      `Équipe aide du ${n.date(a.date)} (${n.equipe(a.equipe)}) choisie : visez une autre équipe du même soir, ` +
      "ou l'équipe aide d'une autre date pour les échanger. Échap pour annuler." +
      (fixe ? " Cette aide est fixée : la changer casse une règle." : "")
    return dire({ ...e, choix: { type: "aide", date: a.date, equipe: a.equipe } }, texte)
  }
  const annuler = () => dire({ ...e, choix: null }, "Choix annulé.")

  const c = e.choix
  if (!c) {
    if (matchsCase.length) return choisirMatch(cleMatch(matchsCase[0]))
    if (estAide) return choisirAide()
    return dire(e, aideEffective(s) ? "Choisissez un match (J) ou une équipe aide (A)." : "Choisissez un match (J).")
  }

  if (c.type === "match") {
    const cles = matchsCase.map(cleMatch)
    if (cles.includes(c.cle)) {
      // La case porte plusieurs éléments : passer au suivant, sinon annuler.
      const i = cles.indexOf(c.cle)
      if (i + 1 < cles.length) return choisirMatch(cles[i + 1])
      return estAide ? choisirAide() : annuler()
    }
    if (a.date === c.date) return matchsCase.length ? choisirMatch(cleMatch(matchsCase[0])) : annuler()
    const libelle = n.match(c.cle, p)
    if (matchsCase.length) {
      const autre = cleMatch(matchsCase[0])
      return corriger(e, echanger(p, c.cle, autre),
        `Matchs échangés : ${libelle} le ${n.date(a.date)}, ${n.match(autre, p)} le ${n.date(c.date)}.`)
    }
    const capacite = s.dates.find((d) => d.id === a.date)?.matchs ?? 1
    if (matchsDate.length < capacite)
      return corriger(e, deplacer(p, c.cle, a.date), `Match ${libelle} déplacé au ${n.date(a.date)}.`)
    if (matchsDate.length === 1) {
      const autre = cleMatch(matchsDate[0])
      return corriger(e, echanger(p, c.cle, autre),
        `Matchs échangés : ${libelle} le ${n.date(a.date)}, ${n.match(autre, p)} le ${n.date(c.date)}.`)
    }
    return dire(e, `Le ${n.date(a.date)} est complet : visez l'un des matchs du ${n.date(a.date)}.`)
  }

  // Une équipe aide est choisie.
  if (a.date === c.date) {
    if (a.equipe === c.equipe) return annuler()
    const joue = matchsCase.length > 0
    return corriger(e, changerAide(p, c.date, a.equipe),
      `${n.equipe(a.equipe)} devient l'équipe aide du ${n.date(c.date)}.` +
      (joue ? ` Attention : ${n.equipe(a.equipe)} joue ce soir-là.` : ""))
  }
  if (estAide)
    return corriger(e, echangerAides(p, c.date, a.date),
      `Équipes aides échangées entre le ${n.date(c.date)} et le ${n.date(a.date)}.`)
  return dire(e, "Pour l'équipe aide, visez une équipe du même soir ou l'équipe aide d'une autre date.")
}

export function etatCorrection(e: EtatCorrection, a: ActionCorrection): EtatCorrection {
  switch (a.type) {
    case "initialiser": {
      const base: EtatCorrection = {
        ...correctionVide(e.version), actif: true, calcule: a.calcule, affiche: a.calcule,
        saisonCalcul: a.saisonCalcul, reference: a.saisonCalcul, nMessage: e.nMessage,
      }
      return versionNeuve(base, a.corrige ?? a.calcule, a.saisonCalcul)
    }
    case "vider":
      return { ...correctionVide(e.version + 1), nMessage: e.nMessage }
    case "reference":
      if (!e.actif || a.saison === e.reference) return e
      return versionNeuve(e, e.affiche, a.saison)
    case "activer":
      return e.actif ? activer(e, a) : e
    case "echap":
      return e.choix ? dire({ ...e, choix: null }, "Choix annulé.") : e
    case "aide_date":
      return corriger(e, changerAide(e.affiche, a.date, a.equipe), "Équipe aide changée.")
    case "echanger_aides":
      return corriger(e, echangerAides(e.affiche, a.d1, a.d2), "Équipes aides échangées.")
    case "annuler": {
      if (!e.historique.length) return e
      const precedent = e.historique[e.historique.length - 1]
      const suivant = versionNeuve({ ...e, historique: e.historique.slice(0, -1), choix: null }, precedent, e.reference)
      return dire(suivant, "Dernière correction annulée.")
    }
    case "revenir":
      return dire(versionNeuve({ ...e, historique: [], choix: null }, e.calcule, e.reference), "Retour au calendrier calculé.")
    case "verification_recue": {
      if (a.version !== e.version || e.verification.type !== "en_cours") return e
      if (!a.resultat.ok)
        return dire({ ...e, verification: { type: "echouee", raison: a.resultat.raison } }, `Vérification impossible : ${a.resultat.raison}`)
      const r = a.resultat
      const suivant: EtatCorrection = {
        ...e,
        verification: { type: "faite", resultat: r },
        dernierVerifie: { planning: e.affiche, reference: e.reference, resultat: r },
      }
      const texte = r.regles.length
        ? `${r.regles.length} règle${r.regles.length > 1 ? "s" : ""} cassée${r.regles.length > 1 ? "s" : ""}.`
        : "Toutes les règles sont respectées."
      return dire(suivant, texte)
    }
    case "reessayer":
      return e.verification.type === "echouee" ? { ...e, version: e.version + 1, verification: { type: "en_cours" } } : e
  }
}
