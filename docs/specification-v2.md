# Spécification v2 : les issues #1 à #5

Issues ouvertes par Benoît le 20 novembre 2026 sur
`avli-tools/planificateur-championnat`. Décisions de Vincent du 14 décembre
2026 notées « décidé ». Ce qui reste un choix par défaut à faire valider par
Benoît est noté « par défaut ».

## Ordre des objectifs réglable (#1, #2, décidé)

Les objectifs restent optimisés l'un après l'autre (ordre lexicographique),
mais l'ordre se règle dans le YAML. Un objectif absent de la liste n'est pas
optimisé.

```yaml
objectifs:            # facultatif ; ordre par défaut ci-dessous
  - matchs_bonus
  - ecart_matchs
  - ecart_matchs_equipes
  - deplacements
  - jours
  - nouvelles_affiches
  - regularite
  - ecart_engagements
  - ecart_engagements_equipes
```

| Nom                         | Sens     | Valeur                                                       |
| --------------------------- | -------- | ------------------------------------------------------------ |
| `matchs_bonus`              | maximum  | participations bonus dans les dates en trop                  |
| `ecart_matchs`              | maximum  | plus petit écart entre deux matchs d'une équipe, plafonné    |
| `ecart_matchs_equipes`      | maximum  | somme, par équipe, de son plus petit écart plafonné          |
| `deplacements`              | minimum  | engagements d'équipes dans un lieu qu'elles doivent éviter   |
| `jours`                     | minimum  | somme, par équipe, du nombre d'engagements sur son jour de semaine le plus fréquent |
| `nouvelles_affiches`        | minimum  | matchs déjà joués la saison précédente                       |
| `regularite`                | minimum  | écart total à la répartition idéale (inchangé)               |
| `ecart_engagements`         | maximum  | plus petit écart entre deux engagements, non plafonné        |
| `ecart_engagements_equipes` | maximum  | somme, par équipe, de ce plus petit écart                    |

- Nom inconnu ou en double : configuration invalide, avec suggestion du nom le
  plus proche.
- Un objectif sans données (pas de lieux à éviter, pas de saison précédente)
  vaut toujours 0 : il n'est ni résolu ni affiché.
- #1, décidé : les écarts entre engagements passent en dernière priorité, la
  contrainte de charge « au plus 3 engagements sur 7 jours » reste obligatoire.

## Plafond de l'écart entre matchs (#2)

```yaml
parametres:
  plafond_ecart_matchs: 21   # jours, facultatif, 21 par défaut
```

- Un écart de `e` jours vaut `min(e, plafond)` pour `ecart_matchs` et
  `ecart_matchs_equipes`. Au-delà du plafond, écarter davantage ne rapporte
  rien, ce qui laisse de la latitude aux objectifs suivants.
- Entier strictement positif. Par défaut : 21, la valeur proposée par Benoît.

## Lieux (#3)

```yaml
lieux:                                   # facultatif
  par_defaut: Cazard                     # « Cazard » si absent (par défaut)
  dates:
    23/04/2027: Salle des Remparts
    24/04/2027: Salle des Remparts

deplacements_longs:                      # lieu → équipes à y éviter
  Salle des Remparts: [GIN, U'Nyon]

equipes_du_lieu:                         # lieu → au moins une par match
  Salle des Remparts: [Brunch à la ferme, Captain Neo]

matchs_dans_le_lieu:                     # lieu → chacune y joue au moins un
  Aula de l'Élysée: [Élysée]             # match (ADR 006)
```

- Chaque date a un lieu : celui de `lieux › dates`, sinon `par_defaut`.
- `deplacements_longs`, décidé : objectif `deplacements` à minimiser, jamais
  bloquant. Il compte les engagements (jouer **ou aider**, « y compris pour
  les équipes aides ») d'une équipe dans un lieu de sa liste.
- `equipes_du_lieu` : contrainte obligatoire. Chaque match joué dans ce lieu
  oppose au moins une équipe de la liste. Elle est **relâchable** : si la saison
  est impossible, le diagnostic peut proposer de l'ignorer pour une date
  donnée, comme une indisponibilité. Vérification rapide : toutes les équipes
  de la liste indisponibles à une date de ce lieu.
