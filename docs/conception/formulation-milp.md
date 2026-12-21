# Formulation MILP pour HiGHS

Même problème que `modele.py` (CP-SAT), écrit uniquement avec des contraintes
linéaires. Notation : `t` équipe, `d` date, `p` paire, `D[d]` jour de la date
`d` depuis la première, `N` matchs par équipe, `L` durée de la saison en jours.

## Variables de décision

- `x[p,d]` binaire : la paire `p` joue à la date `d`.
- `o[t,d]` binaire : l'équipe `t` organise à la date `d`.
- `jouer[t,d] = somme des x[p,d] pour p contenant t` : expression, pas de
  variable.
- `eng[t,d] = jouer[t,d] + o[t,d]` : engagement, expression.

## Contraintes obligatoires

Toutes sont déjà linéaires dans `modele.py` et se recopient telles quelles :

- `somme_p x[p,d] = matchs_par_date` ;
- `somme_t o[t,d] = 1` ;
- `eng[t,d] <= 1` (organiser ou jouer, pas les deux, au plus un match) ;
- `somme_d jouer[t,d] = N` et `somme_d o[t,d] = organisations_par_equipe` ;
- charges : `somme_{d dans fenêtre} eng[t,d] <= maximum` (et de même pour
  `jouer`) ;
- `somme_d x[p,d] <= 1`.

## Contraintes locales relâchables

Avec `relax_local`, chaque contrainte reçoit une binaire `k` (gardée). Aucune
constante « big-M » n'est nécessaire, car les termes sont déjà bornés par 1 :

| Contrainte          | Forme stricte              | Forme relâchable              |
| ------------------- | -------------------------- | ----------------------------- |
| Indisponibilité     | `eng[t,d] = 0`             | `eng[t,d] <= 1 - k`           |
| Présence imposée    | `jouer[t,d] = 1`           | `jouer[t,d] >= k`             |
| Rencontre interdite | `somme_d x[p,d] = 0`       | `somme_d x[p,d] <= 1 - k`     |
| Rencontre imposée   | `somme_d x[p,d] = 1`       | `somme_d x[p,d] >= k`         |
| Match fixé          | `x[p,d] = 1`, `o[o,d] = 1` | `x[p,d] >= k`, `o[o,d] >= k`  |

## Écarts minimaux (étapes 1 à 4) : formulation par seuils

CP-SAT numérote les événements et prend un `min`. En MILP, c'est faible (des
contraintes de type « big-M »). On utilise plutôt des seuils.

- `V = v1 < v2 < … < vm` : les écarts en jours possibles entre deux dates,
  limités à `floor(L / (c - 1))`, où `c` est le nombre d'événements par équipe.
  On ne peut pas espacer `c` événements de plus que cela.
- `z[t,v]` binaire : « tous les événements de `t` sont à au moins `v` jours les
  uns des autres ».
- Monotonie : `z[t,v(i+1)] <= z[t,v(i)]`.
- Fenêtres (cliques) : pour chaque seuil `v` et chaque date de début, la plus
  longue suite `W` de dates consécutives d'étendue `< v`. Contrainte :
  `somme_{d dans W} ev[t,d] + (m_W - 1) z[t,v] <= m_W`, avec `m_W = min(|W|, c,
  maximum de charge si l'étendue de W est < jours de charge)`. Avec `z = 1`, au
  plus un événement dans `W` ; avec `z = 0`, la contrainte est déjà vraie.
- On ne garde que les fenêtres maximales, et pour une même fenêtre le plus
  petit seuil : la monotonie propage aux seuils plus grands.
- Version initiale par paires de dates (`ev + ev' + z <= 2`) abandonnée après
  revue : sa relaxation linéaire est bien plus faible (borne 50 au lieu de 29,8
  pour l'écart entre matchs de l'exemple, optimum 12), et l'étape 1 n'était pas
  prouvée en 20 s contre 4 s avec les fenêtres.
- `écart[t] = somme_i (v(i) - v(i-1)) z[t,v(i)]`, avec `v0 = 0`.
- Global : `z[v] <= z[t,v]` pour toute équipe, `écart = somme_i (v(i) -
  v(i-1)) z[v(i)]`.

