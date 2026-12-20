# ADR 004 : la grille du calendrier, en direct et corrigeable

Date : 20 décembre 2026. Statut : accepté après deux revues (A, puis B à
froid), à implémenter.

## Contexte

Les besoins sont dans `docs/web/besoins-grille-calendrier.md`. En bref : le
calendrier s'affiche dans une grille équipes × dates comme celle de l'onglet
Contraintes ; pendant le calcul, cette grille montre le meilleur calendrier
trouvé, rafraîchi au plus toutes les cinq secondes avec un fondu ; à la fin,
on peut déplacer un match, échanger deux matchs et changer l'équipe aide. Une
correction qui casse une règle est permise et signalée.

Ce qui existe déjà et que cette décision réutilise :

- chaque message « calendrier » porte les lignes avec les identifiants de la
  page (ADR 003, « Événements ») ;
- le validateur Python est la seule source des règles obligatoires
  (`validateur.check`), des valeurs des objectifs (`validateur.score`) et des
  matchs bonus (`validateur.bonus_matches`) ;
- la grille Contraintes suit le motif ARIA « grid » (une case dans l'ordre de
  tabulation, flèches, Début, Fin) ;
- le client numérote ses demandes ; le worker est fermé après un calcul et
  recréé à la demande suivante ;
- l'écran Calcul se rend chaque seconde (horloge) et vérifie la saison 400 ms
  après la dernière saisie.

## Décision

### 1. Le modèle : des matchs et une équipe aide par date

Le validateur n'admet qu'une équipe aide par date. Une ligne de calendrier
porte pourtant son propre champ `aide`. Pour corriger, la page tient donc :

```ts
type Match = { date: string; equipes: string[] } // equipes : 2 aujourd'hui
type Planning = { matchs: Match[]; aides: Record<string, string> } // date -> équipe
```

- `planningDe(lignes)` et `lignesDe(planning, saison)` convertissent dans les
  deux sens. `lignesDe` trie par jour calendaire, puis garde l'ordre
  d'origine ; elle régénère le `texte` de chaque date depuis la saison de
  référence ; chaque ligne prend l'aide de sa date, ou "" s'il n'y en a pas.
  `check_schedule` trie selon la même règle ; un test compare les deux.
- Une date sans match garde son équipe aide dans `aides`, mais elle n'est ni
  exportée ni vérifiée : si un match y revient, l'aide revient aussi.
- Un match est identifié par sa date et ses équipes (`cleMatch`), unique
  puisque les affiches ne changent pas.
- `equipesDe(ligne)` est la seule fonction qui lit les équipes d'une ligne,
  y compris dans les tableaux existants `Calendrier` et `ParEquipe`
  (section 8).
- Deux plannings sont égaux s'ils donnent les mêmes lignes normalisées :
  même ensemble de `cleMatch`, mêmes aides sur les seules dates jouées.

### 2. La grille

Un composant `GrilleCalendrier` (en `React.memo`) affiche une saison et des
cases. Les cases font 40 px (`size-10`).

**Encodage par couches.** Chaque couche a un indice qui n'est pas que de la
couleur, et toutes les combinaisons restent lisibles :

| Couche                    | Rendu                                                      | Lu (étiquette)            |
| ------------------------- | ---------------------------------------------------------- | ------------------------- |
| rôle : joue               | fond cyan, lettre J noire (10,4:1)                         | « joue contre U'Nyon »    |
| rôle : aide               | fond jaune, lettre A noire                                 | « équipe aide »           |
| rôle : joue et aide       | moitiés cyan et jaune, lettres JA                          | les deux                  |
| rôle : deux matchs        | fond cyan, J2                                              | les deux adversaires      |
| match bonus               | « + » après la lettre                                      | « match bonus »           |
| indisponible              | bande hachurée gris foncé de 6 px en bas (6:1 sur cyan) ; hachures claires #c9ccd3 sur une case vide | « indisponible » |
| doit jouer                | coin noir en haut à droite                                 | « doit jouer ce jour-là » |
| match ou aide fixé        | cadenas noir en bas à gauche                               | « fixé »                  |
| règle cassée              | « ! » et bordure noire en tirets, distincte du focus plein | renvoi vers la règle      |
| choisie                   | case inversée : fond noir, lettres blanches                | « choisi », `aria-pressed` |

