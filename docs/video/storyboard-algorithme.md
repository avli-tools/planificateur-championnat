# Storyboard : comment le planificateur construit un calendrier

Vidéo Manim d'environ 6 minutes, sans voix : le texte est à l'écran, en
français. Elle suit le chemin réel du calcul dans la page web
(`web.run`) : lecture de la saison, vérifications rapides, modèle, objectifs un
par un, vérification indépendante.

## Exemple suivi tout du long

Une ligue fictive, petite pour que tout tienne à l'écran :

- 6 équipes, A à F, 2 matchs chacune ;
- 5 dates au départ, du 6 septembre au 1er novembre, toutes les deux semaines,
  un match par date ; une sixième, le 15 novembre, s'ajoute en scène 3 ;
- une indisponibilité : C ne peut pas le 20 septembre ;
- une rencontre interdite : A ne joue pas contre B ;
- pas d'équipe aide, pour ne pas charger l'image (elle est citée en scène 5) ;
- deux objectifs : espacer les matchs (le pire cas), puis répartir
  régulièrement.

Couleurs : celles de la page (noir, cyan, jaune AVLI). Une grille équipes ×
dates, la même que dans l'onglet Calcul, revient dans presque chaque scène.

## Scènes

### 1. Le problème (0:00 à 0:30)

- **À l'écran :** six pastilles d'équipes à gauche, cinq dates en haut ; la
  grille vide se dessine entre les deux.
- **Texte :** « Une saison : des équipes, des dates, des règles. Il faut
  remplir la grille. »
- **Animation :** quelques J apparaissent au hasard, puis s'effacent : remplir
  à la main est possible, mais on ne sait pas si c'est le meilleur.

### 2. Lecture de la saison (0:30 à 0:55)

- **À l'écran :** les six onglets de la page, qui se replient en une fiche
  « Saison » (équipes, dates, règles, objectifs).
- **Texte :** « La page envoie la saison au moteur, dans le navigateur. Il
  vérifie d'abord qu'elle est complète et cohérente. »
- **Animation :** une erreur fictive (« Matchs par équipe manquant ») s'allume
  en rouge sur l'onglet Saison, puis disparaît une fois corrigée.
- **Code :** `config.parse`.

### 3. Vérifications rapides (0:55 à 1:40)

- **À l'écran :** une balance. À gauche, les places à jouer : 6 équipes × 2
  matchs = 12 places, soit 6 matchs. À droite, ce que les dates offrent :
  5 dates × 1 match = 5 matchs.
- **Texte :** « Avant tout calcul, on compte. Si les nombres ne tombent pas
  juste, inutile de chercher. »
- **Animation :** la balance penche, message en rouge : « Il manque une place
  de match. » Une date s'ajoute, le 15 novembre ; la balance s'équilibre.
- **Texte :** « D'autres comptes du même genre : assez d'équipes disponibles
  chaque soir, pas trop de matchs dans une période. »
- **Code :** `diagnostic.quick_checks`. Ces comptes ne prouvent pas que la
  saison est possible ; ils attrapent les impossibilités évidentes en une
  fraction de seconde.

### 4. Le modèle : des interrupteurs (1:40 à 2:30)

- **À l'écran :** les 15 rencontres possibles (A–B, A–C, ..., E–F) en colonne,
  les 6 dates en ligne : un tableau de 90 interrupteurs éteints.
- **Texte :** « Chaque interrupteur dit : cette rencontre se joue à cette
  date, oui ou non. »
- **Animation :** un interrupteur s'allume (C–E le 6 septembre) ; dans la
  grille des équipes, C et E reçoivent un J à cette date. Le lien entre les
  deux tableaux est la clé de la vidéo.
- **Texte :** « 90 interrupteurs : 2^90 combinaisons, plus d'un milliard de
  milliards de milliards. Une vraie saison en a des centaines : bien plus de
  combinaisons qu'il n'y a d'atomes dans l'univers. On ne peut pas toutes les
  essayer. »
- **Code :** `modele.py`, variables `x[p, d]`.

### 5. Les règles obligatoires (2:30 à 3:30)

Chaque règle arrive comme une ligne de texte, et grise les interrupteurs
qu'elle interdit, ou relie ceux qu'elle oblige.

1. « Chaque date a son nombre de matchs. » La colonne de chaque date affiche un
   compteur : ici, 1.