Pourquoi c'est exact : le plus petit écart réel `g` d'une équipe est l'un des
`v`. À l'optimum, `z = 1` pour tous les seuils `<= g` et `0` au-delà, donc la
somme vaut exactement `g`. `v1` est toujours atteignable (deux dates distinctes
sont à au moins `v1`).

Cas limite : avec `c < 2`, l'écart vaut 0, comme dans `modele.py`.

Le même schéma sert pour les engagements (`ev = eng`, `c = N +
organisations`) et pour les matchs (`ev = jouer`, `c = N`).

Taille mesurée sur l'exemple (11 équipes, 22 dates) : 1452 binaires `x` et `o`,
792 binaires `z`.

## Régularité (étape 5) : rangs

Les rangs ne sont créés qu'au moment de l'étape 5 : présents dès le départ,
leurs 836 binaires faisaient passer l'étape 1 de « 5, prouvé en 4 s » à « 4, non
prouvé en 20 s ».

- `r[t,d,k]` binaire, pour les `k` possibles à la date `d` (comme `modele.py`) :
  la date `d` porte le `k`-ième match de `t`.
- `somme_k r[t,d,k] = jouer[t,d]` et `somme_d r[t,d,k] = 1`.
- Ordre, forme forte : pour tout `d` et tout `k < N-1`, `somme_{d' <= d}
  r[t,d',k+1] <= somme_{d' < d} r[t,d',k]`. Le `(k+1)`-ième match n'est pas
  avant que le `k`-ième ait eu lieu.
- Coût : `somme |(N+1) D[d] - (k+1) L| r[t,d,k]`, divisé par `N+1` à
  l'affichage, comme dans `modele.py`.

## Résolution

- La valeur d'une étape est recalculée sur le calendrier (`summarize`) : la
  somme des `z` d'une solution non prouvée peut sous-estimer le vrai écart.
- Le gel d'une étape se fait par une nouvelle ligne `expr >= valeur` (ou `<=`),
  avec cette valeur recalculée, toujours atteignable en montant les `z`.
- Ordre imposé par highspy : d'abord l'objectif (`setObjective`, qui réécrit
  tous les coûts et efface un point de départ déjà donné), puis le point de
  départ, puis `solve()`.
- Le point de départ est creux, sur `x` et `o` seulement : une solution
  complète complétée par des zéros pour les nouveaux rangs serait infaisable et
  rejetée sans erreur. HiGHS complète le reste.
- Objectif nul (`optimize(None)`) : tous les coûts remis à 0.
- Une contrainte ou un objectif constant (`sum([])` vaut 0) n'est pas transmis.
- `silent()` : HiGHS écrit sinon son journal sur la sortie standard.
- `mip_heuristic_effort = 0.3` : mesuré en revue, aide les étapes 3 à 5.
- Les objectifs sont entiers : `mip_rel_gap = 0`, `mip_abs_gap = 0.99`.
- `random_seed = options.seed`, `time_limit = options.time_limit`.
- `threads = 1` toujours, quel que soit `workers` : HiGHS initialise son
  ordonnanceur de threads une fois par processus, et Pyodide n'a pas de
  threads.
- Solution présente : `getInfo().primal_solution_status == 2`. Lecture des
  binaires avec le seuil `> 0.5`.
- `status_of(statut, solution ?)` : `kOptimal` donne `optimal`, `kInfeasible`
  et `kUnboundedOrInfeasible` donnent `impossible` ; sinon `faisable` s'il y a
  une solution, `inconnu` sinon.

## Version 2 : ajouts (ADR 002)

Le corps de ce document décrit la v1 (`o`, organisations, `matchs_par_date`).
Cette section le corrige par ajouts ; une réécriture en une seule formulation
v2 est prévue à l'étape de nettoyage, avec le README.

Notations : `C_d` capacité de la date `d` (`matches_on`), `x[p,d]` le match de
la paire `p` à la date `d`, `a[t,d]` l'aide de l'équipe `t`, `j[d]` la date est
jouée, `b[t]` le match bonus de l'équipe `t` (seulement si `t` est dans
`bonus`), `n` le nombre d'équipes, `m` les matchs par équipe.

- **Capacité :** `Σ_p x[p,d] = C_d` sur une date obligatoire, `≤ C_d` sur une
  date de réserve.
