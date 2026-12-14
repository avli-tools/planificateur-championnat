# ADR 002 : un seul modèle, un adaptateur par solveur, des objectifs en stratégies

Date : 14 décembre 2026. Statut : accepté, implémenté.

## Contexte

La version 1 a deux modèles complets, `CpSatModel` (`modele.py`) et
`HighsModel` (`modele_highs.py`), qui écrivent chacun toutes les contraintes et
tous les objectifs. La version 2 ajoute quatre objectifs (`matchs_bonus`,
`deplacements`, `jours`, `nouvelles_affiches`), un plafond, une règle de lieu
relâchable, l'aide désactivable, la capacité par date et les matchs bonus. Avec
deux modèles, chaque ajout s'écrit et se teste deux fois, et les deux versions
peuvent diverger sans que personne ne le voie : c'est exactement le risque que
la revue des tests a relevé.

## Décision

1. **Adapter.** Une interface `Backend` minimale et deux adaptateurs,
   `CpSatBackend` et `HighsBackend`, qui ne voient que des indices de colonnes :
   - `new_var(bas, haut, entier)` : une colonne, son indice ;
   - `add(expr, bas, haut)` : une contrainte d'intervalle, jamais de
     comparaison chaînée (CP-SAT la refuse) ;
   - `hint(valeurs)` : point de départ du prochain `solve`, qui remplace le
     précédent ;
   - `solve(expr | None, maximize, options) -> Outcome`, constante de
     l'objectif comprise ;
   - `value(colonne)` : valeur d'une colonne dans la dernière solution.

   Les expressions sont celles du modèle (`lineaire.Lin` : termes et
   constante), pas celles des solveurs (décidé à l'implémentation). Le modèle
   s'écrit ainsi une seule fois, `HighsBackend` reçoit ses lignes en bloc
   (numpy), et la question « cette expression est-elle constante ? » se pose
   sans solveur. Tout ce qui est propre à un solveur est confiné dans
   l'adaptateur : threads, graine, mode silencieux, objectif avant le point de
   départ, coefficients entiers pour CP-SAT.
2. **Un modèle unique.** `SeasonModel` écrit une seule fois toutes les
   contraintes en linéaire, avec la formulation par seuils et cliques déjà
   validée pour HiGHS (`formulation-milp.md`). CP-SAT accepte cette formulation
   telle quelle.
3. **Registre de stratégies, sans hiérarchie.** Chaque objectif est une
   instance d'une seule `@dataclass Criterion` (nom, libellé, sens,
   `has_data`, `divisor`, `build`) : le `StageSpec` de la v1 étendu. Les
   quatre écarts sont quatre instances d'une même fonction paramétrée.
   `objectifs.CRITERIA` les recense ; `active(season)` donne l'ordre du YAML
   moins les objectifs sans données. C'est `resolution` qui appelle
   `criterion.build(model)` : `modele.py` ne connaît aucun objectif et offre
   seulement un cache `memo(clé, fabrique)` pour les variables partagées
   (seuils, rangs). La mesure reste dans `validateur.score`, indépendante du
   modèle (ADR 001), et un test exige `set(score) == set(CRITERIA)`.
4. **Double valeur d'étape.** La valeur mesurée sur le calendrier reste la
   référence (ADR 001) ; la valeur du solveur est exposée à côté, et les tests
   exigent leur égalité quand l'étape est prouvée.
5. **Progression.** `solve` accepte un rappel
   `on_progress(i, n, libellé, secondes_restantes)`, dont la page web a besoin
   pour sa barre de progression ; `secondes_restantes` est le maximum restant du
   budget global, report compris. Le CLI l'affiche aussi.
6. **Façade `solveur`.** `solveur.py` reste le seul point d'entrée du modèle :
   `build(season, solver, relax_local) -> SeasonModel`, plus `Outcome`,
   `SoftConstraint` et `local_constraints`. Toute résolution passe par
   `SeasonModel.optimize` ; `resolution` et `diagnostic` n'instancient jamais
   un adaptateur eux-mêmes. `status_of` passe dans `adaptateurs/highs.py`.
7. **Constantes.** `Lin.is_constant()` dit si une expression n'a aucun terme
   variable. Le modèle s'en sert pour vérifier lui-même les contraintes
   constantes (une contrainte constante fausse rend la saison impossible sans
   appel au solveur) et `resolution` pour reconnaître un objectif constant ;
   les adaptateurs ne filtrent rien eux-mêmes.
8. **Calendrier toujours produit.** Si aucune étape n'a appelé le solveur
   (`objectifs: []`, ou toutes les étapes constantes), `resolution` appelle
   `optimize(None)`. Les étapes constantes sont mesurées sur le calendrier final
   et marquées prouvées.
9. **Budget de temps global.** Le temps se règle par étape (demande de
   Vincent), mais une étape prouvée avant sa limite cède son temps restant aux
   étapes suivantes. La barre de progression affiche le temps restant du budget
   global.
