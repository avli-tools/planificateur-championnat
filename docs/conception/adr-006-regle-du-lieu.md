# ADR 006 : deux règles pour les équipes du lieu

Date : 21 décembre 2026. Statut : accepté par Vincent (deux règles, J
gardés), implémenté.

## Contexte

L'issue #3 de Benoît a introduit les équipes du lieu pour la Ligue A : « au
moins Brunch ou Captain Neo dans chaque match aux Remparts ». La spécification
v2 en a fait la clé `equipes_du_lieu` : chaque match joué dans le lieu oppose
au moins une équipe de la liste.

La simulation de la saison LIEV 2026-2027 a montré un second besoin, différent.
Pendant les semaines IDDTC, les matchs se jouent dans l'aula d'un collège
(Béthusy, Élysée, Belvédère) ou à la salle des Remparts (Tour-de-Peilz), mais
l'école qui accueille ne joue pas tous les matchs de la semaine. Le calendrier
fait à la main la fait jouer une fois chez elle : Béthusy le 17/12 au Collège
de Béthusy, Élysée le 23/02 à l'Aula de l'Élysée, Belvédère le 13/04 à l'Aula
du Belvédère, Tour-de-Peilz le 21/04 aux Remparts.

Avec la règle actuelle, ces maisons rendent la saison impossible : le Collège
de Béthusy accueille 5 matchs, Béthusy n'en joue que 3.

Le 21 décembre 2026, Vincent a décidé :

- de garder les deux règles, choisies lieu par lieu ;
- de garder les présences imposées (« J ») telles quelles : elles fixent une
  date, la nouvelle règle fixe un lieu et laisse l'outil choisir la date.

## Décision

### 1. Deux clés YAML

```yaml
# Chaque match joué dans ce lieu oppose au moins une équipe de la liste.
equipes_du_lieu:
  Salle des Remparts: [Brunch à la ferme, Captain Neo]

# Chaque équipe de la liste joue au moins un match dans ce lieu.
matchs_dans_le_lieu:
  Aula de l'Élysée: [Élysée]
  Collège de Béthusy: [Béthusy]
```

- `equipes_du_lieu` ne change pas de sens.
- `matchs_dans_le_lieu` est nouvelle, lue comme `equipes_du_lieu` (lieu connu,
  équipes connues, suggestion sinon). Les erreurs de lecture renvoient à
  l'onglet « Dates et lieux ».
- Une même équipe peut figurer dans les deux clés pour un même lieu : ce n'est
  pas contradictoire. La page ne le produit jamais (section 7).
- Jouer veut dire jouer le match : aider ne compte pas, comme pour
  `equipes_du_lieu`. À trois équipes par match, être l'une des trois suffit.
- Les dates de réserve du lieu comptent : un match bonus joué dans le lieu
  satisfait la règle.

### 2. `Season`

- `home_once_table: tuple[tuple[str, frozenset[str]], ...]`, trié, exposé en
  lecture par `home_once` (lieu → équipes), comme `home_team_table`.
- `home_once_exempt: frozenset[tuple[str, str]]` : les couples (équipe, lieu)
  que le diagnostic a relâchés. Interne, jamais lu dans le YAML.
- `venue_dates_of(venue)` : les dates du lieu, dans l'ordre de la saison.

### 3. Le modèle (ADR 002)

Contrainte locale `match_dans_le_lieu`, élément `(équipe, lieu)` :

```
Σ_{d : lieu(d) = L} jouer[t, d] ≥ k[t, L]
```

où `k` vaut 1 (règle gardée) ou est la variable relâchable du diagnostic.
Elle s'ajoute dans `local_constraints` après les règles `equipe_du_lieu`, une
par couple, dans l'ordre (lieu, ordre des équipes). Description : « Élysée
joue au moins un match à Aula de l'Élysée ».

### 4. Le validateur

Une violation par couple non satisfait : « Élysée ne joue aucun match à Aula
de l'Élysée. » Équipes : l'équipe ; dates : celles du lieu. Les violations
viennent après celles de `equipes_du_lieu`. Les messages existants et leur
ordre ne changent pas (`tests/golden/check.json`) ; un cas golden est ajouté.

### 5. Vérifications rapides

Pour chaque couple (équipe, lieu) de `matchs_dans_le_lieu`, non relâché :

- aucune date dans le lieu : « Élysée doit jouer au moins un match à Aula de
  l'Élysée, mais aucune date n'y a lieu. » ;