- `matchs_dans_le_lieu` (ADR 006, décidé le 21 décembre 2026) : contrainte
  obligatoire. Chaque équipe de la liste joue au moins un match à une date du
  lieu (aider ne compte pas). Relâchable par couple (équipe, lieu).
  Vérifications rapides : lieu sans date, équipe indisponible à toutes les
  dates du lieu, plus de lieux que de matchs pour une équipe, plus d'équipes
  que de places dans le lieu.
- Dans la page web (décidé le 21 décembre 2026), une case équipe × lieu passe
  par trois états : aucune indication, déplacement long, puis équipe du lieu.
  Une équipe n'est donc jamais à la fois équipe du lieu et en déplacement long
  pour le même lieu. Sous la grille, chaque lieu qui a une équipe du lieu
  choisit sa règle : « au moins un match » (`matchs_dans_le_lieu`, par défaut)
  ou « chaque match » (`equipes_du_lieu`).
- Une indication posée dans la page sur un lieu qui n'a plus aucune date (de
  réserve comprise) reste dans la saison, hors de la grille, et revient si une
  date y retourne. La page ne l'envoie pas au moteur : elle ne rend donc pas la
  configuration invalide, et l'objectif `deplacements` ne la compte pas.
- Lieu inconnu dans `deplacements_longs`, `equipes_du_lieu` ou
  `matchs_dans_le_lieu`, équipe inconnue, date hors saison : configuration
  invalide, avec suggestion.
- Exports Markdown et CSV : colonne `Lieu` après la date. Les fichiers générés
  par la version précédente (sans colonne `Lieu`) restent reconnus comme
  générés par l'outil, donc peuvent être remplacés.

## Diversité des jours (#4, décidé : matchs et aides)

- Pour chaque équipe, on compte ses engagements (matchs et aides) par
  jour de semaine, et on retient le jour le plus fréquent.
- L'objectif `jours` minimise la somme de ces maximums sur toutes les équipes.
- Exemple : une équipe avec 6 engagements, 4 le jeudi et 2 le samedi, compte 4.

## Saison précédente (#5)

```yaml
saison_precedente: 2025-2026-calendrier.csv   # chemin relatif au YAML
```

- Le fichier est un CSV exporté par l'outil (avec ou sans colonne `Lieu`,
  séparateur `;`, BOM UTF-8 accepté).
- Une paire d'équipes qui s'est rencontrée dans ce fichier est une « affiche
  déjà jouée ». L'objectif `nouvelles_affiches` minimise le nombre de matchs de
  la nouvelle saison qui répètent une affiche déjà jouée.
- Les équipes absentes de la saison courante sont ignorées : les équipes
  changent d'une saison à l'autre. L'outil les signale dans un avertissement.
- Fichier introuvable ou illisible : configuration invalide.

## Autres ligues (décidé le 14 décembre 2026)

L'outil doit servir aux trois ligues : la ligue écolière (LIEV, avec les
Poussins), la ligue junior (LIJU) et la ligue amateur (LIAV, la Ligue A). Le
choix de la ligue qui joue dans chaque créneau est fait avant l'outil : chaque
ligue arrive avec ses propres dates. Ce cycle prend en charge trois différences
relevées dans les plannings staff 2023 à 2027. Les matchs à trois équipes des
Poussins sont reportés au cycle suivant.

### Vocabulaire : équipe aide (décidé)

L'équipe qui organise la soirée s'appelle désormais l'**équipe aide**, dans
le YAML, les messages et les exports.

| Version 1                          | Version 2                    |
| ---------------------------------- | ---------------------------- |
| `parametres › organisations_par_equipe` | `parametres › aides_par_equipe` |
| `matchs_fixes › organisatrice`     | `matchs_fixes › aide`        |
| colonne `Équipe organisatrice`     | colonne `Équipe aide`        |

- Les anciens noms restent acceptés, avec un avertissement qui donne le
  nouveau nom. Utiliser l'ancien et le nouveau ensemble est une erreur.
- Les fichiers exportés par la version 1 (en-tête `Équipe organisatrice`)
  restent reconnus : écrasables, et lisibles comme saison précédente.
- Un **engagement** reste « jouer ou aider ».

### Aide désactivable

```yaml
parametres:
  aides_par_equipe: 0   # aucune équipe aide (LIEV, LIJU)
```

- Avec 0, aucune date n'a d'équipe aide. Les engagements se réduisent aux
  matchs : `ecart_engagements` et `ecart_engagements_equipes` n'ont pas de
  données propres et sont sautés, comme un objectif sans données.