10. **Cible navigateur.** Le calcul tourne dans un Web Worker et dure le temps
    qu'il faut, jusqu'à 12 heures (décidé par Vincent le 14 décembre 2026,
    après les mesures ci-dessous) : on n'optimise pas HiGHS pour Pyodide, on
    lui laisse le temps, au plus 2 heures par étape. Le meilleur calendrier
    est gardé à la fin de chaque étape, et la personne peut arrêter le calcul
    pour le garder. Le critère d'acceptation est une mesure réelle dans
    Chrome qui atteint les valeurs de référence de CP-SAT en moins de
    12 heures. Les 90 s natives restent un test de non-régression.

## Pourquoi des patrons de conception ici

Les études contrôlées sur les patrons (Prechelt et al., 2001, sur la
maintenance de programmes avec ou sans patrons) concluent qu'un patron aide
quand le besoin de variation est réel et documenté, et coûte quand il est
spéculatif. Ici les deux points de variation sont réels et déjà exercés : deux
solveurs en service, et huit objectifs dont l'ordre se règle par saison. On
n'introduit pas d'autre abstraction (pas de fabrique abstraite, pas de
visiteur).

## Conséquences

- Ajouter un objectif : une stratégie, une entrée du registre, une valeur dans
  `validateur.score`, des tests. Aucun changement dans les adaptateurs.
- `modele.py` et `modele_highs.py` sont remplacés par `modele.py`
  (`SeasonModel`) et `adaptateurs/cpsat.py`, `adaptateurs/highs.py`.
  `solveur.py` reste, comme façade. `adaptateurs/__init__` n'importe pas
  `cpsat`, et `solveur.build` importe l'adaptateur paresseusement : le chemin
  Pyodide ne charge jamais OR-Tools (vérifié par un test en sous-processus).
- **CP-SAT gagne au modèle unique.** Mesure de la revue sur l'exemple, un
  cœur, 20 s par étape : la formulation linéaire prouve les étapes 1 et 2 (5
  et 12) en 4 à 5 s chacune, la formulation native ne prouve rien en 20 s ; aux
  étapes 3 et 4, 143 et 278 contre 115 et 246. Aucun raccourci natif prévu.
- **Taille à 25 équipes (mesure de la seconde revue, HiGHS natif, un cœur).**
  25 équipes, 40 dates, 3 matchs, sans aide, 5 équipes bonus : 583 000
  non-zéros, 34 s, construction 4,6 s. Avec `jouer[t,d]` en variable définie
  par une égalité : 174 000 non-zéros, 14 s, construction 1,3 s. Décision :
  `jouer[t,d]` est une variable (continue dans [0, 1] pour HiGHS, entière pour
  CP-SAT), et `HighsBackend` construit les lignes en bloc avec numpy plutôt
  qu'avec `qsum`, car la construction en Python pèse lourd dans Pyodide.
- **Risque restant :** ce cas à 25 équipes est facile (plafond atteint par
  toutes les équipes) et demande déjà 140 à 340 s dans le navigateur. À
  mesurer dans Chrome sur les vraies données LIEV.

## Mesures du 14 décembre 2026 (saison d'exemple, un cœur)

| Étape                       | CP-SAT 60 s | HiGHS 15 s | HiGHS 60 s | Pyodide 15 s | Pyodide 60 s |
| --------------------------- | ----------- | ---------- | ---------- | ------------ | ------------ |
| `ecart_matchs`              | 12 p        | 12 p       | 12 p       | 1            | 12           |
| `ecart_matchs_equipes`      | 206 p       | 206 p      | 206 p      | 111          | 206 p        |
| `jours`                     | 36          | 36 p       | 36 p       | 36 p         | 36 p         |
| `regularite`                | 608,4       | 608,4 p    | 608,4 p    | 608,4 p      | 608,4 p      |
| `ecart_engagements`         | 5 p         | 5 p        | 5 p        | 1            | 1            |
| `ecart_engagements_equipes` | 136         | 128        | 135        | 53           | 47           |
| Durée totale                | 361 s       | 90 s       | 360 s      | 93 s         | 361 s        |

« p » : valeur prouvée optimale. Pyodide 314.0.8, highspy 1.13.1, Chrome, fil
principal de l'onglet. `REFERENCE` (tests/test_solveurs.py) reprend la colonne
CP-SAT 60 s.

- En natif, HiGHS égale CP-SAT et prouve davantage : le modèle unique tient.
- Dans Pyodide, la résolution est plusieurs fois plus lente qu'en natif. Avec
  le budget prévu de 90 s, l'écart minimal tombe à 1 jour : le critère
  d'acceptation n'est pas atteint. Avec 6 minutes, les quatre premières
  étapes rejoignent la référence, mais `ecart_engagements` reste à 1 jour
  (une équipe aide puis joue le lendemain) au lieu de 5.