2. « Chaque équipe joue 2 matchs. » Un compteur par équipe.
3. « Une rencontre se joue au plus une fois. »
4. « C ne peut pas le 20 septembre. » Les 5 interrupteurs des rencontres de C
   à cette date se grisent.
5. « A ne joue jamais B. » La ligne A–B se grise entièrement.
6. « Au plus 2 matchs en 31 jours. » Une fenêtre glissante parcourt la grille.

- **Encadré, une ligne :** « Avec une équipe aide, d'autres interrupteurs
  disent qui aide chaque soir, avec leurs propres règles. »
- **Texte de fin :** « Le solveur, HiGHS, cherche des interrupteurs qui
  respectent toutes ces règles à la fois. »

### 6. Un premier calendrier (3:30 à 3:55)

- **À l'écran :** les interrupteurs clignotent, puis se fixent ; la grille des
  équipes se remplit.
- **Texte :** « Un calendrier valable. Mais est-il bon ? »
- **Animation :** une flèche montre l'équipe D qui joue le 4 et le 18 octobre :
  14 jours d'écart seulement.

### 7. Les objectifs, un par un (3:55 à 5:05)

- **À l'écran :** à droite, la liste des objectifs en escalier, comme dans
  l'onglet Calcul.
- **Objectif 1, espacer les matchs, le pire cas.** Une jauge « plus petit
  écart » monte : 14 jours, puis 28. « Certain d'être le meilleur. » Un
  cadenas se ferme sur la jauge.
- **Texte :** « Une fois le meilleur trouvé, on le fige : les objectifs
  suivants n'ont pas le droit de le dégrader. »
- **Objectif 2, répartir régulièrement.** Les matchs glissent dans la grille
  vers une répartition plus régulière ; la jauge 1 reste fermée à 28 jours.
- **Animation :** un entonnoir. Chaque objectif resserre l'ensemble des
  calendriers encore permis.
- **Texte :** « L'ordre compte : le premier objectif passe avant tous les
  autres. Vous le choisissez dans l'onglet Objectifs. »
- **Code :** `resolution.solve`, l'objectif figé par `model.add(expr, ...)`.

### 8. Le temps (5:05 à 5:30)

- **À l'écran :** un sablier par objectif.
- **Texte :** « Chaque objectif a son temps. Si le solveur prouve vite le
  meilleur, le temps restant passe au suivant. Sinon, on garde le meilleur
  trouvé, sans la mention « certain ». »
- **Animation :** le sablier 1 s'arrête tôt, son sable coule dans le 2.

### 9. La vérification indépendante (5:30 à 5:55)

- **À l'écran :** le calendrier sort du solveur et passe devant un second
  personnage, « le vérificateur », qui n'a jamais vu les interrupteurs.
- **Texte :** « Un autre programme relit le calendrier seul : chaque règle,
  chaque compteur, recalculés à partir des dates et des équipes. »
- **Animation :** les règles de la scène 5 se cochent une à une. Les valeurs des
  objectifs affichées dans la page sont les siennes, pas celles du solveur.
- **Code :** `validateur.check` et `validateur.score`.

### 10. Ce que voit la page (5:55 à 6:15)

- **À l'écran :** la grille de l'onglet Calcul, avec le fondu qui remplace les
  cases toutes les cinq secondes, puis les boutons CSV et Markdown.
- **Texte :** « Pendant le calcul, la page montre le meilleur calendrier trouvé
  jusque-là. À la fin, vous le téléchargez, ou vous le corrigez à la main :
  chaque correction est revérifiée. »

### 11. Variante : les matchs à trois (6:15 à 6:40, facultative)

- **À l'écran :** les 15 rencontres deviennent les 20 trios de A à F.
- **Texte :** « Pour les Poussins, un interrupteur par trio au lieu d'une
  paire. Mêmes étapes, et un objectif de plus : varier les adversaires. »

Les chiffres de l'exemple sont vérifiés par énumération : le meilleur
calendrier possible a un plus petit écart de 28 jours (par exemple A–C, B–D,
A–E, B–F, C–D, E–F dans l'ordre des dates).

## Points à trancher avant la production

1. Durée : 6 minutes et demie avec la scène 11, 6 minutes sans.
2. Voix : texte à l'écran seulement (proposé), ou une voix off que tu
   enregistrerais sur le montage.
3. Le diagnostic de relaxation (« quelles règles lâcher quand la saison est
   impossible ») n'existe qu'en ligne de commande, pas dans la page. Je propose
   de ne pas le montrer.