- Une légende visible au-dessus de la grille reprend ce tableau. Dans
  l'onglet Contraintes, J veut dire « doit jouer » ; ici, J veut dire
  « joue », et « doit jouer » est le coin noir. La légende le dit.
- L'étiquette suit cet ordre : équipe, jour et date, lieu, rôle et
  adversaires, bonus, contrainte, fixé, choisi. Les règles cassées sont
  reliées par `aria-describedby` vers leur texte dans la liste, pour garder
  des étiquettes courtes. Exemple : « GIN, jeudi 03/12/2026, Cazard : joue
  contre U'Nyon ; doit jouer ce jour-là ».
- Une ligne visible sous la grille reprend l'étiquette de la case active
  (focus ou survol) : l'adversaire se lit aussi au clavier et au toucher, où
  l'infobulle n'apparaît pas.
- L'en-tête de colonne donne la date et, pour les lecteurs d'écran et en
  infobulle, le lieu. Un en-tête marqué par une règle cassée la porte en
  `aria-describedby`.
- Ligue sans équipe aide (`avecAide` faux) : pas de case A, pas de geste
  d'aide, la légende n'en parle pas.
- Une seule structure : chaque case contient un bouton. En mode `lecture`,
  il porte `aria-disabled="true"` et ne fait rien ; en mode `correction`, il
  active le geste.
- Le déplacement au clavier est extrait de l'onglet Contraintes dans un crochet
  `useGrilleClavier`, partagé par les deux grilles. Il exporte `aller(i, j)`
  et pose `scroll-margin-top` et `scroll-margin-left` sur les cases, égaux aux
  en-têtes collants, pour qu'une case focalisée ne soit jamais cachée
  (WCAG 2.4.11), dans les deux grilles.
- `casesCalendrier(saison, planning, regles)` est une fonction pure dans
  `src/calcul/grille.ts`. L'écran mémoïse la saison sur sa chaîne JSON et les
  cases sur leurs entrées : l'horloge d'une seconde ne refait pas la grille.

### 3. En direct pendant le calcul

- La grille de l'état `en_cours` montre le dernier calendrier reçu, sur la
  saison du calcul (`etat.saison`), en mode `lecture`. La phase `provisoire`
  (saison impossible, ADR 003) n'est pas montrée dans la grille en direct.
- Le rythme : l'écran garde le calendrier reçu et celui qui est affiché. À
  chaque tic de l'horloge existante, `doitAfficher(dernier, maintenant)` (pure)
  dit s'il faut afficher le plus récent : oui si rien n'est encore affiché ou
  si 5 secondes sont passées depuis le dernier affichage. Pas de minuteur à
  gérer ; les intermédiaires sont sautés.
- Le fondu : le bouton de chaque case garde une clé stable (`equipe|date`),
  pour ne jamais perdre le focus. Un `span` intérieur porte le fond et la
  lettre ; sa clé inclut son contenu ; il est remonté quand le contenu change
  et entre avec une animation d'opacité de 600 ms, en `motion-safe:`
  seulement. Une prop `fondu` est fausse au premier affichage et au passage
  du direct au résultat : pas de centaines de cases animées d'un coup. Le
  fondu accompagne l'apparition ; une case qui se vide change sans
  transition.
- Un bouton « Figer la grille » / « Reprendre le direct », dont l'état est
  visible, arrête les rafraîchissements (WCAG 2.2.2). Figée, la grille dit
  « Figée à 14 h 32 ; le calcul continue ».
- Pas d'annonce aux lecteurs d'écran à chaque rafraîchissement. Une ligne
  visible, hors zone vivante, dit « Meilleur calendrier trouvé, affiché à
  14 h 32 ». L'heure vient d'un nouveau formateur `heureLisible` (« 14 h 32 »),
  testé. Les annonces d'étape de l'ADR 003 restent.