- l'équipe est indisponible à toutes les dates du lieu : « Élysée doit jouer
  au moins un match à Aula de l'Élysée, mais y est indisponible à toutes les
  dates (22/02/2027, 23/02/2027). »

Par équipe : plus de lieux à visiter que de matchs possibles (`m`, plus un si
l'équipe est bonus) : « Élysée doit jouer dans 4 lieux, mais joue au plus 3
matchs. »

Par lieu : plus d'équipes à accueillir que de places (`q` × somme des
capacités des dates du lieu) : « Aula de l'Élysée n'a que 2 places, mais 3
équipes doivent y jouer. »

Ces vérifications sont nécessaires, pas suffisantes : le solveur et le
diagnostic tranchent le reste.

### 6. Diagnostic

`without` ajoute les couples relâchés à `home_once_exempt`. Le modèle, le
validateur et les vérifications rapides ignorent ces couples. En ligne de
commande, le rapport se lit « Il suffit d'ignorer 1 contrainte. Une
possibilité : 1. Élysée joue au moins un match à Aula de l'Élysée ».

Dans la page, comme pour les autres règles, une vérification rapide qui
échoue arrête le calcul avant le diagnostic : la page affiche le message et ne
propose pas d'ignorer la règle. Il faut corriger la saison (une
disponibilité, une date dans le lieu, la règle du lieu).

### 7. La page

- Les données de la grille ne changent pas : `equipesDuLieu` (maisons) et
  `deplacementsLongs` (trains).
- Nouveau champ `regleDuLieu: Record<lieu, RegleLieu>`, avec
  `RegleLieu = "au_moins_un" | "chaque_match"`. Absent vaut `"au_moins_un"` :
  la règle la moins contraignante, et celle de la LIEV qui a motivé la grille.
- Sous la grille, pour chaque lieu utilisé qui a au moins une maison, un choix
  à deux options : « Chaque équipe du lieu y joue au moins un match » ou
  « Chaque match y oppose une équipe du lieu ». Lieu sans maison : pas de
  choix affiché, la valeur est gardée.
- Retirer un lieu retire aussi sa règle.
- L'aide de la section décrit la maison comme « équipe du lieu », et renvoie
  au choix de la règle sous la grille.

### 8. `web.season_from_page`

Pour chaque lieu utilisé par une date, les maisons vont dans
`equipes_du_lieu` si la règle est `"chaque_match"`, dans `matchs_dans_le_lieu`
sinon. Une règle inconnue est une `PageError`.

## Conséquences

- La Ligue A garde le besoin des Remparts ; la LIEV gagne le sien, sans
  contournement par des présences imposées.
- `formulation-milp.md` et la spécification v2 gagnent un paragraphe.
- Les états antérieurs sans `regleDuLieu` (liens, onglets ouverts,
  calendriers gardés dans le navigateur) passent leurs maisons à « au moins un
  match », y compris une maison posée pour le sens « chaque match ». C'est
  voulu : Vincent a décidé le 21 décembre 2026 de ne pas tenir compte des
  anciens liens, qu'il n'a partagés à personne. Pour retrouver l'ancien sens,
  choisir « chaque match » sous la grille.
- Un calendrier gardé avant ce changement est annoncé comme calculé pour une
  autre version de la saison, même sans modification : la saison de la page
  contient désormais `regleDuLieu`. Accepté pour la même raison.
- La ligne de commande lit la nouvelle clé sans autre changement.

## Ordre d'implémentation

1. Tests Python : configuration, modèle (CP-SAT et HiGHS), validateur et cas
   golden, vérifications rapides, diagnostic, `web.season_from_page`.
2. Tests de la page : modèle (`regleDuLieu`, retrait d'un lieu), écran (choix
   affiché pour les seuls lieux avec maison).
3. Implémentation, dans le même ordre.
4. Deux revues seniors indépendantes.

## Ce qui n'est pas décidé ici

- Un lieu servi seulement par des dates de réserve : la règle peut y tenir
  (une date de réserve est jouée quand les dates obligatoires ne suffisent
  pas) ou non. Pas de vérification rapide : le solveur et le diagnostic
  tranchent.
- Compter les places d'un lieu à partir des seules équipes disponibles, pour
  une vérification rapide plus fine.
- Un nombre minimal de matchs dans le lieu autre que 1.
- Une règle par équipe plutôt que par lieu (une maison « chaque match » et une
  autre « au moins un » dans le même lieu).