- **Date jouée :** `jouer[t,d] + a[t,d] ≤ j[d]` pour chaque équipe (une seule
  ligne, plus serrée que `x[p,d] ≤ j[d]`), et `j[d] ≤ Σ_p x[p,d]`. Sur une
  date obligatoire, `j[d]` est la constante 1 et `Σ_p x[p,d] = C_d` ; seules
  les dates de réserve ont `Σ_p x[p,d] ≤ C_d` et, avec `C_d = 1`, `j[d]` égal
  à l'expression `Σ_p x[p,d]`.
- **Matchs par équipe :** `Σ_{p∋t,d} x[p,d] = m + b[t]`.
- **Aide :** si la ligue a des aides, `Σ_t a[t,d] = j[d]` et
  `a[t,d] + Σ_{p∋t} x[p,d] ≤ 1`. Nombre d'aides par équipe : `= k` si
  `aides_par_equipe` vaut `k` ; sinon, avec `U = Σ_d j[d]`,
  `U − n + 1 ≤ n · Σ_d a[t,d] ≤ U + n − 1`, ce qui donne exactement
  `⌊U/n⌋` ou `⌈U/n⌉` en entiers.
- **Équipes du lieu :** pour une date `d` d'un lieu `L` et une paire `p` sans
  équipe de `L`, `x[p,d] + k[L,d] ≤ 1`, où `k[L,d]` vaut 1 (règle gardée) ou
  est une variable relâchable pour le diagnostic. La règle porte ainsi sur
  chaque match, et se relâche pour la date entière.
- **Matchs dans le lieu (ADR 006) :** pour une équipe `t` de la liste du lieu
  `L`, `Σ_{d : lieu(d) = L} jouer[t,d] ≥ k[t,L]`, relâchable par couple.
- **Plafond :** seuils `{v ∈ V : v < plafond} ∪ {plafond}`, ce dernier
  seulement si un écart au moins égal au plafond est atteignable. La fenêtre
  du seuil `plafond` est « étendue < plafond ». Tronquer `V` à `v ≤ plafond`
  serait faux quand le plafond n'est pas lui-même un écart possible : avec les
  dates `IRREGULAR` et 21, les seuils seraient {2, 4, 10, 12, 14, 16} et un
  écart de 26 jours vaudrait 16 au lieu de 21.
- **Matchs joués par équipe :** `jouer[t,d]` est une variable définie par
  `jouer[t,d] = Σ_{p∋t} x[p,d]`, continue dans [0, 1] pour HiGHS, entière
  pour CP-SAT. Les cliques, seuils, rangs, `deplacements` et `jours` s'écrivent
  sur `jouer` : à 25 équipes, le modèle passe de 583 000 à 174 000 non-zéros
  (mesure de la seconde revue).
- **Bornes par équipe.** Le nombre d'événements varie (bonus, aides en ⌊U/n⌋
  ou ⌈U/n⌉). Règles exactes, toute borne max devant rester sûre :
  - matchs : `c_t^min = m`, `c_t^max = m + 1` si `t` est bonus, `m` sinon ;
  - aides, `aides_par_equipe = k` : exactement `k` ; omis :
    `[⌊U_min/n⌋, ⌈U_max/n⌉]`, avec `U_min` le plus petit nombre de dates dont
    la capacité suffit à `⌈n·m/2⌉` matchs (dates prises par capacité
    décroissante), et `U_max = min(nombre de dates, ⌊(n·m + |bonus|)/2⌋)` ;
  - engagements : somme des deux.
- **Cliques.** Pour une fenêtre `W` : cliques de matchs avec
  `m_W = min(|W|, c_t^max, charge de matchs)`, et la charge d'engagements en
  plus seulement si la ligue n'a pas d'aide ; cliques d'engagements avec la
  seule charge d'engagements. Appliquer la charge de matchs aux cliques
  d'engagements rend `ecart_engagements` infaisable après le gel (erreur
  reproduite par la seconde revue).
- **Seuils.** Bornés par `⌊L/(c_t^min − 1)⌋`. Le seuil `plafond` est
  **atteignable** s'il ne dépasse pas le plus grand seuil retenu, c'est-à-dire
  un écart possible entre deux dates qui respecte aussi cette borne.
  Les écarts sont sautés dès que `m = 1`, bonus ou non : une équipe sans deux
  matchs n'a pas d'écart, et le plafond pourrait ne pas être un seuil.