- Avant le premier calendrier, la grille montre les contraintes seules et le
  texte « La grille se remplira dès le premier calendrier valable ».

### 4. Les corrections

Décidé par Vincent le 20 décembre 2026, après un spike comparant deux
variantes (`web/essai/spike-aide.html`, non versionné) : l'équipe aide se
change **dans la grille et dans le tableau par date**.

Le geste est « choisir, puis viser », au clic comme au clavier (Entrée ou
Espace). Échap annule le choix. Les messages passent par la fonction
`annoncer` existante (une seule zone vivante, dans `App.tsx`).

Table de décision, reprise telle quelle dans les tests de `correction.ts` :

| Choisi               | Visé                                       | Effet                                                    |
| -------------------- | ------------------------------------------ | -------------------------------------------------------- |
| rien                 | case J, J2 ou JA                           | choisit le (premier) match                               |
| rien                 | case A                                     | choisit l'aide de la date                                |
| rien                 | case vide                                  | message « Choisissez un match (J) ou une équipe aide (A) » |
| match M (date d)     | case de M, si elle porte aussi A ou J2     | le choix passe à l'élément suivant de la case            |
| match M              | case de M, sinon                           | annule le choix                                          |
| match M              | case J d'un autre match, même date d       | le choix passe à cet autre match                         |
| match M              | autre case de d                            | annule le choix                                          |
| match M              | case J d'un match M', date d' ≠ d          | `echanger(M, M')`                                        |
| match M              | autre case, date d' avec de la place       | `deplacer(M, d')`                                        |
| match M              | autre case, date d' pleine, un seul match  | `echanger(M, ce match)`                                  |
| match M              | autre case, date d' pleine, plusieurs      | message « visez l'un des matchs du … », choix gardé      |
| aide de d (équipe X) | la case A elle-même                        | annule le choix                                          |
| aide de d            | case d'une autre équipe Y, même date d     | `changerAide(d, Y)` ; si Y joue ce soir-là, le message le dit |
| aide de d            | case A d'une date d' ≠ d                   | `echangerAides(d, d')`                                   |
| aide de d            | autre case d'une date d' ≠ d               | message « visez une équipe du même soir ou l'équipe aide d'une autre date », choix gardé |

- Une correction, « Annuler la dernière correction » et « Revenir au
  calendrier calculé » vident le choix ; une vérification reçue le garde.
- « De la place » : moins de matchs que la capacité de la date. Une date
  obligatoire n'en a jamais dans un calendrier valable ; un déplacement depuis
  une date obligatoire casse donc « N match(s) au lieu de C ». Le déplacement
  sert surtout vers une date de réserve, ou en deux temps. L'aide de la page
  le dit.
- `echanger` et `echangerAides` préservent tous les comptes ; `changerAide`
  seul fait aider une équipe une fois de plus et une autre une fois de moins.
  L'aide de la page le dit aussi.
- Le tableau par date, sous la grille, a en mode correction un choix
  « Équipe aide du 03/12 » sur la première ligne de chaque date jouée : les
  équipes (celles qui jouent ce soir-là marquées « joue ce soir »), et un
  groupe « Échanger avec l'aide du … ». C'est le seul moyen de donner une aide
  à une date qui n'en a pas (match déplacé vers une réserve vide), et le plus
  simple au lecteur d'écran.
- Choisir un match ou une aide fixés est permis ; le message prévient : « Ce
  match est fixé : le déplacer casse une règle. »
- On ne corrige pas pendant le calcul.

Les corrections sont des fonctions pures sur le planning, dans
`src/calcul/grille.ts` : `deplacer`, `echanger`, `changerAide`,
`echangerAides`. Elles ne changent ni les affiches ni le nombre de matchs de
chaque équipe.

### 5. L'état des corrections

Un second réducteur pur, `etatCorrection` dans `src/calcul/correction.ts`,
tenu par l'écran Calcul à côté de `etatCalcul`. Il contient :

- le planning calculé, le planning affiché, l'historique des plannings
  précédents ;
- le choix en cours ;
- la saison de référence (sa chaîne JSON) ;
- un numéro de version, monotone sur toute la vie de l'écran ;
- la vérification : `aucune`, `en_cours`, `faite` (règles cassées, valeurs,
  lignes, exports) ou `echouee` (raison), et le dernier résultat vérifié.

Règles :

- **Initialisation.** L'action `initialiser(calcul, corrigeGarde?)` est
  envoyée quand un calendrier s'affiche (`termine`, `arrete`, ou « L'afficher »
  sur un calendrier gardé) ; l'écran la déclenche sur la clé du calendrier
  (requête ou heure de garde). « Recommencer » et le lancement d'un calcul la
  vident. La version n'est jamais remise à zéro : une vérification en vol d'un
  calendrier précédent ne peut pas être prise pour la bonne.
