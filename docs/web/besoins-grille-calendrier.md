# Grille du calendrier : besoins notés

Demande de Vincent du 20 décembre 2026. Ce document précède l'ADR 004 et le
développement, comme `besoins.md` a précédé la maquette.

## La demande

1. Afficher le calendrier calculé sous la forme de la grille de l'onglet
   Contraintes : une ligne par équipe, une colonne par date.
2. Pouvoir corriger le calendrier final à partir de cette grille, s'il le faut.
3. Voir la grille se remplir pendant le calcul : un état au plus toutes les
   cinq secondes, chaque changement amené par un fondu.

## Ce que le code permet déjà

- Chaque message « calendrier » porte les lignes du calendrier avec les
  identifiants de la page (date, équipe 1, équipe 2, équipe aide, match bonus).
  La grille se construit donc dans la page, sans changer le moteur.
- Le validateur Python (`validateur.check`) vérifie un calendrier contre toutes
  les règles obligatoires, et `validateur.score` en mesure les objectifs. Un
  calendrier corrigé à la main peut donc être vérifié dans le worker, sans
  nouveau calcul.
- La grille Contraintes suit le motif ARIA « grid » : une seule case dans
  l'ordre de tabulation, déplacement aux flèches. La grille du calendrier peut
  reprendre ce motif.

## Ce qu'il faut savoir avant de décider

- **La grille ne change que quand le solveur trouve mieux.** HiGHS ne signale
  que les calendriers qui améliorent le précédent. Sur la saison d'exemple, le
  premier calendrier valable arrive après une vingtaine de secondes, puis les
  améliorations s'espacent : plusieurs par minute au début, parfois aucune
  pendant dix minutes à la fin d'une étape. « Un état toutes les cinq
  secondes » veut donc dire : au plus un rafraîchissement toutes les cinq
  secondes, avec le dernier calendrier reçu.
- **Une correction à la main peut casser une règle.** Il faut décider si la
  page l'empêche, l'accepte avec un avertissement, ou l'accepte sans rien dire.
- **Un calendrier corrigé n'est plus prouvé optimal.** Les valeurs des
  objectifs changent ; la page peut les recalculer avec `validateur.score`.
- **Le fondu doit respecter le réglage « réduire les animations »** du système
  (`prefers-reduced-motion`) : sans animation pour qui l'a demandé.
- **Les lecteurs d'écran ne doivent pas entendre chaque case changer.** Une
  annonce au plus par amélioration, voire seulement au changement d'étape comme
  aujourd'hui.

## Décidé le 20 décembre 2026

- La grille reprend la disposition de l'onglet Contraintes : équipes en
  lignes, dates en colonnes, en-têtes collants.
- Pendant le calcul, elle est en lecture seule et se rafraîchit au plus toutes
  les cinq secondes, avec un fondu sur les cases qui changent.
- **Corrections permises** : déplacer un match vers une date qui a de la
  place, échanger deux matchs, changer l'équipe aide d'une date. Les affiches
  et le nombre de matchs de chaque équipe restent ceux du calcul.
- **Règle cassée par une correction** : la page laisse faire et avertit. Les
  règles cassées sont écrites en toutes lettres et les cases concernées
  marquées ; le téléchargement reste possible, car après un désistement il
  faut parfois accepter une entorse.
- **Une case** montre J (joue) ou A (aide) avec une couleur, comme l'onglet
  Contraintes. L'adversaire est dans l'infobulle et dans l'étiquette lue par
  les lecteurs d'écran.
- **Les contraintes sont en fond** : indisponible en gris, « doit jouer »
  marqué, pour voir où un match peut aller et qu'aucun ne tombe sur une
  indisponibilité.
- **Le navigateur garde les deux** : le calendrier calculé et la version
  corrigée. « Revenir au calendrier calculé » annule toutes les corrections.
- **Saison de référence d'une correction** : la saison actuelle si le
  calendrier s'y applique encore (mêmes équipes, dates jouées toujours
  présentes au même jour, même nombre de matchs par équipe, aucune erreur de
  saisie), sinon la saison du calcul, et la page le dit. Une indisponibilité
  ajoutée après un désistement est donc montrée et vérifiée, même sans
  correction.
- **Changer l'équipe aide** : dans la grille (choisir un A, viser une autre
  équipe du même soir ou l'équipe aide d'une autre date) et dans le tableau
  par date. Choisi après comparaison des deux variantes dans un spike.

## Décidé par Claude, réversible

- Le tableau par date reste sous la grille : il donne l'ordre chronologique et
  reste la lecture la plus simple au lecteur d'écran.
- L'équipe aide appartient à la date, pas au match (le validateur n'admet
  qu'une équipe aide par date) : un match déplacé ou échangé part sans son
  équipe aide, il prend celle de sa nouvelle date. Si l'équipe aide joue
  désormais ce soir-là, la vérification le signale ; un choix « Équipe aide »
  par date, dans le tableau sous la grille, permet de la changer.
- Échanger les équipes aides de deux dates est permis : c'est la seule
  correction d'aide qui garde le nombre d'aides de chaque équipe.
