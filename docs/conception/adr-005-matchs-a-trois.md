# ADR 005 : les matchs à trois équipes

Date : 20 décembre 2026. Statut : accepté après deux revues (A, puis B à
froid), implémenté (voir « Écarts à l'implémentation » en fin de document).

## Contexte

Les besoins et les décisions de Vincent sont dans
`docs/web/besoins-matchs-a-trois.md`. En bref :

- une saison joue entièrement à deux ou entièrement à trois (les Poussins) ;
- un match à trois compte pour un dans les « matchs par équipe » de chacune
  des trois équipes ;
- une même paire peut se retrouver dans plusieurs matchs, mais c'est à
  éviter ; le même trio exact, jamais deux fois ;
- les rencontres imposées et interdites restent des paires : imposée, les deux
  équipes sont dans au moins un même match ; interdite, jamais dans le même
  match ;
- un match fixé à trois porte sur trois équipes ;
- une saison à trois n'a jamais d'équipe aide ;
- les exports gagnent une colonne « Équipe 3 », seulement à trois ;
- dans la page, passer de deux à trois puis revenir ne perd rien.

Le planning staff 2025-2026 donne l'ordre de grandeur : 9 équipes, 3 matchs
chacune, 9 matchs sur 7 dates. Le modèle compte alors 84 trios × 7 dates,
environ 600 variables de décision, contre 55 paires × 22 dates pour la
Ligue A. La taille n'est pas un sujet.

Ce qui existe et que cette décision réutilise :

- un seul modèle linéaire pour tous les solveurs (ADR 002), dont la variable
  de décision est aujourd'hui `x[p, d]` : la paire `p` joue la date `d` ;
- l'ADR 004 a préparé la grille : `Match.equipes` est une liste, `equipesDe`
  rend les équipes d'une ligne, `deplacer` et `echanger` déplacent le match
  entier ;
- l'aide désactivable (`aides_par_equipe: 0`, spécification v2) : une saison
  sans aide fonctionne déjà de bout en bout.

Notation : `q` le nombre d'équipes par match (pas `k`, déjà pris dans
`formulation-milp.md` et `modele.py`), `n` le nombre d'équipes, `m` les matchs
par équipe, `B` le nombre d'équipes bonus.

## Décision

### 1. Le réglage : `equipes_par_match`

```yaml
parametres:
  equipes_par_match: 3   # 2 par défaut
```

- Valeurs permises : 2 ou 3. Toute autre valeur est une erreur qui cite les
  deux valeurs possibles. La clé rejoint `_PARAMETER_KEYS`.
- `Season.match_size: int`, 2 par défaut.
- À trois, l'aide vaut 0. `aides_par_equipe` absent vaut 0 ; donné différent
  de 0, c'est une erreur : « Avec trois équipes par match, il n'y a pas
  d'équipe aide : retirez « aides_par_equipe » » (ou l'ancien nom
  `organisations_par_equipe`, s'il est celui écrit). Cette
  règle s'applique avant le calcul de `has_helpers` dans
  `_parse_parameters`, pour que `charge_engagements` ne soit pas exigé, et
  avant `_check_consistency`.
- Un match fixé avec une `aide` est déjà une erreur sans aide.

### 2. Le compte des places : un multiple de `q`

Aujourd'hui plusieurs calculs divisent par 2 ou testent la parité. À trois,
la règle est : `n·m + participations bonus` est un multiple de `q`. Le nombre
de matchs `U` vérifie `q·U = n·m + b`, avec `b` le nombre de participations
bonus utilisées, `0 ≤ b ≤ B`.