- **Corrigé** se définit par la valeur (section 1) : deux échanges qui se
  compensent ramènent à « calculé ».
- « Annuler la dernière correction » est un bouton permanent, désactivé quand
  l'historique est vide. « Revenir au calendrier calculé » remet le planning
  calculé et vide l'historique. Pas de message temporaire avec « Annuler ».
- **Version.** Elle augmente à chaque nouveau planning affiché **et à chaque
  nouvelle saison de référence**. Chaque version différente du cas « planning
  calculé sur la saison du calcul » demande une vérification (section 6).
  L'action « vérification reçue » porte sa version ; le réducteur l'ignore si
  elle a changé.
- Le planning calculé sur la saison du calcul, à l'identique, est valable par
  construction : vérification `aucune`. Dans tous les autres cas, y compris le
  calculé sur une saison modifiée, il est vérifié.

### 6. La vérification

**Quelle saison.** Décidé par Vincent le 20 décembre 2026 : la saison
actuelle si possible. Elle est la référence si :

- ses identifiants d'équipes sont exactement ceux de la saison du calcul ;
- chaque date qui porte un match existe encore, au même jour calendaire ;
- `matchsParEquipe` n'a pas changé ;
- `valider` n'y trouve aucune erreur.

Sinon, la référence est la saison du calcul, et la page le dit : « La saison
a changé au point que ce calendrier ne s'y applique plus : il est vérifié sur
la saison du calcul. » Si `check_schedule` répond `erreur` sur la saison
actuelle, la page bascule de même. La référence est recalculée 400 ms après la
dernière saisie, comme la vérification de la saison.

C'est le cas d'usage principal : une indisponibilité ajoutée après un
désistement change la référence, ce qui relance la vérification, même sans
correction ; la case du match concerné est marquée et le bandeau le dit.

**Le protocole.** Demande `{ type: "verifier_calendrier", requete, page,
lignes }`, réponse `{ type: "calendrier_verifie", requete, ... }`, ajoutées
aux types de `evenements.ts`. Le client y consacre un emplacement d'attente à
part.

**Le résultat est typé, jamais `null`.** `ClientMoteur.verifierCalendrier`
renvoie `{ ok: true, ... }` ou `{ ok: false, raison }`. Une demande remplacée,
`fermer()`, une panne du worker pendant cette demande (avec le message
Python) et un échec de chargement du moteur résolvent la promesse avec
`ok: false` ; une telle panne n'est pas transmise à l'écran comme panne du
calcul. L'écran passe alors à `echouee`, avec « Réessayer ».

**Côté Python.** `web.check_schedule(page_json, lignes_json)` :

- ne lève jamais : un identifiant inconnu ou une `ConfigError` sur la saison
  donnent `{"erreur": "..."}` ;
- rend les règles cassées situées, les valeurs des objectifs actifs de la
  saison de référence, les lignes triées avec `bonus` recalculé par
  `validateur.bonus_matches`, le CSV et le Markdown.

**Règles situées.** `validateur.violations(season, fixtures)` renvoie des
`Violation(message, teams, dates)` ; `check` devient la liste de leurs
messages, dans le même ordre. Côté page, le type `RegleSituee` (message,
équipes, dates en identifiants) est défini avant `casesCalendrier`. La page
marque :

