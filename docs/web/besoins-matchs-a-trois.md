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

## À trancher dans le cycle des matchs à trois

- L'équipe aide : les Poussins en ont-ils une (aujourd'hui, la LIEV et la LIJU
  n'en ont pas) ?
- Les règles qui comptent des paires : une rencontre imposée se satisfait-elle
  dans un match à trois ? Une rencontre interdite interdit-elle le match à
  trois entier ?
- Les objectifs : nouvelles affiches et régularité, mesurés par paire ou par
  match ?
- Le format du CSV et du Markdown : une colonne « Équipe 3 », et la lecture
  d'un CSV à trois équipes comme saison précédente.
- La taille du modèle : les variables par triplet d'équipes croissent plus vite
  que par paire ; à mesurer dans Chrome sur une saison des Poussins.
