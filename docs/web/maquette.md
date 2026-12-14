# Maquette de la page web

Maquette interactive dans `web/maquette/` (React, shadcn/ui, Tailwind). Elle
ne calcule rien : le calcul est simulé pour montrer les états de la page. Les
données sont celles de `exemples/saison-exemple.yaml`, anonymisées.

```bash
docker run --rm -v "$PWD/web/maquette:/w" -w /w -p 5173:5173 \
  --user "$(id -u):$(id -g)" -e HOME=/tmp node:22 npm run dev -- --host
```

## Parcours

Une seule page, six onglets numérotés dans l'ordre de la saisie. Chaque onglet
affiche s'il contient des erreurs, pour qu'on puisse revenir corriger.

1. **Saison** : nom, matchs par équipe, matchs par date, équipe aide (oui ou
   non, aides par équipe « au plus juste » ou fixées), charges, plafond.
2. **Équipes** : une ligne par équipe, avec la case « Peut avoir une date
   bonus ». Un champ permet de coller une liste de noms.
3. **Dates et lieux** : une ligne par date, avec le jour de la semaine, le
   lieu (liste des lieux connus, « Cazard » par défaut, saisie libre), le
   nombre de matchs et la case « Date de réserve ». Par lieu : équipes du lieu
   et équipes pour qui le déplacement est long.
4. **Contraintes** : grille équipes × dates où chaque case passe de
   « disponible » à « indisponible » puis « doit jouer » ; rencontres
   interdites et imposées ; matchs fixés.
5. **Objectifs** : liste ordonnée, réordonnable aux boutons (pas seulement par
   glisser-déposer) ; un objectif sans données est grisé avec sa raison.
   Temps par étape : rapide (5 min), normal (30 min), approfondi (2 h, par
   défaut).
6. **Calcul** : vérification, lancement, progression, résultat, export.

## États de l'onglet Calcul

- **Prêt** : résumé de la saison et erreurs à corriger, chacune avec un lien
  vers son onglet. Le bouton « Lancer le calcul » est inactif tant qu'il reste
  une erreur.
- **En cours** : étape i sur n, temps restant au plus, liste des étapes
  (prouvée, meilleure trouvée, en cours, à venir), avertissement « gardez
  l'ordinateur allumé », bouton « Arrêter et garder le meilleur calendrier
  trouvé ».
- **Terminé** : calendrier (date, lieu, équipes, équipe aide), matchs bonus,
  résumé par équipe, téléchargement CSV et Markdown.
- **Impossible** : contraintes à ignorer proposées, avec calendrier provisoire
  clairement marqué.

## Laws of UX appliquées

- **Loi de Hick** : six onglets courts plutôt qu'un long formulaire ; trois
  choix de temps au lieu d'un nombre de secondes.
- **Loi de Tesler** : les valeurs par défaut viennent de la Ligue A (Cazard,
  2 h par étape, aides au plus juste) ; on ne règle que ce qui change.
- **Loi de Postel** : les dates s'écrivent JJ/MM/AAAA, avec ou sans zéros ; on
  peut coller une liste d'équipes.
- **Loi de Jakob** : onglets, tableaux et boutons standard de shadcn.
- **Loi de Fitts** : actions principales larges, en bas de chaque onglet.
- **Seuil de Doherty** : chaque saisie est validée tout de suite, sans calcul.
- **Effet de gradient d'objectif** : la progression montre les étapes déjà
  terminées, pas seulement une barre.
- **Règle pic-fin** : le résultat se termine par les téléchargements, pas par
  un message technique.

## Accessibilité (WCAG 2.2 AA)

- Chaque champ a une étiquette visible ; les erreurs sont écrites en toutes
  lettres, pas seulement en couleur, et reliées au champ (`aria-describedby`).
- Contraste : texte noir #05040A sur blanc, cyan ou jaune ; vermillon #E4231B
  seulement pour les erreurs, sur fond blanc.
- Tout se fait au clavier : onglets, grille de disponibilités, ordre des
  objectifs. Focus toujours visible.
- La progression est annoncée aux lecteurs d'écran (`aria-live="polite"`), au
  changement d'étape seulement.
- Cibles d'au moins 24 × 24 px (critère 2.5.8).

## Charte

Couleurs et polices de `docs/web/besoins.md`. Les titres utilisent Roboto
Condensed Bold à la place de Bluu Next (décidé le 15 décembre 2026). Les
polices sont servies avec la page, sans appel à Google Fonts.