- équipes et dates : les cases de chaque équipe à chaque date ;
- équipes seules (« X joue 3 matchs au lieu de 4 ») : l'en-tête de ligne ;
- dates seules (« 2 matchs au lieu de 3 ») : l'en-tête de colonne ;
- ni l'un ni l'autre : la liste seulement.

Chaque règle située a un lien « Voir dans la grille », qui appelle
`aller(i, j)` sur sa première case.

**Tests avant le changement.** Un test « golden » fige la liste complète et
ordonnée de `check` sur des calendriers cassés exprès, qui passent ensemble
par chaque `problems.append` de `check` (couverture de `check` à 100 %,
vérifiée) : capacité, réserve, aide absente, plusieurs aides, aide dans une
ligue sans aide, aide qui joue, équipe inconnue, date hors saison, contre
elle-même, équipes du lieu, paires répétées, interdites et imposées, comptes
de matchs avec et sans réserve, comptes d'aides, charges, indisponibilités,
présences imposées, matchs et aides fixés. `check` sert aussi à
`resolution.py` et à `cli.py` : le golden les protège. Plus un aller-retour :
`check_schedule` sur les lignes d'un `run` rend zéro règle.

**L'affichage.** La correction s'affiche aussitôt ; le message dit
« Vérification… ». Le « + » de match bonus est caché tant que la
vérification n'est pas faite. Quand elle arrive, `annoncer` le dit une fois :
« 2 règles cassées » ou « Toutes les règles sont respectées ». Si le worker
est fermé, la demande le recrée : la première vérification attend le
chargement du moteur (2 secondes depuis le cache).

**Les valeurs.** En mode corrigé, `ListeEtapes` affiche les valeurs
recalculées avec le statut « corrigé à la main, non prouvé », jamais
« certain d'être le meilleur ».

### 7. Ce qui est gardé et exporté

- La clé de `localStorage` reste celle du nom de la saison du calcul. La
  valeur gardée gagne un champ facultatif `corrige` : le planning corrigé,
  l'heure, la version téléchargée et le dernier résultat vérifié (règles,
  CSV, Markdown, avec l'empreinte du planning et de la saison vérifiés). Il
  est écrit dès la correction, sans attendre la vérification.
  `lireEnregistre` ignore un `corrige` mal formé. Le calendrier calculé reste
  à côté, inchangé.
- Au rechargement, le cadre « Un calendrier du … est gardé » dit aussi
  « corrigé à la main » ; « L'afficher » initialise avec le planning corrigé
  (historique vide) ; « Le jeter » jette les deux.
- Le dernier résultat vérifié est repris tel quel si son empreinte correspond
  (pas de rechargement du moteur pour rien). Si la vérification échoue, la
  page propose le dernier export vérifié, avec la mention qu'il est périmé si
  le planning ou la saison ont changé : une correction reste téléchargeable
  hors connexion.
- Lancer un nouveau calcul alors qu'une version corrigée est gardée et pas
  téléchargée demande confirmation : le premier calendrier reçu remplace la
  valeur gardée.
- Le bandeau du résultat suit trois cas :
  - calculé, saison du calcul inchangée : « Il respecte toutes les règles
    obligatoires » ;
  - calculé sur une saison modifiée : « La saison a changé depuis ce calcul :
    2 règles cassées » ou « … : toutes les règles sont toujours respectées » ;
  - corrigé : « Corrigé à la main : 2 règles cassées » ou « Corrigé à la
    main : toutes les règles sont respectées ».
  L'ancien message « ce calendrier ne tient pas compte des modifications »
  disparaît quand la saison actuelle est la référence.