- `charge_engagements` devient facultatif. S'il est donné, il s'applique aux
  matchs.
- Il suffit de `2 × matchs` équipes par date, au lieu de `2 × matchs + 1`.
- Un match fixé avec une `aide` est alors une erreur de configuration.
- Exports : la colonne `Équipe aide` reste, vide ; le résumé Markdown ne parle
  pas d'aide.
- Sans la clé, le comportement ne change pas (nombre déduit des dates).

### Nombre de matchs variable selon la date

```yaml
parametres:
  matchs_par_date: 1        # valeur par défaut des dates
dates:
  - 15/12/2026              # 1 match
  - 16/12/2026: 2           # 2 matchs ce jour-là (15h et 18h)
```

- Une date s'écrit seule (elle prend `matchs_par_date`) ou avec son propre
  nombre de matchs, entier strictement positif. Ce nombre est la **capacité**
  de la date.
- Une équipe joue au plus un match par date, et l'équipe aide ne joue pas ce
  jour-là. Il faut donc `2 × matchs + 1` équipes disponibles (ou `2 × matchs`
  sans aide).
- Les heures ne sont pas gérées (décidé le 15 décembre 2026, pour la première
  version) : l'export liste les matchs d'une même date dans l'ordre, et la
  personne responsable attribue les heures.

### Dates en trop et matchs bonus (décidé)

Une ligue réserve parfois plus de dates qu'il n'en faut. Les créneaux en trop
peuvent rester vides, ou être remplis par des **matchs bonus** : une équipe qui
« peut avoir une date bonus » joue un match de plus que les autres (le
« [BONUS] » des plannings Poussins).

```yaml
dates:              # obligatoires : toutes jouées, à pleine capacité
  - 13/01/2027
  - 16/01/2027: 2
dates_de_reserve:   # peuvent rester vides (décidé le 14 décembre 2026)
  - 30/01/2027
bonus: [Béthusy, Préverenges]   # facultatif : au plus un match de plus chacune
```

- **Dates de réserve (décidé).** Seules les dates de `dates_de_reserve` peuvent
  rester vides ou partiellement remplies. La personne responsable les marque
  elle-même, comme les « dates en plus » du calendrier général ; l'outil ne
  choisit jamais seul quelle salle réservée laisser vide. Les dates de `dates`
  sont toutes jouées, à pleine capacité.
- Une date de réserve s'écrit comme une date ordinaire (capacité comprise).
  Une même date dans les deux listes est une erreur.
- Des dates en trop sans `dates_de_reserve` sont une erreur qui demande de
  déclarer les dates de réserve.

- Chaque équipe joue `matchs_par_equipe` matchs, ou un de plus si elle est
  dans `bonus`. Un match bonus peut opposer une équipe bonus à une équipe qui
  joue un match ordinaire.
- Une date de réserve est remplie jusqu'à sa capacité, ou partiellement, ou
  pas du tout. Une date sans match n'a pas d'équipe aide et n'est pas exportée.
- Cohérence : `2 × capacité des dates obligatoires ≤ équipes ×
  matchs_par_equipe + |bonus|` et `équipes × matchs_par_equipe ≤ 2 × somme
  de toutes les capacités`, sinon configuration invalide. Le total des participations
  (`équipes × matchs_par_equipe + participations bonus`) doit être pair : si
  c'est impossible (total de base impair et aucune équipe bonus), configuration
  invalide avec ce message.
- Sans dates en trop ni équipe bonus, tout fonctionne comme avant : toutes les
  dates sont pleines.
- Nouvel objectif `matchs_bonus` (maximum) : nombre de participations bonus.
  Il passe **en premier** dans l'ordre par défaut (décidé le 15 décembre
  2026) : une salle réservée pour rien coûte, et les contraintes obligatoires
  restent respectées. Une date de réserve n'est donc pas une date à éviter :
  elle a le droit de rester vide, et l'outil la remplit autant que les matchs
  bonus le permettent, avant tout gain d'espacement. Sans équipe
  bonus ou sans dates en trop, il n'a pas de données et il est sauté.
- Avec des dates en trop, `aides_par_equipe` donné : le nombre de dates jouées
  vaut exactement `équipes × aides_par_equipe`. Omis : chaque équipe aide
  `⌊U / équipes⌋` ou `⌈U / équipes⌉` fois, `U` étant le nombre de dates jouées.
