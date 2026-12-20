# Matchs à trois équipes : besoins notés

Demande de Vincent du 20 décembre 2026. Les matchs à trois équipes des Poussins
avaient été reportés au cycle suivant le 14 décembre
(`docs/specification-v2.md`, « Autres ligues »). Ils auront leur propre cycle :
besoins, ADR 005, deux revues, tests, développement.

## Décidé le 20 décembre 2026

- **Par saison** : toute la saison joue à trois, réglé une fois dans l'onglet
  Saison (par exemple les Poussins, saisis à part). Pas de mélange de matchs à
  deux et à trois dans une même saison.
- **Comptage** : un match à trois compte pour un dans les « matchs par équipe »
  de chacune des trois équipes. Les trois paires se sont rencontrées : elles
  comptent pour les rencontres interdites et imposées, et pour les affiches de
  la saison précédente.
- **Ordre** : après la grille du calendrier (ADR 004). La grille est préparée
  pour trois équipes par match.

## Ce que montre le planning staff 2025-2026

Relevé sans noms (le planning contient des contacts) :

- les Poussins jouent le samedi à 10 h, parfois aussi à 14 h : 9 équipes,
  3 matchs à trois chacune, soit 9 matchs sur 7 dates, dont 2 dates à deux
  matchs ;
- aucune équipe aide ;
- des paires se retrouvent : une paire a joué ensemble 3 fois, une autre
  2 fois ;
- taille du modèle : 84 trios × 7 dates, environ 600 variables de décision ;
  la crainte sur la taille tombe.

## Décidé le 20 décembre 2026, deuxième série

- **Paires répétées** : permises, mais à éviter. Une même paire peut se
  retrouver dans plusieurs matchs ; un objectif réduit les répétitions au
  minimum.
- **Rencontres imposées et interdites** : par paire. Imposée : les deux
  équipes sont dans au moins un même match. Interdite : jamais dans le même
  match, quelle que soit la troisième équipe.
- **Équipe aide** : jamais dans une saison à trois. Le réglage est masqué.
- **Exports** : une colonne « Équipe 3 », seulement dans les saisons à trois.
  Un CSV à trois relu comme saison précédente compte ses trois paires comme
  affiches jouées.

## Décidé le 20 décembre 2026, troisième série (après la revue A de l'ADR)

- **Même trio** : jamais deux fois dans la saison, interdit en dur. Une paire
  peut revenir avec une autre troisième équipe.
- **Match fixé** : on saisit les trois équipes. Pour imposer seulement deux
  équipes ensemble, il y a les rencontres imposées.
- **Bascule deux ↔ trois dans la page** : tout est gardé. Le réglage de l'aide
  est masqué à trois et retrouvé au retour à deux ; un match fixé incomplet
  devient une erreur à corriger, rien n'est supprimé.
- **Place de « varier les adversaires »** : juste après les deux objectifs
  d'écart entre les matchs (proposée dans l'ADR, non contestée).
