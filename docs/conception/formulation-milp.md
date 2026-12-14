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
