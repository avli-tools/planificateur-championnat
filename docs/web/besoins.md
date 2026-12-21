# Page web : besoins notés

Exigences de Vincent pour la page web (option A : tout dans le navigateur, avec
Pyodide et HiGHS). Elles serviront à la maquette shadcn.

## Décidé

- Toutes les ligues (LIEV avec les Poussins, LIJU, LIAV) : équipes, lieux,
  dates et paramètres se saisissent dans la page.
- Temps de calcul (décidé le 14 décembre 2026, après mesure dans Chrome) :
  HiGHS tourne le temps qu'il faut, jusqu'à 12 heures, dans un Web Worker. Au
  plus 2 heures par objectif ; un objectif prouvé tôt cède son temps aux
  suivants. On n'accélère pas HiGHS. Le réglage reste possible, présenté
  simplement (par exemple « rapide », « normal », « approfondi »), 2 heures
  étant la valeur par défaut.
- Barre de progression avec l'étape en cours et le temps restant au plus : le
  nombre d'objectifs restants multiplié par le temps par objectif, plus le
  temps reporté.
- Le meilleur calendrier est gardé à la fin de chaque étape. Un bouton
  « Arrêter et garder le meilleur calendrier trouvé » est toujours disponible.
- La page prévient qu'il faut garder l'ordinateur allumé : la mise en veille
  suspend le calcul. Elle demande au navigateur de garder l'écran allumé
  (Wake Lock) tant qu'elle est au premier plan.
- Configuration partagée par l'URL dès qu'on saisit quelque chose. Elle est
  placée après `#`, donc jamais envoyée au serveur, et compressée. L'interface
  rappelle que partager le lien partage les indisponibilités.
- Par équipe : une case « Peut jouer un match bonus ».
- Lieux : liste déroulante des lieux utilisés ces trois dernières saisons, avec
  « Cazard » par défaut, et saisie libre d'un nouveau lieu.
- Vocabulaire : « équipe aide », jamais « organisatrice ».
- Couleurs et polices de la charte graphique AVLI : texte et boutons en noir
  profond #05040A et gris froid #363742 ; cyan #5BC5F1 et jaune #FFE200
  seulement en fond, avec texte noir ; vermillon #E4231B pour les erreurs.
  Titres en Roboto Condensed Bold (à la place de Bluu Next, décidé le 15
  décembre 2026), texte en Roboto.

## Lieux des plannings staff 2023-2024 à 2026-2027

- Cazard
- Aula du Belvédère
- Aula de l'Élysée
- Collège de Béthusy
- Salle des Remparts, La Tour-de-Peilz
- La Tanière, le Bled, Lausanne
- Vallée de la Jeunesse
- Maison de Quartier Sous-Gare
- Maison de Quartier de Chailly
- Terreaux, Lausanne
- Pavillon Naftule, Lausanne

## Décidé le 15 décembre 2026

- Les heures des matchs restent hors de l'outil pour la première version : la
  personne responsable les attribue à côté.
- La case par équipe s'appelle « Peut jouer un match bonus ».
- Les titres restent en Roboto Condensed Bold : Bluu Next n'est pas intégrée.
