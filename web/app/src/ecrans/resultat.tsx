// L'écran d'un calendrier affiché (termine, arrete, garde), corrigeable (ADR 004,
// sections 4 à 8). Monté à chaque calendrier affiché : son état de correction part du
// calendrier calculé, ou de la version corrigée gardée dans ce navigateur.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react"
import { GrilleCalendrier } from "@/components/grille-calendrier"
import { Button } from "@/components/ui/button"
import { correctionVide, demandeVerification, etatCorrection } from "@/calcul/correction"
import type { EtapeVue } from "@/calcul/etat"
import type { Calendrier as CalendrierMoteur, LigneCalendrier, ResultatVerification } from "@/calcul/evenements"
import { casesCalendrier, cleMatch, lignesDe, memesPlannings, planningDe, saisonDeReference } from "@/calcul/grille"
import { telecharger } from "@/lib/fichiers"
import { aideEffective, type Saison } from "@/lib/saison"
import { bonusDe, cleSaison, corrigeValide, empreinte, type CorrigeGarde } from "@/calcul/garde"
import { Calendrier, ListeEtapes, ParEquipe } from "./tableaux"

export type ResultatProps = {
  type: "termine" | "arrete" | "garde"
  saisonCalcul: string
  page: string
  calendrier: CalendrierMoteur
  etapes?: EtapeVue[]
  optimal?: boolean
  message?: string
  quand?: string
  corrigeGarde?: CorrigeGarde
  client: { verifierCalendrier(page: string, lignes: LigneCalendrier[], corrige: boolean): Promise<ResultatVerification> }
  annoncer: (message: string) => void
  telecharge: boolean
  setTelecharge: (v: boolean) => void
  recommencer: () => void
  visible?: boolean
  titre: (texte: string) => ReactNode
}

// Une réponse de Python qui dit que la saison actuelle ne peut pas servir (web.check_schedule).
// « Calendrier illisible » peut venir du planning : il ne fait pas basculer.
const SAISON_ILLISIBLE = /^La saison a des erreurs/
// La durée de calcul ne change aucune règle : la modifier pour relancer ne revérifie rien.
const sansDuree = (page: string) => JSON.stringify({ ...JSON.parse(page), duree: undefined })