- Les téléchargements donnent la version affichée, et sont inactifs pendant
  « Vérification… » (sauf le dernier export vérifié en cas d'échec).
  « Téléchargé » se compare à la version téléchargée gardée.
- CSV : même format ; s'il reste des règles cassées, la première ligne dit
  « CALENDRIER PROVISOIRE », comme la ligne de commande (`export.write`).
  `read_previous_csv` l'accepte, marque `\ufeff` comprise : il reste lisible
  comme saison précédente.
- Markdown : `export.markdown` gagne un paramètre d'intitulé des
  avertissements, « Corrigé à la main » ici ; la première ligne reste
  « # Calendrier — », pour que l'outil reconnaisse ses propres fichiers.

### 8. Préparée pour les matchs à trois équipes

Les matchs à trois équipes viendront après, dans leur propre cycle (ADR 005,
`docs/web/besoins-matchs-a-trois.md`) ; ils se règlent par saison. La grille
ne doit pas avoir à être refaite :

- `Match.equipes` est une liste ; `equipesDe(ligne)` rend aujourd'hui
  `[equipe1, equipe2]`, et `Calendrier` et `ParEquipe` passent par elle ;
- l'étiquette nomme tous les adversaires (« joue contre U'Nyon et La Clim ») ;
- `deplacer` et `echanger` déplacent le match entier ; les tests le vérifient
  avec un match à trois équipes construit à la main.

## Conséquences

- Le Python change en trois endroits : `validateur.violations` (et `check`
  qui en dérive), `export.markdown` (intitulé des avertissements) et
  `web.check_schedule`.
- La première vérification après un calcul recharge le moteur, puisque le
  worker est fermé à la fin du calcul (ADR 003, revue B) ; le dernier résultat
  vérifié gardé l'évite au rechargement.
- La grille en direct coûte un rendu toutes les cinq secondes au plus ; pour
  la Ligue A, 11 équipes × 22 dates, soit quelques centaines de cases : un
  ordre de grandeur négligeable, à condition que l'horloge ne refasse pas la
  grille (section 2).
- Les corrections ne passent pas par le solveur : un calendrier corrigé peut
  être moins bon, et la page le dit par les valeurs recalculées.
- Tests de composants : `happy-dom` et `@testing-library/react` en
  dépendances de développement, `include` de Vitest élargi à
  `src/**/*.test.{ts,tsx}`, `// @vitest-environment happy-dom` par fichier.
  happy-dom ne teste ni `prefers-reduced-motion`, ni le défilement, ni le
  contraste : l'essai Chrome les couvre.

## Ordre d'implémentation

1. Types `Match`, `Planning`, `RegleSituee` ; `src/calcul/grille.ts` (pur) :
   `equipesDe`, `planningDe`, `lignesDe`, `memesPlannings`, `casesCalendrier`,
   `deplacer`, `echanger`, `changerAide`, `echangerAides`, `doitAfficher`,
   `saisonDeReference` ; `heureLisible`.
2. `src/calcul/correction.ts` : `etatCorrection`, avec la table de décision,
   l'initialisation, les versions, la saison de référence, la reprise depuis
   la sauvegarde et l'échec.
3. Le golden de `check` (couverture à 100 %), puis `validateur.violations`.
4. `export.markdown` (intitulé), `web.check_schedule` et ses tests
   (aller-retour, `erreur`, CSV provisoire relu par `previous_pairs`) ; puis
   le protocole dans le worker et `ClientMoteur.verifierCalendrier` (routage,
   demande remplacée, `fermer()`, panne, échec de chargement, avec le worker
   factice de `client.test.ts`).
5. happy-dom et testing-library ; tests de l'onglet Contraintes au clavier,
   puis extraction de `useGrilleClavier` ; puis `GrilleCalendrier`.
6. La grille en direct dans l'état `en_cours`, avec « Figer la grille ».
7. La correction sur le résultat, le tableau par date, la saison de
   référence, la sauvegarde, le bandeau et les exports.
8. Essai dans Chrome sur la saison d'exemple (fondu, reduced motion, focus
   sous les en-têtes, contraste), puis les deux revues du code.

## Ce qui n'est pas décidé ici

- Le glisser-déposer : le geste « choisir, puis viser » suffit et marche au
  clavier ; on pourra l'ajouter plus tard.
- La disposition sur téléphone : la grille défile comme celle des
  contraintes.
- Relancer le solveur à partir d'un calendrier corrigé (par exemple en fixant
  les matchs qu'on veut garder).
- Harmoniser l'onglet Contraintes avec cet encodage (« doit jouer » en coin
  noir plutôt qu'en J cyan) : à proposer à Vincent après coup.