| Endroit                                     | Aujourd'hui                    | Avec `q`                                     |
| ------------------------------------------- | ------------------------------ | -------------------------------------------- |
| `config.match_count_range`                  | `⌈nm/2⌉`, `⌊(nm+B)/2⌋`         | `⌈nm/q⌉`, `⌊(nm+B)/q⌋` ; `q` en paramètre    |
| `_check_consistency`, places offertes       | `2 × Σ capacités`              | `q × Σ capacités`                            |
| `_check_consistency`, équipes par date      | `2 × capacité + aide`          | `q × capacité` (pas d'aide à trois)          |
| `_check_consistency`, parité                | « `nm` impair : ajoutez un bonus » | « 10 équipes × 2 matchs = 20 places, pas un multiple de 3 : il faut au moins 1 équipe bonus, il y en a 0 » |
| avertissement de participations bonus       | `2 × reach − places`           | `q × reach − places`                         |
| `played_dates_range`, repli                 | `⌈places/2⌉`                   | `⌈places/q⌉`                                 |
| `diagnostic._least_matches`                 | `⌈places/2⌉`                   | `⌈places/q⌉`                                 |
| `objectifs._bonus_possible`                 | via `matches_range`            | via `matches_range` (suit)                   |
| `saison.ts`, mêmes vérifications            | `2 ×`, « nombre impair »       | `q ×`, « pas un multiple de 3 »              |
| `formulation-milp.md`, spécification v2     | `U_max = ⌊(nm+B)/2⌋`, « pair » | `⌊(nm+B)/q⌋`, « multiple de q »              |

Exemples testés : 10 équipes × 2 matchs = 20 places, à trois, demande au moins
1 équipe bonus (7 matchs) ; 11 × 2 = 22 places en demande 2 ; 9 × 3 = 27
places n'en demande aucune.

### 3. Le modèle : un match est un groupe de `q` équipes

La variable de décision devient `x[g, d]` : le groupe `g` joue la date `d`,
où `g` parcourt les combinaisons de `q` équipes, dans l'ordre de
`itertools.combinations` sur les indices d'équipes. À deux, les groupes sont
les paires d'aujourd'hui, dans le même ordre : le modèle à deux ne change pas.
Un test le vérifie sur la saison exemple de la Ligue A : le modèle exporté au
format LP avant et après la modification est identique (empreinte du fichier,
enregistrée dans le test avant de toucher au modèle), ce qui attrape aussi une
permutation ou un coefficient changé.

- `SeasonModel` garde `self.pairs`, et gagne `self.groups` et
  `self.groups_of_pair[p]` (les groupes qui contiennent la paire `p`). À deux,
  `groups_of_pair[p] == [p]`.
- `meets(p) = Σ_d Σ_{g ∈ groups_of_pair[p]} x[g, d]` : le nombre de matchs où
  la paire `p` est ensemble.

| Contrainte                  | À deux (inchangé)                   | À trois                                         |
| --------------------------- | ----------------------------------- | ----------------------------------------------- |
| `jouer[t, d]`               | somme des `x` des paires de t       | somme des `x` des trios de t                    |
| capacité d'une date         | nombre de matchs                    | nombre de matchs                                |
| matchs par équipe           | `m`, plus le bonus                  | `m`, plus le bonus                              |
| un match au plus par groupe | `Σ_d x[p, d] ≤ 1` (paire)           | `Σ_d x[g, d] ≤ 1` (trio) ; les paires sont libres |
| rencontre interdite (a, b)  | `meets(p) + kept ≤ 1`               | `Σ_d x[g, d] + kept ≤ 1` pour chaque trio `g` de la paire |
| rencontre imposée (a, b)    | `meets(p) − kept ≥ 0`               | idem                                            |
| match fixé                  | `x[p, d] − kept ≥ 0`                | `x[g, d] − kept ≥ 0`, avec le trio fixé         |
| équipe du lieu              | la paire contient une équipe du lieu | le trio contient une équipe du lieu            |

- Rencontre interdite, une ligne par groupe de la paire :
  `Σ_d x[g, d] + kept ≤ 1` pour chaque `g ∈ groups_of_pair[p]`. Elle est
  exacte puisque chaque groupe joue au plus une fois ; levée (`kept = 0`),
  elle laisse la paire vraiment libre, et le modèle relâché égale `without()`.
  À deux, `groups_of_pair[p] = [p]` : c'est la forme d'aujourd'hui, sans
  branche. Pas de grand M, et une relaxation linéaire plus serrée qu'avec
  `meets(p) + M·kept ≤ M`. La phrase « aucune big-M n'est nécessaire » de
  `formulation-milp.md` reste vraie.
- Plus aucun déballage `a, b = ….teams` : `modele._local`,
  `solveur.local_constraints`, `validateur` et `diagnostic` passent par la
  liste des équipes.
- `fixtures()` rend un `Fixture` par groupe joué.

### 4. Les objectifs

- **Nouveau : `varier_adversaires`**, « Rencontres répétées d'une même
  paire ». Pour chaque paire, `r_p ≥ meets(p) − 1`, avec
  `r_p ∈ [0, m]` **continue** (la minimisation la rend entière ; une variable
  créée par `new_var()` sans bornes serait binaire et interdirait en cachette
  trois rencontres d'une paire). On minimise `Σ r_p`.
- **Données** : `has_data` vaut `q == 3 and (m ≥ 2 or B ≥ 2)`. À deux, une paire
  joue au plus une fois ; avec un seul match par équipe, seules deux équipes
  bonus peuvent se retrouver. Même règle dans la page, raison grisée « les
  matchs se jouent à deux, une paire ne se retrouve qu'une fois » ou « un seul
  match par équipe, aucune paire ne peut se retrouver ».
- **Ordre par défaut** : juste après `ecart_matchs_equipes`, dans
  `DEFAULT_OBJECTIVES` (Python) comme dans `OBJECTIFS` (page). L'objectif est
  toujours présent dans la liste de la page ; à deux, il est grisé comme un
  objectif sans données, avec la raison ci-dessus. Passer de deux à trois ne
  déplace donc rien. Libellé « Varier les adversaires », explication « Le moins
  possible de paires qui se retrouvent dans plusieurs matchs. »
- **Liste `objectifs` donnée dans un YAML** : elle fait foi, comme pour tout
  objectif ; omettre `varier_adversaires` le désactive. À trois, son absence
  donne un avertissement en ligne de commande (« varier_adversaires n'est pas
  dans « objectifs » : des paires peuvent se retrouver sans frein »). Le même
  trio reste interdit en dur.
- **Liste de la page** : `normaliserSaison` insère tout objectif connu absent
  à sa place par défaut et retire les noms inconnus. Un ancien lien a donc
  `varier_adversaires`, visible dans l'onglet Objectifs et dans les étapes du
  calcul.
- **`nouvelles_affiches`** compte les rencontres de paires déjà jouées la
  saison précédente : `Σ_{p ∈ précédentes} meets(p)`. Libellé : « Rencontres
  déjà jouées la saison précédente », à deux comme à trois, dans la page, le
  Markdown (`export.py`, ligne « Affiches déjà jouées ») et l'explication de
  l'onglet Objectifs (« Le moins possible de rencontres déjà jouées la saison
  précédente »). À deux, la valeur reste le nombre de matchs qui répètent une
  affiche.
- Les autres objectifs portent sur les équipes (`jouer[t, d]`) et ne changent
  pas : espacements, régularité, jours, déplacements, matchs bonus.
- `validateur.score` donne exactement les mêmes valeurs que le solveur
  (principe de l'ADR 001) :
  - `nouvelles_affiches = Σ_f |paires(f) ∩ précédentes|` ;
  - `varier_adversaires = Σ_p max(0, rencontres(p) − 1)`.
  Un test compare, à trois, la valeur du solveur et celle du validateur pour
  ces deux objectifs.

### 5. Le calendrier, le validateur et les vérifications rapides

- `Fixture` gagne `team3: str | None = None`, **keyword-only**, et une
  propriété `teams` : `(team1, team2)` ou `(team1, team2, team3)`, dans l'ordre
  des équipes de la saison. Tout code qui lisait `team1` et `team2` pour « les
  équipes du match » passe par `teams` : `bonus_matches`, la ligne Markdown du
  match bonus (« A – B – C »), `summarize`, `score`, `export`, `web._lines`, et `web._fixtures_from_lines`
  (vérification des corrections, ADR 004), avec un test de `check_schedule` à
  trois.
- `validateur.violations` :
  - un match a exactement `q` équipes, toutes différentes ;
  - à deux, une paire au plus une fois ; à trois, un trio au plus une fois
    (« A, B et C jouent ensemble 2 fois ») ;
  - rencontres interdites et imposées par paire, sur `teams` ;
  - match fixé : le trio exact joue la date fixée.
- Le golden test du validateur (`tests/golden/check.json`) gagne des cas à
  trois.
- `diagnostic.quick_checks`, chaque vérification avec sa forme à `q` :
  - équipes nécessaires par date : `q × capacité` ;
  - présences imposées sur une date : au plus `q × capacité` ;
  - rencontres imposées d'une équipe : au plus `(q − 1) × (m + bonus)`,
    puisqu'un match couvre `q − 1` paires de l'équipe ;
  - match fixé contre rencontre interdite : les `q(q−1)/2` paires du match ;
  - fenêtres de charge : `q × matchs minimum` ;
  - textes : « q équipes par match ».
  Un test par vérification à trois, dont la saison faisable « 4 rencontres
  imposées avec m = 3 », que la borne d'aujourd'hui déclarerait impossible.

### 6. Les matchs fixés

- Exactement `q` équipes, toutes différentes. Une fonction distincte de
  `_parse_teams_pair` les lit (celle-ci reste pour les rencontres, qui
  restent des paires). La YAML garde la forme d'aujourd'hui, avec une
  troisième équipe dans la liste.
- Ordre canonique : l'ordre des équipes de la saison (`_with_pairs` cesse
  d'appeler `season.pair(*m.teams)`).
- Le même trio fixé à deux dates : erreur, comme à deux (le même trio ne joue
  jamais deux fois).
- Deux trios fixés qui partagent une paire : permis (les paires peuvent
  revenir).
- L'aide d'un match fixé : à trois, `web.py` ne l'envoie jamais, et l'onglet
  Contraintes la masque (liste et formulaire) ; elle revient au retour à deux.
  À deux, `valider` refuse une aide égale à une équipe du match.
- Une rencontre interdite à l'intérieur d'un match fixé : comme aujourd'hui,
  le diagnostic le signale (vérification rapide) ; ce n'est pas une erreur de
  configuration.

### 7. Les exports et la saison précédente

- CSV et Markdown, seulement à trois : une colonne « Équipe 3 » entre
  « Équipe 2 » et « Équipe aide ». À deux, rien ne change, octet pour octet.
  La colonne « Équipe aide » reste, vide.
- Fichier reconnu comme celui de l'outil : l'en-tête
  `Date;Lieu;Équipe 1;Équipe 2;Équipe 3;Équipe aide` rejoint
  `_OWN_CSV_HEADERS`. Un test écrit deux fois de suite en ligne de commande.
- Saison précédente, lue à deux endroits qui changent tous les deux :
  `config.read_previous_csv` et `previous_pairs` (Python, ligne de commande et
  `web.previous_pairs`), et `lireAffiches` (page, onglet Saison). Une ligne
  dont la colonne « Équipe 3 » est remplie donne ses trois paires ; sinon une
  paire. Le format gardé dans la page (`paires`) ne change pas. Le texte « N
  affiches gardées » devient « N rencontres gardées ».
- Une seule règle dans les deux lecteurs : découper chaque ligne en paires
  d'abord, garder les paires dont les deux équipes sont connues, avertir une
  fois par équipe inconnue (« ses rencontres sont ignorées »), dédoublonner.
  `lireAffiches` dédoublonne donc aussi, et compte des paires distinctes. Un
  même CSV de test donne les mêmes paires en Python et dans la page.
- Un CSV à trois relu dans une saison à deux, et l'inverse, marchent : seules
  les paires comptent.

### 8. La page web

- `Saison.equipesParMatch: 2 | 3`. Choix dans l'onglet Saison, par deux
  boutons radio « Matchs à deux équipes » et « Matchs à trois équipes ».
- **Chargement** : une fonction `normaliserSaison` lit les anciens liens et le
  `localStorage` : objectifs complétés (§4), `equipe3` vide ou absent traité
  comme absent. Côté Python, `page.get("equipesParMatch", 2)` et
  `f.get("equipe3")`. Tests avec une ancienne page JSON et un ancien lien.
- **Sérialisation, pour ne rien changer aux saisons à deux** : à deux, la page
  n'écrit ni `equipesParMatch` ni `equipe3` (absent vaut 2 et vide), et
  `lignesDe` n'écrit `equipe3` que pour un match à trois. Les comparaisons de
  chaînes JSON de l'ADR 004 (`saisonChangee`, la saison gardée, l'empreinte
  d'un téléchargement) restent donc vraies pour tout calendrier gardé avant la
  mise à jour. Test : une entrée `planificateur-championnat:<nom>` écrite par
  la version actuelle, corrigée et téléchargée, relue après la mise à jour
  sans « saison changée » ni perte de la marque « téléchargé ».
- **L'aide effective** : une seule fonction
  `aideEffective(s) = s.avecAide && s.equipesParMatch !== 3`, utilisée partout
  où la page lit `avecAide`, sauf l'interrupteur lui-même : `saison.ts`
  (`sansDonnees` des écarts d'engagements, places par date, contrôle des
  aides), `contraintes.tsx` (aide d'un match fixé), `tableaux.tsx` (colonnes
  « Équipe aide » et « Aides »), `grille.ts`, `correction.ts`,
  `resultat.tsx`, `grille-calendrier.tsx` (légende et mode d'emploi), et
  `web.py` côté moteur. Un test de bascule 2 → 3 → 2 sur `valider`,
  `sansDonnees`, `Calendrier` et `casesCalendrier`.
- **Bascule, rien n'est perdu** :
  - `avecAide` garde sa valeur ; à trois, le réglage est masqué ; au retour à
    deux, il revient ;
  - à trois, un match fixé à deux équipes bloque le calcul : « Match fixé du
    JJ/MM/AAAA : choisissez la troisième équipe. », avec « Corriger » qui
    mène au formulaire ;
  - à deux, un match fixé qui a une troisième équipe bloque aussi : « Match
    fixé du JJ/MM/AAAA : retirez la troisième équipe (matchs à deux
    équipes). », avec un bouton « Retirer la troisième équipe » sur la ligne ;
    `web.py` n'envoie que deux équipes à deux ;
  - `chargeEngagements` est masqué à trois, gardé ;
  - une ligne sous les boutons radio dit ce qui change (« pas d'équipe aide,
    matchs fixés à trois équipes »).
- `LigneCalendrier.equipe3?: string`, absent à deux ; `equipesDe` rend les
  équipes non vides. `lignesDe` remplit la troisième pour un match à trois.
- `MatchFixe.equipe3?: string`. L'onglet Contraintes propose un troisième
  choix à trois ; la liste affiche « A – B – C ».
- Endroits qui supposent deux équipes et qui changent :
  - `grille.ts`, `casesCalendrier` : la marque « fixé » compare toutes les
    équipes du match fixé, sans `length === 2` ;
  - `correction.ts` : l'avertissement « ce match est fixé » compare les
    équipes du match fixé ;
  - `retirerEquipe` filtre aussi `equipe3` ;
  - la condition `disabled` du formulaire de match fixé ;
  - `saisonDeReference` rend « calcul » quand `equipesParMatch` diffère ;
  - `Calendrier` : colonne « Équipe 3 » à trois, clé de ligne faite de toutes
    les équipes, badge « match bonus » après la dernière équipe ;
  - `ParEquipe` : rien (il n'a pas de colonnes d'équipes).
- Textes qui changent à trois : rencontres imposées (« Ces deux équipes jouent
  au moins une fois dans un même match. »), rencontres interdites (« Ces deux
  équipes ne sont jamais dans un même match. »), équipes bonus (« un match de
  plus ; à trois, il faut parfois plusieurs équipes bonus »).
- `valider` : `q × capacité` places, multiple de `q`, `equipesParMatch` ∈
  {2, 3}, matchs fixés au bon nombre d'équipes, aide différente des équipes
  du match.
- Les corrections de l'ADR 004 marchent telles quelles : le match entier se
  déplace ou s'échange. Le geste « échanger deux équipes entre deux matchs »,
  qui seul répare une paire répétée, est hors de ce cycle (voir plus bas).

## Conséquences

- La variable de décision porte sur un groupe au lieu d'une paire :
  `formulation-milp.md` et le diagramme de classes v2 suivent.
- Le chemin à deux reste celui d'aujourd'hui ; la comparaison de taille du
  modèle à deux, avant et après, protège les performances mesurées pour la
  Ligue A (ADR 001 et 002).
- Les liens de saison déjà partagés restent valables, comme les CSV et YAML
  existants.
- Le même trio interdit en dur coupe des calendriers absurdes (un trio rejoué
  trois fois) ; il ne réduit pas de symétrie, les groupes non ordonnés n'en
  ajoutent aucune.

## Ordre d'implémentation

Chaque étape commence par ses tests.

1. Config : `equipes_par_match`, aide à 0 avant `has_helpers`, comptes de
   places à `q` (tableau du §2) ; tests r = 0, 1, 2 et YAML à trois sans
   `aides_par_equipe` ni `charge_engagements`.
2. `Fixture.team3` et `teams` ; validateur (q équipes, trio unique, paires) ;
   `summarize`, `score`, `bonus_matches` ; golden test à trois.
3. Matchs fixés à trois (§6) ; diagnostic (§5) avec un test par vérification.
4. Modèle : groupes, `meets(p)`, tableau du §3, rencontre interdite en `M` ;
   test de taille à deux ; résolution d'une petite saison à trois (HiGHS et
   CP-SAT) ; calendrier Poussins 2025-2026 (anonymisé, 9 trios tous
   différents, vérifié dans le planning) entièrement fixé : faisable, valeur
   du solveur égale au score ; test synthétique sur les deux solveurs, 5
   équipes, `m = 3`, matchs fixés ABC, ABD, ABE : faisable, et
   `varier_adversaires` vaut 2 pour le solveur comme pour le validateur ;
   relaxation d'une rencontre interdite à trois.
5. Objectifs : `varier_adversaires`, `nouvelles_affiches` par paire, ajout
   avec avertissement dans une liste YAML.
6. Exports et saison précédente (§7), en Python.
7. `web.py` : pages et lignes à trois, champs absents.
8. Page web (§8), avec `normaliserSaison`, `aideEffective`, la sérialisation à
   deux inchangée, `lireAffiches` et `saisonDeReference`.
9. Essai dans Chrome sur une saison de 9 équipes, 3 matchs, 7 dates ; revues
   de code A puis B.

## Ce qui n'est pas décidé ici

- Des saisons qui mêlent matchs à deux et à trois (exclu par Vincent le
  20 décembre 2026).
- Plus de trois équipes par match.
- Le geste « échanger deux équipes entre deux matchs » dans les corrections :
  à proposer après l'essai sur une vraie saison des Poussins.
- Montrer les paires répétées dans le tableau « Par équipe ».

## Écarts à l'implémentation

- `normaliserSaison` n'ajoute `varier_adversaires` qu'aux saisons à trois, et
  seulement cet objectif. L'ajouter aussi à deux aurait changé le JSON de tout
  ancien lien, donc fait dire « la saison a changé » à chaque calendrier gardé
  dans le navigateur. À deux, il n'a de toute façon pas de données ; le passage
  à trois l'insère à sa place par défaut. Les objectifs qu'une personne a
  retirés exprès ne reviennent pas.
- La correction d'un match fixé après une bascule se fait sur la ligne du
  match, dans l'onglet Contraintes : un choix « Troisième équipe » à trois, un
  bouton « Retirer la troisième équipe » à deux. Pas de lien « Corriger ».
- `Saison.equipesParMatch` vaut `3` ou est absent (jamais `2`), pour que les
  saisons à deux restent identiques octet pour octet.
- Le message du validateur sur une équipe aide dans une saison sans aide ne
  cite plus `aides_par_equipe: 0` à trois.
- Le passage de deux à trois ajoute `varier_adversaires` s'il manque ; le retour
  à deux le laisse (sans données à deux, il ne change rien au calcul). Un ancien
  calendrier gardé dira donc « la saison a changé » après un aller-retour, ce
  qui est exact : la liste des objectifs a changé.
- Retirer une équipe qui n'est que l'aide d'un match fixé garde le match et vide
  son aide : à trois, cette aide est cachée, et le match ne doit pas disparaître
  pour un champ invisible.
  De même, à deux, retirer l'équipe restée en troisième d'un match fixé garde
  le match et retire seulement cette troisième équipe.
