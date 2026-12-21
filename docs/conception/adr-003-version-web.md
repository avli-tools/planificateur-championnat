# ADR 003 : la version web, calcul réel dans le navigateur

Date : 15 décembre 2026. Statut : accepté après deux revues (A puis B, à froid), à implémenter.

## Contexte

La maquette (`web/maquette/`) fixe le parcours, le vocabulaire et les états du
calcul ; deux revues ergonomie et accessibilité l'ont corrigée. Il reste à
remplacer le calcul simulé par le vrai : le planificateur Python, résolu par
HiGHS dans Pyodide, dans l'onglet de la personne responsable.

Décisions déjà prises qui encadrent celle-ci :

- tout reste dans le navigateur : la saison n'est envoyée à aucun serveur et
  voyage dans l'adresse de la page (`docs/web/besoins.md`) ;
- le calcul dure le temps qu'il faut, jusqu'à 12 heures, au plus 2 heures par
  objectif ; on n'accélère pas HiGHS (ADR 002, mesures du 14 décembre) ;
- le meilleur calendrier est gardé après chaque étape, et un bouton arrête le
  calcul en le gardant.

### Essai du 15 décembre 2026 (Chrome, saison d'exemple)

Un Web Worker charge Pyodide 314.0.8 et highspy, puis lance la première étape
avec 15 secondes. Résultats :

- Pyodide 314 refuse les workers classiques (`importScripts`) : il faut un
  worker de type module, qui importe `pyodide.mjs`.
- Chargement depuis le cache du navigateur : 2 secondes (7 + 4 secondes au
  premier chargement, mesure du 14 décembre).