- **Rangs.** Rang `k < m` : dates de rang `k` à `D − (m − k)` (utiliser `m`, et
  non `m + 1`, sinon on interdit des calendriers valides des équipes bonus).
  Rang bonus `k = m` : à partir de la date de rang `m`.
- **Régularité et bonus :** le diviseur reste celui de `m` (la saison). Le
  match bonus a le rang `k = m`, dont la position idéale est `L`, avec
  `Σ_d r[t,d,m] = b[t]` ; il n'existe que pour les équipes bonus. `L` inclut
  les dates en trop, même vides.
- **Déplacements :** `Σ_{(t,L)} Σ_{d : lieu(d) = L} (Σ_{p∋t} x[p,d] + a[t,d])`.
- **Jours :** `y[t]` entier, borné par
  `[⌈c_t^min / jours de semaine⌉, c_t^max]`,
  `y[t] ≥ Σ_{d : jour(d) = w} (jouer[t,d] + a[t,d])` pour
  chaque jour de semaine `w`, objectif `Σ_t y[t]` à minimiser.
- **Nouvelles affiches :** `Σ_{p ∈ précédentes} Σ_d x[p,d]` à minimiser.
- **Matchs bonus :** `Σ_t b[t]` à maximiser.

### Valeur du solveur et indices

- Chaque objectif est entier dans l'unité du solveur : `mip_abs_gap = 0,99` en
  dépend. `solver_value = Outcome.value / divisor`, comparée avec tolérance.
- En maximisation, les seuils `z` sous-estiment : valeur du solveur ≤ valeur
  mesurée ≤ optimum, donc égalité quand l'étape est prouvée. En minimisation
  de `jours`, symétrique avec `y`. Les autres objectifs sont des fonctions de
  `x`, `a`, `b`.
- Le gel `expr ≥ valeur mesurée` reste faisable (on peut monter les `z`).
  Après le gel, les indices ne portent que sur `x`, `a`, `b` : les `z` du
  solveur violeraient la nouvelle borne.
- Un objectif constant (par exemple `deplacements` sans date dans un lieu
  listé) n'appelle pas le solveur : il est mesuré sur le calendrier final et
  marqué prouvé. Si aucune étape n'appelle le solveur, `optimize(None)` produit
  le calendrier.
- Vérifications rapides : `min_d = max(0, ⌈n·m/2⌉ − capacité des autres
  dates)`, et la règle des équipes du lieu compare les équipes de la liste
  disponibles à `min_d`, pas à la capacité de la date.

## Matchs à trois équipes (ADR 005)

Avec `q` équipes par match (2, ou 3 pour les Poussins), la variable de décision
porte sur un groupe : `x[g,d]`, où `g` parcourt les combinaisons de `q` équipes
dans l'ordre de `itertools.combinations`. À deux, les groupes sont les paires,
dans le même ordre : le modèle est celui décrit plus haut, et un test compare
son empreinte complète (colonnes, bornes, coefficients, ordre) à celle d'avant
le changement.

- `jouer[t,d] = Σ_{g∋t} x[g,d]`, capacité `Σ_g x[g,d]`, et `Σ_d x[g,d] ≤ 1` : un
  même trio ne joue jamais deux fois ; une paire peut revenir avec une autre
  troisième équipe.
- `meets(p) = Σ_{g ⊇ p} Σ_d x[g,d]`, le nombre de matchs où la paire `p` est
  ensemble.
- Rencontre interdite : une ligne par groupe de la paire,
  `Σ_d x[g,d] + k ≤ 1`. Exacte parce que chaque groupe joue au plus une fois ;
  levée, la paire est libre. Toujours aucune big-M.
- Rencontre imposée : `meets(p) ≥ k`. Match fixé : `x[g,d] ≥ k` pour le trio.
- Pas d'équipe aide à trois.
- Nombre de matchs : `⌈n·m/q⌉ ≤ U ≤ ⌊(n·m + |bonus|)/q⌋`. Les vérifications
  comptent `q × capacité` places par date.
- **Varier les adversaires** : `r[p] ≥ meets(p) − 1`, `r[p]` continue sur
  `[0, m]`, minimiser `Σ_p r[p]`. Une variable binaire interdirait en cachette
  qu'une paire se retrouve trois fois.
- **Nouvelles affiches** : `Σ_{p ∈ précédentes} meets(p)`, égal à l'expression
  d'avant à deux.