export function EcranResultat(p: ResultatProps) {
  const { saisonCalcul, page, calendrier, client, annoncer, setTelecharge, corrigeGarde, visible = true } = p
  const sc: Saison = useMemo(() => JSON.parse(saisonCalcul), [saisonCalcul])
  const [e, corriger] = useReducer(etatCorrection, undefined, () =>
    etatCorrection(correctionVide(), {
      type: "initialiser", calcule: planningDe(calendrier.lignes), saisonCalcul, corrige: corrigeGarde?.planning,
    }),
  )

  // La saison de référence : l'actuelle si le calendrier s'y applique, 400 ms après la saisie.
  const [pageCalme, setPageCalme] = useState(page)
  useEffect(() => {
    if (page === pageCalme) return
    const t = setTimeout(() => setPageCalme(page), 400)
    return () => clearTimeout(t)
  }, [page, pageCalme])
  const [refusees, setRefusees] = useState<ReadonlySet<string>>(() => new Set())
  const actuelle: Saison = useMemo(() => JSON.parse(pageCalme), [pageCalme])
  const saisonChangee = useMemo(() => sansDuree(pageCalme) !== sansDuree(saisonCalcul), [pageCalme, saisonCalcul])
  // Un match déplacé vers une date ajoutée après le calcul n'a de sens que sur la saison
  // actuelle : pas de retour à la saison du calcul, qui le perdrait.
  const datesAffichees = new Set(e.affiche.matchs.map((m) => m.date))
  const horsCalcul = [...datesAffichees].some((d) => !sc.dates.some((x) => x.id === d))
  const surActuelle = !saisonChangee ? false
    : horsCalcul ? [...datesAffichees].every((d) => actuelle.dates.some((x) => x.id === d))
      : !refusees.has(pageCalme) && saisonDeReference(sc, actuelle, e.calcule, e.affiche) === "actuelle"
  const reference = surActuelle ? pageCalme : saisonCalcul
  if (reference !== e.reference) corriger({ type: "reference", saison: reference }) // état dérivé
  const refSaison = e.reference === pageCalme ? actuelle : sc

  // Vérifier chaque nouvelle version qui le demande.
  const demande = demandeVerification(e)
  const envoyee = useRef(-1)
  const horsCalculRef = useRef(horsCalcul)
  useEffect(() => { horsCalculRef.current = horsCalcul })
  useEffect(() => {
    if (!demande || envoyee.current === demande.version) return
    envoyee.current = demande.version
    const lignes = lignesDe(demande.planning, JSON.parse(demande.reference))
    const garde = corrigeGarde?.verifie
    if (garde && garde.empreinte === empreinte(lignes, demande.reference)) {
      // Déjà vérifiée avant le rechargement : pas besoin du moteur.
      void Promise.resolve().then(() =>
        corriger({ type: "verification_recue", version: demande.version, resultat: { ...garde.resultat, ok: true } }),
      )
      return
    }
    void client.verifierCalendrier(demande.reference, lignes, !memesPlannings(demande.planning, e.calcule)).then((r) => {
      if (!r.ok && demande.reference !== saisonCalcul && SAISON_ILLISIBLE.test(r.raison) && !horsCalculRef.current) {
        // Repli sur la saison du calcul : sa vérification suit, rien à annoncer ici.
        setRefusees((x) => new Set(x).add(demande.reference))
        return
      }
      corriger({ type: "verification_recue", version: demande.version, resultat: r })
    })
  }, [demande, client, corrigeGarde, saisonCalcul, e.calcule])

  // Annoncer chaque message du geste et de la vérification.
  useEffect(() => {
    // Pas d'annonce quand l'onglet est caché : la saison se modifie ailleurs.
    if (e.nMessage > 0 && e.message && visible) annoncer(e.message)
  }, [e.nMessage, e.message, annoncer]) // eslint-disable-line react-hooks/exhaustive-deps -- visible ne doit pas rejouer l'annonce

  // Un téléchargement vaut pour un contenu (lignes et saison de référence), pas pour un
  // numéro de version : annuler une correction, ou recharger la page, le retrouve.
  const refSaisonPourEmpreinte = refSaison
  const empreinteAffichee = useMemo(
    () => empreinte(lignesDe(e.affiche, refSaisonPourEmpreinte), e.reference),
    [e.affiche, e.reference, refSaisonPourEmpreinte],
  )
  const [empreinteTelechargee, setEmpreinteTelechargee] = useState<string | null>(
    corrigeGarde?.empreinteTelechargee ?? (p.telecharge ? empreinteAffichee : null),
  )
  const telechargeAffiche = empreinteTelechargee === empreinteAffichee
  useEffect(() => setTelecharge(telechargeAffiche), [telechargeAffiche, setTelecharge])

  // Garder la version corrigée dès la correction, à côté du calendrier calculé.
  const v = e.verification
  useEffect(() => {
    const cle = cleSaison(sc.nom)
    try {
      const g = JSON.parse(localStorage.getItem(cle) ?? "null")
      if (!g || g.saison !== saisonCalcul) return
      if (e.corrige) {
        // Le dernier résultat vérifié, avec l'empreinte de ce qu'il vérifie : hors
        // connexion, il reste téléchargeable même après d'autres corrections.
        const avant = corrigeValide(g.corrige)
        const d = e.dernierVerifie
        const verifie = d
          ? { empreinte: empreinte(lignesDe(d.planning, JSON.parse(d.reference)), d.reference), resultat: d.resultat }
          : avant?.verifie
        // L'heure est celle de la dernière correction, pas du dernier affichage.
        const quand = avant && memesPlannings(avant.planning, e.affiche) ? avant.quand : new Date().toLocaleString("fr-CH")
        g.corrige = {
          planning: e.affiche, quand, telecharge: telechargeAffiche,
          empreinteTelechargee: empreinteTelechargee ?? undefined, verifie,
        } satisfies CorrigeGarde
      } else delete g.corrige
      localStorage.setItem(cle, JSON.stringify(g))
    } catch {
      // stockage plein ou refusé : la correction reste affichée
    }
  }, [e.affiche, e.corrige, e.dernierVerifie, e.reference, telechargeAffiche, empreinteTelechargee, sc.nom, saisonCalcul])

  // Ce qui s'affiche.
  const aVerifier = e.corrige || e.reference !== saisonCalcul
  const faite = v.type === "faite" ? v.resultat : null
  const regles = useMemo(() => faite?.regles ?? [], [faite])
  const bonus = useMemo(
    () => (faite ? bonusDe(faite.lignes) : aVerifier ? new Set<string>() : bonusDe(calendrier.lignes)),
    [faite, aVerifier, calendrier],
  )
  const cases = useMemo(() => casesCalendrier(refSaison, e.affiche, regles, bonus), [refSaison, e.affiche, regles, bonus])
  const choisies = useMemo(() => {
    const c = e.choix
    if (!c) return new Set<string>()
    if (c.type === "aide") return new Set([`${c.equipe}|${c.date}`])
    const m = e.affiche.matchs.find((x) => cleMatch(x) === c.cle)
    return new Set(m ? m.equipes.map((t) => `${t}|${m.date}`) : [])
  }, [e.choix, e.affiche])
  const lignes = faite ? faite.lignes : aVerifier ? lignesDe(e.affiche, refSaison) : calendrier.lignes

  // Ce qu'on télécharge. `note` dit, quand la vérification a échoué, ce que contient le
  // fichier ; `empreinte` est celle de la version qu'il contient.
  const derniere = e.dernierVerifie
    ? { empreinte: empreinte(lignesDe(e.dernierVerifie.planning, JSON.parse(e.dernierVerifie.reference)), e.dernierVerifie.reference), resultat: e.dernierVerifie.resultat }
    : corrigeGarde?.verifie
  const exporter: { csv: string; markdown: string; empreinte: string | null; note?: string } | null =
    !aVerifier ? { csv: calendrier.csv, markdown: calendrier.markdown, empreinte: empreinteAffichee }
      : faite ? { csv: faite.csv, markdown: faite.markdown, empreinte: empreinteAffichee }
      : v.type !== "echouee" ? null
      : derniere && derniere.empreinte === empreinteAffichee
        ? { ...derniere.resultat, empreinte: empreinteAffichee }
        : !e.corrige
          ? { csv: calendrier.csv, markdown: calendrier.markdown, empreinte: null,
              note: "La vérification sur la saison modifiée a échoué : ces fichiers sont ceux du calendrier vérifié sur la saison du calcul." }
          : derniere
            ? { ...derniere.resultat, empreinte: derniere.empreinte,
                note: "La vérification a échoué : ces fichiers sont ceux de la dernière version vérifiée, qui n'est plus celle affichée." }
            : null

  const aller = useRef<((i: number, j: number) => void) | null>(null)
  const exposerAller = useCallback((f: (i: number, j: number) => void) => { aller.current = f }, [])
  const onActiver = useCallback(
    (equipe: string, date: string) => corriger({ type: "activer", equipe, date, saison: refSaison }),
    [refSaison],
  )
  const onEchap = useCallback(() => corriger({ type: "echap" }), [])

  const nb = regles.length
  const pluriel = nb > 1 ? "s" : ""
  const etatRegles =
    v.type === "en_cours" ? "vérification…"
      : v.type === "echouee" ? "vérification impossible"
        : nb ? `${nb} règle${pluriel} cassée${pluriel}`
          : e.corrige ? "toutes les règles sont respectées" : "toutes les règles sont toujours respectées"
  const entete =
    p.type === "garde" ? `Calendrier gardé du ${p.quand}`
      : p.type === "arrete" ? "Calcul arrêté : voici le meilleur calendrier trouvé" : "Calendrier prêt"
  const nomDe = (id: string) => refSaison.equipes.find((t) => t.id === id)?.nom ?? ""

  const choixAide = (date: string) => (
    <ChoixAide key={date} date={date} actuelle={e.affiche.aides[date] ?? ""}
      options={optionsAide(date)} appliquer={(x) => x.startsWith("x:")
        ? corriger({ type: "echanger_aides", d1: date, d2: x.slice(2) })
        : corriger({ type: "aide_date", date, equipe: x })} />
  )
  const optionsAide = (date: string) => {
    const joueurs = new Set(e.affiche.matchs.filter((m) => m.date === date).flatMap((m) => m.equipes))
    const autres = refSaison.dates.filter(
      (d) => d.id !== date && e.affiche.aides[d.id] && e.affiche.matchs.some((m) => m.date === d.id),
    )
    const texte = refSaison.dates.find((d) => d.id === date)?.texte ?? date
    return { texte, liste: (
      <>
        <option value="">(aucune)</option>
        {refSaison.equipes.map((t) => (
          <option key={t.id} value={t.id}>
            {t.nom}
            {joueurs.has(t.id) ? " (joue ce soir)" : ""}
          </option>
        ))}
        {autres.length > 0 && (
          <optgroup label="Échanger avec l'aide du…">
            {autres.map((d) => (
              <option key={d.id} value={`x:${d.id}`}>
                {d.texte} ({nomDe(e.affiche.aides[d.id])})
              </option>
            ))}
          </optgroup>
        )}
      </>
    ) }
  }

  const telechargerVersion = (fichier: string, texte: string, type: string) => {
    telecharger(fichier, texte, type)
    // Un fichier d'une autre version ne met pas à l'abri la version affichée.
    if (exporter?.empreinte) setEmpreinteTelechargee(exporter.empreinte)
  }

  return (
    <div className="space-y-6">
      <div className={`rounded-lg p-4 text-avli-noir ${nb || v.type === "echouee" ? "bg-avli-jaune" : "bg-avli-cyan"}`}>
        {p.titre(entete)}
        {!aVerifier ? (
          <p className="text-sm">Il respecte toutes les règles obligatoires. Téléchargez-le avant de quitter la page.</p>
        ) : (
          <p className="text-sm font-bold">
            {e.corrige ? "Corrigé à la main" : "La saison a changé depuis ce calcul"} : {etatRegles}
          </p>
        )}
        {p.type === "arrete" && p.message && (
          <p className="text-sm">Le moteur s'est arrêté : {p.message.trim().split("\n").pop()}</p>
        )}
        {p.type === "termine" && !p.optimal && !e.corrige && (
          <p className="text-sm">
            Tous les objectifs n'ont pas pu être prouvés les meilleurs dans le temps donné : voir le détail ci-dessous. Une
            durée plus longue peut donner un meilleur calendrier.
          </p>
        )}
      </div>
      {saisonChangee && e.reference === saisonCalcul && (
        <p className="rounded-lg border-2 border-avli-noir p-3">
          La saison a changé au point que ce calendrier ne s'y applique plus : il est vérifié sur la saison du calcul.
          Relancez le calcul pour tenir compte des modifications.
        </p>
      )}
      {(p.etapes || (aVerifier && faite)) && (
        <ListeEtapes
          // Un calendrier gardé n'a plus ses étapes : les objectifs mesurés sur la version vérifiée suffisent.
          etapes={p.etapes ?? Object.keys(faite?.valeurs ?? {}).map((nom) => ({ nom, statut: "a_la_fin" as const }))}
          valeurs={faite ? faite.valeurs : aVerifier ? undefined : calendrier.valeurs}
          mention={e.corrige ? "corrigé à la main, non prouvé" : aVerifier ? "revérifié sur la saison modifiée" : undefined}
        />
      )}
      <div className="flex flex-wrap gap-3">
        <Button size="lg" className="h-11 px-6 text-base" disabled={!exporter}
          onClick={() => exporter && telechargerVersion(`${sc.nom}.csv`, exporter.csv, "text/csv")}>
          Télécharger le CSV (tableur)
        </Button>
        <Button size="lg" variant="outline" className="h-11" disabled={!exporter}
          onClick={() => exporter && telechargerVersion(`${sc.nom}.md`, exporter.markdown, "text/markdown")}>
          Télécharger le Markdown
        </Button>
        {exporter?.note && <p className="basis-full text-sm">{exporter.note}</p>}
      </div>

      <section className="space-y-3" aria-labelledby="titre-grille">
        <h3 id="titre-grille" className="text-lg font-bold">Grille du calendrier</h3>
        <p className="text-sm">
          Choisissez un match (J), puis une autre date pour l'y déplacer, ou un autre match pour échanger leurs dates.
          {aideEffective(sc) && " Choisissez une équipe aide (A), puis une autre équipe du même soir, ou l'équipe aide d'une autre date pour les échanger."}{" "}
          Une date obligatoire doit garder son nombre de matchs : un échange ne casse rien, un déplacement presque
          toujours.
        </p>
        <div className="flex flex-wrap gap-3">
          {/* aria-disabled plutôt que disabled : le bouton garde le focus quand il devient
              inactif après son propre clic (WCAG 2.4.3). */}
          <Button size="lg" variant="outline" aria-disabled={e.historique.length === 0} className={INACTIF}
            onClick={() => e.historique.length > 0 && corriger({ type: "annuler" })}>
            Annuler la dernière correction
          </Button>
          <Button size="lg" variant="ghost" aria-disabled={!e.corrige} className={INACTIF}
            onClick={() => e.corrige && corriger({ type: "revenir" })}>
            Revenir au calendrier calculé
          </Button>
        </div>
        <GrilleCalendrier saison={refSaison} cases={cases} regles={regles} mode="correction" choisies={choisies}
          fondu={false} onActiver={onActiver} onEchap={onEchap} idRegle={idRegle} exposerAller={exposerAller} />
        {e.message && <p className="text-sm">{e.message}</p>}
        {[...datesAffichees].some((d) => !refSaison.dates.some((x) => x.id === d)) && (
          <p className="rounded-lg border-2 border-avli-noir p-3 text-sm">
            Un match est sur une date qui n'existe plus dans la saison : il n'apparaît pas dans la grille. Annulez ce
            déplacement, ou remettez la date dans l'onglet Dates et lieux.
          </p>
        )}
        {horsCalcul && saisonChangee && v.type === "echouee" && (
          <p className="text-sm">
            Un match est sur une date ajoutée après le calcul : la vérification se fait sur la saison actuelle. Corrigez
            ses erreurs pour vérifier.
          </p>
        )}
        {v.type === "en_cours" && <p className="text-sm">Vérification…</p>}
        {v.type === "echouee" && (
          <div className="rounded-lg border-2 border-avli-noir p-3 text-sm">
            <p>La vérification a échoué : {v.raison}</p>
            <Button size="lg" variant="outline" className="mt-2" onClick={() => corriger({ type: "reessayer" })}>
              Réessayer la vérification
            </Button>
          </div>
        )}
        {nb > 0 && (
          <div className="rounded-lg border-2 border-avli-noir p-3">
            <p className="font-medium">Règle{pluriel} cassée{pluriel} :</p>
            <ul className="mt-1 space-y-2 text-sm">
              {regles.map((r, i) => {
                const ei = refSaison.equipes.findIndex((t) => r.equipes.includes(t.id))
                const dj = refSaison.dates.findIndex((d) => r.dates.includes(d.id))
                return (
                  <li key={i} className="flex flex-wrap items-center gap-x-2">
                    <span id={`regle-${i}`}>{r.message}</span>
                    {(ei >= 0 || dj >= 0) && (
                      <Button variant="outline" size="sm" className="min-h-7" aria-describedby={`regle-${i}`}
                        onClick={() => {
                          aller.current?.(Math.max(0, ei), Math.max(0, dj))
                          // Une règle d'équipe seule, ou de date seule, est marquée sur l'en-tête,
                          // pas sur la case : la redire à l'arrivée.
                          if (ei < 0 || dj < 0) annoncer(r.message)
                        }}>
                        Voir dans la grille
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>

      <Calendrier saison={refSaison} lignes={lignes} titre="Calendrier" choixAide={aideEffective(refSaison) ? choixAide : undefined} />
      <ParEquipe saison={refSaison} lignes={lignes} />
      <div className="border-t border-border pt-4">
        <Button size="lg" variant="ghost" className="h-11" onClick={p.recommencer}>
          Recommencer un calcul
        </Button>
      </div>
    </div>
  )
}

const idRegle = (i: number) => `regle-${i}`
const INACTIF = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50"

/** Le choix de l'équipe aide d'une date : la liste ne fait que préparer, le bouton
 *  applique. Les flèches sur une liste fermée changent sa valeur à chaque option dans
 *  plusieurs navigateurs ; appliquer à chaque changement corrigerait à chaque option
 *  survolée (WCAG 3.2.2). */
function ChoixAide({ date, actuelle, options, appliquer }: {
  date: string
  actuelle: string
  options: { texte: string; liste: ReactNode }
  appliquer: (valeur: string) => void
}) {
  const [brouillon, setBrouillon] = useState(actuelle)
  const [vue, setVue] = useState(actuelle)
  if (vue !== actuelle) {
    // Une autre correction a changé l'aide : le brouillon la suit (état dérivé), sans
    // remonter le composant, pour garder le focus sur « Appliquer ».
    setVue(actuelle)
    setBrouillon(actuelle)
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <select aria-label={`Équipe aide du ${options.texte}`} value={brouillon} onChange={(ev) => setBrouillon(ev.target.value)}
        className="h-9 rounded-md border border-input bg-background px-2" data-date={date}>
        {options.liste}
      </select>
      <Button variant="outline" size="sm" className={`min-h-9 ${INACTIF}`} aria-disabled={brouillon === actuelle}
        aria-label={`Appliquer l'équipe aide du ${options.texte}`} onClick={() => brouillon !== actuelle && appliquer(brouillon)}>
        Appliquer
      </Button>
    </span>
  )
}