- Les rappels de highspy 1.13.1 fonctionnent dans Pyodide, pendant `run()` :
  - `cbMipInterrupt` est appelé plusieurs fois par seconde ; un message toutes
    les 2 secondes est arrivé à la page, le plus long silence a duré 4,5 s ;
  - `cbMipImprovingSolution` donne chaque meilleure solution avec toutes ses
    colonnes (1 898 pour l'exemple), à 1,1 s puis à 15,2 s ;
  - highspy expose aussi `cbSimplexInterrupt` et `cbIpmInterrupt`.
- Un `postMessage` envoyé depuis Python pendant `run()` arrive aussitôt à la
  page : le worker est occupé, pas la page.

Non essayés : le coût des rappels du simplexe et du point intérieur, l'effet
d'une exception levée dans un rappel (point 10).

## Décision

### Application et moteur

1. **Une seule application.** `web/maquette/` devient `web/app/` : même code,
   simulation retirée. Elle est publiée à la racine du site. `maquette/index.html`
   redirige en gardant la saison : `location.replace("../" + location.hash)`.
   Tant que Benoît n'a pas validé, un bandeau dit « Version d'essai : vérifiez
   le calendrier avant de le diffuser ». Retiré le 20 décembre 2026, à la
   demande du responsable Ligue A.

2. **Moteur dans un worker module.** `src/calcul/moteur.worker.ts` importe
   Pyodide 314.0.8 depuis jsDelivr (version figée, `import(/* @vite-ignore */
   url)`), charge `numpy`, `pyyaml` et `highspy` de la distribution Pyodide,
   puis écrit le code Python dans le système de fichiers de Pyodide.
   - Le code vient de `src/planificateur/`, inclus par Vite en texte
     (`import.meta.glob` avec `?raw`, motifs d'exclusion pour
     `adaptateurs/cpsat.py`, `cli.py` et `__pycache__`). `vite.config.ts` :
     `worker.format: "es"`, `server.fs.allow` vers `src/planificateur` seulement (jamais `saisons/`).
   - Un essai `vite build` et `vite dev` de ce chargement précède le reste.
   - **Un seul worker vivant à la fois.** Il sert aux vérifications (`check`)
     tant qu'on édite ; au lancement, il devient le worker de calcul ; à la fin
     du calcul (ou à l'arrêt), il est terminé et un worker neuf le remplace. La
     mémoire WebAssembly ne se rend jamais : un calcul n'hérite pas de celle du
     précédent, et deux Pyodide ne coexistent jamais.
   - Le texte de confidentialité devient : « La saison ne quitte pas votre
     navigateur. Le moteur de calcul est téléchargé depuis jsDelivr au premier
     calcul. » Si jsDelivr ne répond pas, l'onglet Calcul le dit.

3. **Moteur chargé à l'ouverture de l'onglet Calcul**, pas avant : l'édition
   d'une saison ne télécharge rien. L'onglet affiche « Préparation du moteur
   de calcul… » puis le résultat de `check`.

### Le pont Python

4. **`planificateur/web.py`, pur Python, seule porte d'entrée du worker,
   testé par pytest hors du navigateur.**
   - `season_from_page(page) -> (Season, Index)` construit **directement** le
     dictionnaire attendu par `config.parse` (pas de texte YAML intermédiaire :
     YAML 1.1 lirait une équipe nommée `On` comme un booléen). `Index` garde la
     correspondance identifiant de la page vers nom et date, dans les deux
     sens.
   - `check(page) -> dict` : erreurs (avec leur onglet), avertissements,
     problèmes certains (`diagnostic.quick_checks`, sans solveur) et, pour
     chaque objectif de `CRITERIA`, `{nom, actif, raison}`. La page n'a donc
     plus de copie de `has_data` (`sansDonnees` disparaît) ; elle garde ses
     libellés, et un test vérifie que ses objectifs sont exactement ceux de
     `CRITERIA`.
   - `run(page, duree, send) -> None` : calcule et envoie des événements par
     `send(dict)`. Le worker ne fait que relayer.
   - La page passe la saison en chaîne JSON (`json.loads` côté Python), jamais
     en objet JavaScript converti.
   - **Les événements renvoient les identifiants de la page** (équipes,
     dates, matchs fixés), en plus des noms pour l'affichage. La page ne
     cherche jamais une équipe par son nom ni une date par son texte.

5. **Saison précédente.** `config` gagne `previous_pairs(paires, equipes) ->
   (paires gardées, avertissements)`, extraite de `_parse_previous`, que la
   lecture du CSV et `web.py` appellent tous deux.

6. **Format de la page versionné.** La saison porte `version` (1 aujourd'hui)
   dans l'adresse, dans `localStorage` et dans les messages au worker. Une
   seule fonction TypeScript, `migrer(saison)`, la met à jour à la lecture.
   Le code Python est construit avec la page : il a toujours la même version
   qu'elle, sans contrôle de son côté.

7. **Dates et saison précédente, lues comme en Python.** La page enregistre
   une date au format `JJ/MM/AAAA` (`formaterDate`) quand on quitte le champ,
   et `migrer` normalise les dates d'une adresse ancienne. Le CSV de la saison
   précédente est lu par Python (`check` sur son texte, puis seules les paires
   sont gardées) ; `_parse_previous` accepte la ligne « CALENDRIER
   PROVISOIRE » comme la page le faisait.

### Événements

8. **Chaque événement** est un dictionnaire JSON avec `type`, `requete` (le
   numéro de la demande de la page) et, pendant un calcul, `phase` : `calcul`,
   `diagnostic` ou `provisoire`. Les objectifs y sont désignés par leur `nom` ;
   la page affiche ses propres libellés.

   | `type`         | Quand                                    | Contenu principal                                      |
   | -------------- | ---------------------------------------- | ------------------------------------------------------ |
   | `pret`         | moteur chargé                            | versions de Pyodide et de HiGHS                        |
   | `verification` | réponse à `check`                        | `erreurs`, `avertissements`, `problemes_certains`, `objectifs` |
   | `etape`        | début d'un objectif                      | `i`, `n`, `nom`, `secondes_restantes`                  |
   | `etape_finie`  | fin d'un objectif, constants compris     | `nom`, `valeur`, `prouve`                              |
   | `signe_de_vie` | au plus un toutes les 5 s, sans garantie | (aucun)                                                |
   | `calendrier`   | calendrier meilleur et vérifié           | `etape`, `valeurs` (tous les objectifs actifs), `lignes`, `csv`, `markdown`, `resume` |
   | `fin`          | calcul terminé                           | `statut` (`optimal`, `faisable`, `inconnu`), `etapes`  |
   | `impossible`   | aucun calendrier ne respecte les règles  | `possibilites`, `prouve`, `structurel`, `structurel_incomplet`, `inconnu`, `verifications` |
   | `erreurs`      | la configuration est refusée             | `erreurs`, `avertissements`                            |
   | `panne`        | exception imprévue                       | `message`                                              |

   - `calendrier` porte tout ce qu'il faut pour afficher un résultat : les
     valeurs de tous les objectifs actifs mesurées sur ce calendrier
     (`validateur.score`), le résumé et les fichiers. Le statut de chaque étape
     (en cours, prouvée, meilleure trouvée) vient de `etape_finie`, émis par un
     nouveau rappel `on_stage(Stage)` de `solve`, y compris pour une étape
     prouvée sans amélioration et pour les objectifs constants. `fin` porte
     `Result.stages` au complet. Un arrêt affiche le dernier `calendrier` et les
     `etape_finie` reçus ; l'étape coupée est « interrompue ».
   - `calendrier` n'est pas limité dans le temps : les améliorations sont
     rares (deux en 15 secondes dans l'essai), et en perdre une ferait garder
     un calendrier moins bon à l'arrêt.
   - Un `calendrier` de phase `provisoire` a un CSV qui
     commence par `PROVISIONAL_CSV_LINE` et un Markdown avec ses
     avertissements, comme en ligne de commande (`cli.py`). Il ne remplace
     jamais le dernier calendrier valable gardé dans `localStorage`.
   - `fin` avec `statut: "inconnu"` : aucun calendrier trouvé dans le temps
     donné ; la page propose une durée plus longue.
   - CSV, Markdown et résumé viennent de `export`, comme en ligne de commande :
     la page ne fabrique aucun fichier.

### Résolution

9. **Un calendrier n'est envoyé que s'il est vérifié et meilleur.** Dans
   `resolution.solve`, avant d'appeler `on_schedule(i, fixtures, proven)` :
   - le calendrier passe `validateur.check` (règles de la saison, ou de la
     saison allégée pour un provisoire). Un échec est un désaccord entre le
     modèle et le validateur, donc un bug : `solve` lève une exception, qui
     devient `panne` dans la page (la ligne de commande échoue déjà ainsi) ;
   - il est mesuré par `validateur.score`, et envoyé seulement s'il est
     strictement meilleur que le meilleur calendrier connu sur l'objectif `i`
     (les objectifs précédents sont figés par contrainte). Un calendrier trouvé
     pendant une étape est donc valable et meilleur ; la valeur interne de
     HiGHS ne suffit pas, car elle peut sous-estimer la valeur mesurée
     (ADR 001).
   - En fin d'étape, si la dernière solution de HiGHS n'est pas strictement
     meilleure, une fois mesurée, que le dernier calendrier envoyé (le plus
     souvent elle est égale, parfois moins bonne), `solve` garde le calendrier
     envoyé : il devient `Result.fixtures`, l'étape est figée à sa valeur, et
     l'étape suivante part de lui (`SeasonModel.start_from`). Elle n'est dite
     prouvée que si cette valeur est celle que HiGHS a prouvée. Le résultat est
     ainsi toujours le calendrier que la page affiche (correction du
     21 décembre 2026 : une étape non prouvée rendait 170 alors que la page
     avait affiché 172).
   - La vérification et la comparaison de chaque solution n'ont lieu que si
     `on_schedule` est fourni : la ligne de commande reste inchangée. Pour une
     même graine, le résultat et les valeurs figées de la page peuvent donc
     différer de ceux de la ligne de commande.

10. **Rappels passés à chaque résolution.**
    - `Options` gagne `on_tick` (exclu de l'égalité et du hachage) et
      `deadline` (instant absolu, `time.monotonic`). Ils atteignent toutes les
      résolutions, y compris celles du diagnostic, parce qu'elles reçoivent
      toutes `Options`. Quand l'échéance est passée, `solve` ne commence plus
      d'étape : il rend ce qu'il a, statut `faisable`.
    - `SeasonModel.optimize(expr, maximize, options, on_solution=None)` borne
      la durée par `deadline` (un seul endroit) et transmet les rappels.
    - `Backend.solve(..., on_tick=None, on_solution=None)` : HiGHS s'abonne à
      `cbMipInterrupt` (signe de vie) et `cbMipImprovingSolution` pour la durée
      de ce seul `run()`, puis se désabonne. Les rappels du simplexe et du
      point intérieur ne sont ajoutés que si l'essai préalable montre un coût
      négligeable. Une exception levée dans un rappel est gardée, HiGHS est
      interrompu aussitôt (`user_interrupt`), puis l'exception est relevée après
      `run()`. CP-SAT accepte les rappels et ne les appelle pas.
    - `SeasonModel.fixtures_from(valeurs)` lit un calendrier dans un vecteur
      de colonnes, sans toucher à la dernière solution du solveur.
    - Entre les phases (construction du modèle, d'un objectif), `web.py` envoie
      lui-même un signe de vie : la construction dure plusieurs secondes dans
      Pyodide, sans rappel du solveur.

11. **Temps, calculé en Python seulement.** `run(page, duree)` reçoit le choix
    de la page (`rapide`, `normal`, `approfondi`) ; `web.py` calcule
    `min(durée, 12 h / n)` avec `n = len(active(season))`, et l'échéance des
    12 heures. Le temps laissé par un objectif prouvé passe aux suivants
    (inchangé) : un objectif peut donc dépasser sa part, mais jamais
    l'échéance des 12 heures, qui prime. La page affiche une estimation avant
    `check`, puis celle tirée des objectifs actifs de `check`, puis les
    `secondes_restantes` reçues. `web.py` n'envoie pas l'étape « Terminé » de
    `progress`.

### Saison impossible

12. **Diagnostic borné.** `diagnose(season, options, fallback_options)` :
    - la recherche des possibilités et l'analyse des charges partagent une
      échéance de 30 minutes (`options.deadline`) ; au-delà, les possibilités
      trouvées sont rendues non prouvées minimales (« au plus N ») ;
    - le calendrier provisoire est calculé avec `fallback_options`, la durée
      « Rapide » (5 minutes par objectif).
    - `web.py` envoie un `impossible` préliminaire (vérifications rapides)
      dès que la saison est déclarée impossible, avant le diagnostic : un
      arrêt pendant le diagnostic garde ce résultat.
    - Le calendrier provisoire partage l'échéance des 30 minutes. La page
      annonce « au plus 12 heures de calcul ; si la saison est impossible,
      jusqu'à 30 minutes de plus pour chercher quoi changer ».

13. **Possibilités.** Chaque possibilité est une liste de règles à ignorer,
    avec genre et identifiants : `{"genre": "indisponibilite", "equipe":
    "e-1a2b", "date": "d-3c4d"}`, `{"genre": "rencontre_interdite", "equipes":
    [...]}`, etc. La page sait appliquer chaque genre.
    - **Équipe du lieu ignorée à une date** : nouvelle clé YAML
      `equipes_du_lieu_ignorees` (liste de dates) et nouveau champ de la page,
      pour que la ligne de commande et la page restent identiques. Elle
      alimente `Season.home_exempt`, qui existe déjà.

### Page

14. **Validation : Python fait foi, rattachée à un onglet.**
    - `_Parser.error()` reçoit la `section` (clé de premier niveau, connue à
      chaque appel). `web.py` rattache chaque erreur à un onglet par une table
      section vers onglet ; un test vérifie que chaque section de
      `_TOP_LEVEL_KEYS` y figure. Les textes ne sont pas réécrits.
    - Les erreurs de forme (clé inconnue, mauvais type) viennent de `web.py`,
      qui construit le dictionnaire : ce sont des bugs, remontés en `panne`.
    - La validation TypeScript (`valider`) reste pour l'erreur immédiate par
      champ, alignée sur Python : nombres entiers, noms comparés tels quels.
    - Des saisons de test communes (`tests/pages/*.json`) donnent, pour chaque
      onglet, les erreurs attendues ; pytest et Vitest comparent les onglets en
      erreur des deux validations.

15. **État du calcul.** Un réducteur pur, `etatCalcul(etat, evenement)`,
    testé par Vitest, ignore tout événement d'une `requete` périmée. États :
    `chargement`, `verification`, `pret`, `refusee`, `en_cours`, `termine`,
    `arrete`, `sans_resultat`, `impossible`, `panne`.
    - `ClientMoteur` transforme `onerror` et `messageerror` du worker (mémoire
      épuisée, Pyodide en panne, jsDelivr injoignable) en `panne`.
    - Une `panne` après au moins un `calendrier` s'affiche comme `arrete`,
      avec le message de la panne : le meilleur calendrier reste affiché. Après `termine`,
    `arrete` ou `sans_resultat`, un nouveau calcul repasse par
    `verification` et le worker du calcul est terminé ; le suivant n'est
    créé qu'à la demande suivante, pour qu'un échec de son chargement
    n'efface pas le résultat affiché. Le dernier calendrier valable, la saison calculée et
    l'heure sont gardés dans `localStorage` à chaque `calendrier` non
    provisoire, sous une clé par nom de saison préfixée par
    `planificateur-championnat:` (l'origine `github.io` est partagée). À
    l'ouverture, un calendrier gardé pour cette saison est proposé (état
    `garde`).

### Vérification continue

16. **Intégration continue.** Un workflow lance pytest (avec
    `highspy==1.13.1`, la version de Pyodide), Vitest et un test de fumée
    Pyodide sous Node (paquet npm `pyodide` 314.0.8 : `web.run` sur une saison
    de 4 équipes, 5 secondes) à chaque push et pull request touchant
    `src/planificateur/`, `tests/` ou `web/app/`. Le workflow de publication
    suit les mêmes chemins.

## Conséquences

- La page ne fait plus aucun calcul métier.
- Changements dans le code Python existant : `Options` (deux champs),
  `SeasonModel.optimize` et `fixtures_from`, `Backend.solve` (deux rappels),
  `resolution.solve` (`on_schedule`, vérification et mesure), `diagnose`
  (`fallback_options`), `config` (`previous_pairs`,
  `equipes_du_lieu_ignorees`). La ligne de commande garde son comportement.
- Un calcul interrompu (onglet fermé, veille) perd le travail en cours de
  l'étape, mais pas le dernier calendrier envoyé.
- jsDelivr devient une dépendance de fonctionnement. Héberger Pyodide avec le
  site (environ 30 Mo) reste possible plus tard sans changer le reste.
- Durée maximale annoncée : 12 heures, plus 30 minutes de diagnostic et le
  calendrier provisoire si la saison est impossible.

## Ordre d'implémentation

Les mesures décident de l'architecture : elles passent en premier.

1. **Essai jetable dans Chrome**, saison synthétique de 25 équipes (taille
   LIEV) et saison d'exemple :
   - durée d'une étape avec et sans rappels du simplexe et du point intérieur ;
   - une exception dans un rappel ;
   - pic de mémoire (`wasmMemory.buffer.byteLength`) et plus long silence
     (présolve, LP racine) ;
   - une heure de calcul onglet en arrière-plan ;
   - le chargement du code par `import.meta.glob`, en `vite build` et
     `vite dev`.
2. **Python**, testé en natif avec highspy 1.13.1 : `Options.deadline` et
   `on_tick`, rappels de `HighsBackend`, `fixtures_from`, `on_schedule` et
   `on_stage`. Les tests existants garantissent que la ligne de commande ne
   change pas.
3. **`web.py`** : `season_from_page`, `check`, `run`, `previous_pairs`,
   section des erreurs, saisons de test `tests/pages`.
4. **`ClientMoteur` et `etatCalcul`**, testés par Vitest avec un faux worker ;
   test de fumée Pyodide sous Node ; intégration continue.
5. **Écrans branchés**, bandeau « version d'essai », publication de
   `web/app/` et redirection depuis `maquette/`. La page est alors livrable :
   une saison impossible affiche les vérifications rapides.
6. **Saisons impossibles** : diagnostic borné, possibilités avec
   identifiants, clé `equipes_du_lieu_ignorees` et son champ.

## Mesures du 14 décembre 2026

Essai jetable (`web/essai/mesures.html`), Chrome, Pyodide 314.0.8, highspy
1.13.1, un objectif à la fois.

| Mesure                                         | Saison d'exemple | 25 équipes, 25 dates |
| ---------------------------------------------- | ---------------- | -------------------- |
| Construction du modèle et du premier objectif  | 0,1 s            | 1,2 à 1,7 s          |
| Mémoire WebAssembly après un objectif          | 155 Mo           | 108 Mo               |
| Mémoire après plusieurs calculs, même worker   | 224 Mo           | 224 Mo               |
| Rappels `cbMipInterrupt` par minute            | environ 480      | environ 17           |
| Rappels du simplexe et du point intérieur      | 0                | 0                    |
| Plus long silence, onglet au premier plan      | 4,9 à 6,1 s      | 8,8 à 10,9 s         |
| Plus long silence, jusqu'à la preuve, arrière-plan |             | 66,5 à 72,3 s        |
| Exception dans un rappel                       | relevée, arrêt en 2 s |                 |

Conséquences :

- **Rappels du simplexe et du point intérieur abandonnés** : jamais appelés
  pendant une résolution MIP.
- Les deux objectifs essayés en arrière-plan ont été prouvés en 81 et
  117 s ; le long silence précède la preuve, au premier plan comme en
  arrière-plan probablement (non mesuré au premier plan). L'essai d'une heure
  en arrière-plan reste à faire avec la vraie page, sur un calcul complet.
- **Aucune garantie de signe de vie.** Le solveur peut se taire plus d'une
  minute. La page affiche « Dernière nouvelle du calcul : HH:MM:SS » et ne
  parle de blocage qu'après 10 minutes de silence ; même alors elle ne
  propose que d'attendre ou d'arrêter (le meilleur calendrier reste gardé).
- **Un worker neuf par calcul confirmé** : la mémoire ne redescend jamais
  (155 puis 224 Mo dans le même worker).
- **Mémoire raisonnable** : 25 équipes tiennent en moins de 250 Mo.

## Reporté après la première version

Prévu ci-dessus mais pas dans la première version branchée (revue A du code,
15 décembre 2026) :

- le format versionné et `migrer` (points 6 et 7) : la page normalise les
  dates à la saisie, `web.py` à la lecture ;
- le `resume` dans `calendrier` et les versions dans `pret` (point 8) ;
- la lecture du CSV de la saison précédente par Python dans la page : la page
  garde `lireAffiches`, aligné sur `read_previous_csv` ;
- l'onglet Objectifs garde son propre calcul des objectifs sans données ;
  l'écran Calcul utilise celui de Python ;
- les saisons de test communes à pytest et Vitest : pytest seul vérifie
  l'onglet de chaque erreur ;
- les saisons impossibles (points 12 et 13) : ni diagnostic borné, ni
  possibilités, ni calendrier provisoire, ni `equipes_du_lieu_ignorees`.
  L'événement `impossible` ne porte que `problemes_certains` ; la page dit
  que la suite arrive dans une prochaine version ;
- les signes de vie entre les phases (point 10) : un seul avant `solve`. La
  construction (1,7 s à 25 équipes) reste loin du seuil de 10 minutes ;
- `previous_pairs` (Python), `lirePaires` (client) et la demande `paires` du
  worker existent mais ne sont pas encore appelés par la page ;
- l'estimation affichée avant la vérification compte tous les objectifs
  choisis, y compris ceux sans données ;
- la clé `localStorage` par nom de saison : deux saisons au même nom partagent
  leur calendrier gardé ; la page le dit quand la saison diffère.

## Ce qui n'est pas décidé ici

- La reprise d'un calcul interrompu au point où il s'était arrêté : on garde
  le calendrier, pas l'état du solveur.
- Le critère d'acceptation à 12 heures (atteindre la référence CP-SAT dans
  Chrome), mesuré à part, sur une nuit.
