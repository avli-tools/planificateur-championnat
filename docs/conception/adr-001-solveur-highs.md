# ADR 001 : un second solveur, HiGHS, pour une version web

- Date : 14 décembre 2026
- Statut : prototype accepté (critère : CP-SAT sur un cœur) ; version web
  freinée par la lenteur de HiGHS en WebAssembly, décision en attente
- Branche : `prototype-highs`

## Contexte

On veut une app web statique, avec le code Python exécuté dans le navigateur
par Pyodide. OR-Tools n'existe pas pour Pyodide : pas de wheel WebAssembly, et
il ne fait pas partie des paquets de Pyodide. HiGHS (`highspy`) en fait
partie, en version 1.13.1 dans Pyodide stable.

## Décision

- Ajouter HiGHS comme second solveur, choisi par `Options.solver` ou
  `--solveur highs`. CP-SAT reste le solveur par défaut.
- Une interface commune (`solveur.SolverModel`) avec deux implémentations,
  `modele.CpSatModel` et `modele_highs.HighsModel`. La boucle lexicographique
  (`resolution.py`) et le diagnostic (`diagnostic.py`) sont écrits une seule
  fois.
- Le chemin HiGHS n'importe jamais OR-Tools, ce qu'un test vérifie dans un
  sous-processus où l'import d'OR-Tools est bloqué.
- La formulation MILP est décrite dans `formulation-milp.md`, et les
  diagrammes sont dans ce dossier.

## Démarche

1. Tests d'abord : la suite existante tourne avec les deux solveurs, et
   `tests/test_solveurs.py` ajoute l'accord entre solveurs, l'absence
   d'OR-Tools, les statuts et le critère d'acceptation. Une revue des tests a
   trouvé trois tests qui passaient pour une mauvaise raison ; ils ont été
   corrigés.
2. Conception PlantUML, puis revue avec un prototype jetable. Elle a changé la
   formulation (fenêtres au lieu de paires, rangs créés à la demande), l'ordre
   des appels HiGHS et la mesure des valeurs d'étape.
3. Implémentation : 140 tests passent, dont tous ceux de HiGHS. Ils passent
   aussi avec `highspy` 1.13.1, la version de Pyodide stable.

## Mesures sur la saison d'exemple

11 équipes, 22 dates. Un cœur imposé avec `taskset`, sauf la ligne à 8 cœurs.
Valeurs des étapes 1 à 5 : écart minimal entre engagements, puis entre matchs,
sommes par équipe des deux, régularité (plus bas = mieux).

| Solveur | Temps par étape | Étapes 1 à 5               | Total |
| ------- | --------------- | -------------------------- | ----- |
| CP-SAT  | 60 s, 8 cœurs   | 5, 12, 153, 259, 668,4     | 191 s |
| CP-SAT  | 60 s, 1 cœur    | 5, 12\*, 128, 252, 771,6   | 299 s |
| HiGHS   | 20 s, 1 cœur    | 5, 12, 141, 211, 698,4     | 80 s  |
| HiGHS   | 60 s, 1 cœur    | 5, 12, 149, 210, 662,4     | 200 s |

\* non prouvé. Les étapes 3 à 5 ne sont prouvées par aucun solveur.

## Lecture

- Sur un cœur, ce qu'aura un onglet de navigateur, HiGHS fait mieux que
  CP-SAT : il prouve les étapes 1 et 2, obtient 141 contre 128 à l'étape 3, et
  met 80 s au lieu de 299 s.
- Face à CP-SAT sur 8 cœurs, HiGHS perd à l'étape 3 (141 ou 149 contre 153).
  Le premier critère, « au moins aussi bon que la meilleure valeur connue »,
  n'était donc pas atteint (voir la décision ci-dessous).
- Comme les étapes sont lexicographiques, l'étape 4 (211 contre 259) ne compte
  qu'après l'étape 3.

## Décision sur le critère (14 décembre 2026)

HiGHS est comparé à CP-SAT sur un cœur, ce qu'aurait un onglet de navigateur :
`REFERENCE = (5, 12, 128, 252, 771.6)` dans `tests/test_solveurs.py`. Le test
d'acceptation passe (5, 12, 141, 211 en 80 s).

## Essai dans Pyodide (`web/essai-pyodide.html`)

Pyodide 314.0.8, highspy 1.13.1, navigateur intégré de l'app Claude, panneau
affiché. Le code se charge sans OR-Tools et le calendrier produit passe le
validateur indépendant. Mais HiGHS y est environ dix fois plus lent qu'en natif.

| Mesure                                 | Natif, 1 cœur, 1.13.1 | Navigateur |
| -------------------------------------- | --------------------- | ---------- |
| Chargement Pyodide et highspy          | sans objet            | 3,6 s      |
| Construction du modèle                 | 0,2 s                 | 0,2 s      |
| Étape 1 prouvée optimale (5)           | 11,6 s                | 114 s      |
| Cinq étapes, 20 s par étape : étapes   | 5, 12, 129, 274       | 1, 1, 51, 123 |

Avec 20 s par étape, le navigateur ne trouve qu'un calendrier valide mais
médiocre (écarts minimaux de 1 jour). Pour la même qualité qu'en natif, il
faudrait compter de l'ordre de 15 à 20 minutes de calcul dans l'onglet.

À noter : en natif, highspy 1.13.1 est un peu moins bon que 1.16.1 (étape 1
prouvée en 11,6 s au lieu d'environ 4 s, étape 3 à 129 au lieu de 141).

## Ce qui reste ouvert

- La version web : accepter un calcul de 15 à 20 minutes dans un Web Worker
  (outil utilisé une fois par saison), ou garder le calcul hors du navigateur
  (petit serveur, ou la ligne de commande) et ne mettre dans la page que la
  saisie, la vérification et l'affichage, qui sont en Python pur.
- Une recherche locale (« fixer puis optimiser ») pour les étapes 3 et 4,
  proposée en revue, pourrait combler l'écart avec la référence 8 cœurs. Non
  essayée.
- Défaut déjà présent dans le diagnostic : si la minimisation des contraintes
  à ignorer s'arrête sur la limite de temps, le nombre trouvé est présenté
  comme le minimum sans preuve. HiGHS sur un cœur le rendra plus fréquent.
- Pour une version web : `ortools` reste une dépendance obligatoire du paquet.
  L'essai contourne la question en chargeant les fichiers source directement ;
  une vraie page devra faire de même ou passer `ortools` en dépendance
  optionnelle.
- L'essai bloque l'onglet pendant le calcul : une vraie page devra lancer
  Pyodide dans un Web Worker.