- Une équipe bonus apparaît dans le résumé avec son match bonus signalé.
- `matchs_bonus` n'a de données que si une participation bonus est possible :
  des dates en trop, et au moins deux équipes bonus ou un total de base
  impair.
- Régularité (décidé le 15 décembre 2026) : les positions idéales restent
  celles de `matchs_par_equipe` ; le match bonus a pour position idéale la fin
  de la saison. La durée de la saison inclut les dates en trop, même vides.
- `aides_par_equipe` omis, sans dates en trop : déduit comme avant (dates /
  équipes). Avec des dates en trop : ⌊U/n⌋ ou ⌈U/n⌉.
- Vérifications rapides du diagnostic : une date en trop peut rester vide.
  Chaque date doit seulement accueillir
  `max(0, matchs totaux − capacité des autres dates)` matchs.

## Précisions issues de la revue des tests

- « Équipes aides » (#3) désigne l'équipe aide de la date.
- Une équipe du lieu doit **jouer** le match : aider ne suffit pas.
- `deplacements_longs` peut viser le lieu par défaut sans section `lieux`
  (Cazard, loin pour une équipe d'Yverdon).
- L'objectif `deplacements` a des données dès que `deplacements_longs` n'est pas
  vide, même si aucune date n'a lieu dans un lieu listé (il vaut alors 0).
- Une équipe avec moins de deux matchs ne contraint pas l'écart : elle compte
  pour le plafond dans `ecart_matchs_equipes`.
- Le résumé Markdown affiche l'écart brut, non plafonné, par équipe.
- Saison précédente : un avertissement par équipe inconnue ; un CSV séparé par
  des virgules est refusé avec un message qui nomme le séparateur attendu.
- Équipe d'une liste de `equipes_du_lieu` : les équipes du message d'erreur
  sont triées et séparées par des virgules.
- Les valeurs des étapes restent mesurées sur le calendrier par le validateur
  (décision de la conception v1, voir l'ADR 001). Chaque étape expose aussi
  sa **valeur du solveur** (`Stage.solver_value`), l'objectif du modèle dans
  la même unité. Quand l'étape est prouvée, les deux doivent être égales : sinon
  le modèle est faux, même si le calendrier est bon. Des cas aux valeurs
  prouvées par énumération vérifient en plus l'ordre, le plafond et `jours`.
- Implémentation : `Season` reste hachable (cache de la recherche
  exhaustive) ; les tables lieu → équipes sont stockées en tuples triés et
  exposées en lecture comme des dictionnaires.
- `Season.matches_per_date` disparaît : tout le code demande
  `matches_on(date)`, ce qui évite d'oublier la capacité d'une date.
- Équipe aide et plusieurs matchs à la même date : l'aide est la même pour
  toute la date. Elle est répétée sur chaque ligne des exports, mais comptée une
  seule fois par date dans `deplacements` et `jours`.
- `equipes_du_lieu` et plusieurs matchs à la même date : **chaque** match du
  lieu doit opposer une équipe de la liste. Vérification rapide : moins
  d'équipes de la liste disponibles que de matchs à cette date. Le diagnostic
  propose de relâcher la règle pour la date entière.
- `charge_engagements` reste obligatoire avec des équipes aides.
- Avec un seul match par équipe, `ecart_matchs` et `ecart_matchs_equipes`
  n'ont pas de données et sont sautés.
- Le lieu par défaut reste « Cazard » pour toutes les ligues (décidé par
  Vincent) ; chaque ligue peut le changer avec `lieux › par_defaut`.
- Saison précédente : l'avertissement pour une équipe inconnue propose le nom
  le plus proche de la saison courante, s'il y en a un ; une équipe aide
  inconnue est ignorée sans avertissement ; le chemin est relatif au YAML, ou
  au dossier courant si la saison ne vient pas d'un fichier.

## Précisions issues de la revue de conception

- **Aides et dates en trop.** Avec `aides_par_equipe: k` et une capacité de 1
  par date, `équipes × k` fixe le nombre de matchs, donc les participations
  bonus. La configuration exige `équipes × k ≤ nombre de dates` et, avec une
  capacité de 1, `⌈n·m/2⌉ ≤ n·k ≤ ⌊(n·m + |bonus|)/2⌋`, sinon erreur. Si
  `n·k` fige le nombre de participations bonus, un avertissement le dit.
- **`aides_par_equipe` omis** veut dire « réparti au plus juste » : chaque
  équipe aide ⌊U/n⌋ ou ⌈U/n⌉ fois, avec ou sans dates en trop. Un nombre de
  dates non divisible par le nombre d'équipes n'est une erreur que si `k` est
  donné.
- **Dates de réserve** : le validateur exige exactement `C_d` matchs sur une
  date obligatoire, au plus `C_d` sur une date de réserve.
- **Le match bonus** d'une équipe est son dernier match dans l'ordre
  chronologique, dans le modèle, le validateur et le résumé.
- **Écarts** : sautés dès que `m = 1`, avec ou sans bonus.
- `validateur.check` tient compte de `home_exempt` : une date relâchée par le
  diagnostic n'est pas signalée.
- `validateur.score` calcule la valeur de tous les objectifs, même sans données
  (sans aide, `ecart_engagements` vaut l'écart des matchs) ; c'est `active`
  qui les saute.
- Diagnostic : quand le problème vient de la capacité, le message donne le
  nombre de matchs à placer et le nombre de places. Le rapport sur les équipes
  du lieu cite les équipes de la liste.
- **Temps de calcul** : réglable par étape, mais une étape prouvée tôt cède son
  temps aux suivantes. Dans la page web, le calcul tourne dans un Web Worker
  et dure le temps qu'il faut, jusqu'à 12 heures (décidé le 14 décembre
  2026) ; la barre affiche le temps restant.
- **Quelles dates restent vides (décidé).** Seules les dates de réserve
  marquées à la main. Sans cela, les objectifs secondaires choisiraient :
  `deplacements` viderait une salle réservée hors Cazard, `jours` les dates du
  jour de semaine le plus fréquent.

## Précisions issues de la revue du code

- Une section obligatoire vide (`parametres:`, `dates: []`, `equipes: []`) est
  une erreur de configuration, comme une section absente. Il faut au moins deux
  équipes et `matchs_par_equipe ≥ 1`.
- Avec `aides_par_equipe` et des dates de réserve, le nombre de dates jouées
  est fixé à `n × k` ; la configuration vérifie que ces dates peuvent porter le
  nombre de matchs à placer, capacités comprises.
- Un fichier qui n'est pas en UTF-8 (YAML, saison précédente) donne une erreur
  de configuration qui le dit. Une première ligne `sep=;` et des colonnes en
  trop dans le CSV de la saison précédente sont acceptées.
- Le CSV d'un calendrier provisoire commence par la ligne « CALENDRIER
  PROVISOIRE ». Après un succès, le calendrier provisoire laissé par l'outil
  est supprimé ; après un échec, le CLI signale un calendrier précédent resté en
  place.
- Codes de sortie : 1 veut toujours dire « impossible ». Une erreur
  d'écriture donne 5, une erreur inattendue 3.
- Le CLI affiche chaque étape et le temps restant au plus.
- Le diagnostic dit « au plus N contraintes » quand le minimum n'est pas
  prouvé dans le temps imparti.

## Ce qui ne change pas

- Toutes les contraintes obligatoires existantes, le diagnostic, la
  vérification indépendante, l'option `--solveur`.
- Les deux solveurs donnent les mêmes valeurs sur les petits cas prouvés.

## Matchs à trois équipes (ADR 005)

`parametres › equipes_par_match: 3` fait jouer toute la saison à trois équipes
par match (2 par défaut). Ce qui change, détaillé dans
`docs/conception/adr-005-matchs-a-trois.md` :

- jamais d'équipe aide ; `aides_par_equipe` absent vaut 0, toute autre valeur
  est une erreur, et `charge_engagements` n'est pas demandé ;
- les places se comptent par trois : il faut `3 × matchs` équipes par date, et
  `équipes × matchs_par_equipe + participations bonus` doit être un multiple de
  3 (au lieu de pair) ;
- un même trio ne joue jamais deux fois ; une paire peut se retrouver, ce que
  l'objectif `varier_adversaires` limite ;
- rencontres interdites et imposées restent des paires : jamais dans un même
  match, ou au moins une fois dans un même match ;
- un match fixé porte sur trois équipes ;
- les exports gagnent une colonne « Équipe 3 ».
