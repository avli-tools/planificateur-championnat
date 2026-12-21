"""Vidéo : comment le planificateur construit un calendrier (storyboard-algorithme.md).

Rendu et assemblage : sh video.sh, depuis docs/video (Docker et ffmpeg).
Les scènes se suivent dans l'ordre de leur numéro.
"""

import textwrap

from manim import (
    DOWN,
    LEFT,
    ORIGIN,
    RIGHT,
    UP,
    Arc,
    Circle,
    Create,
    FadeIn,
    FadeOut,
    Indicate,
    LaggedStart,
    Line,
    Polygon,
    Rectangle,
    RoundedRectangle,
    Scene,
    Square,
    Text,
    Transform,
    VGroup,
    Write,
    config,
    rate_functions,
)

config.background_color = "#05040a"

NOIR = "#05040a"
BLANC = "#f4f4f5"
GRIS = "#6b6b76"
GRIS_FONCE = "#2a2a33"
CYAN = "#5bc5f1"
JAUNE = "#ffe200"
ROUGE = "#ff5c5c"
VERT = "#5fd38d"
POLICE = "Noto Sans"

EQUIPES = "ABCDEF"
DATES = ["6/9", "20/9", "4/10", "18/10", "1/11", "15/11"]
JOURS = [0, 14, 28, 42, 56, 70]
PAIRES = [a + b for i, a in enumerate(EQUIPES) for b in EQUIPES[i + 1 :]]

# Un calendrier : la rencontre de chaque date, dans l'ordre des dates.
PREMIER = ["AC", "BE", "DF", "BD", "AF", "CE"]  # plus petit écart : 14 jours (D)
OBJECTIF_1 = ["AC", "BD", "AE", "BF", "CD", "EF"]  # 28 jours, écart idéal 177
OBJECTIF_2 = ["AC", "BD", "EF", "AD", "BE", "CF"]  # 28 jours, écart idéal 149


def texte(contenu, taille=30, couleur=BLANC, gras=False):
    return Text(
        contenu, font=POLICE, font_size=taille, color=couleur, weight="BOLD" if gras else "NORMAL"
    )


def lecture(contenu: str) -> float:
    """Le temps de lire un texte à l'écran, en secondes."""
    return max(2.0, len(contenu) / 14)


class Base(Scene):
    """Un titre en haut, une légende en bas, qui se remplace."""

    legende_actuelle = None

    def titre(self, contenu):
        t = texte(contenu, 40, CYAN, gras=True).to_edge(UP, buff=0.4)
        self.play(FadeIn(t, shift=DOWN * 0.2))
        return t

    def legende(self, contenu, attente=None):
        lignes = textwrap.wrap(contenu, 64)
        t = (
            VGroup(*[texte(li, 28) for li in lignes])
            .arrange(DOWN, buff=0.12)
            .to_edge(DOWN, buff=0.35)
        )
        if self.legende_actuelle is not None:
            self.play(FadeOut(self.legende_actuelle), FadeIn(t), run_time=0.6)
        else:
            self.play(FadeIn(t), run_time=0.6)
        self.legende_actuelle = t
        self.wait(attente if attente is not None else lecture(contenu))

    def vider(self):
        self.play(*[FadeOut(m) for m in self.mobjects], run_time=0.8)
        self.legende_actuelle = None


class Grille(VGroup):
    """La grille équipes × dates de l'onglet Calcul."""

    def __init__(self, n_dates=6, cote=0.75):
        super().__init__()
        self.cote = cote
        self.cases = {}
        self.lettres = {}
        lignes = VGroup()
        for i, e in enumerate(EQUIPES):
            for j in range(n_dates):
                c = Square(
                    cote, stroke_color=GRIS, stroke_width=1.5, fill_color=NOIR, fill_opacity=1
                )
                c.move_to(RIGHT * j * cote + DOWN * i * cote)
                self.cases[e, j] = c
                lignes.add(c)
        self.add(lignes)
        self.equipes = VGroup(
            *[texte(e, 26).next_to(self.cases[e, 0], LEFT, buff=0.25) for e in EQUIPES]
        )
        self.dates = VGroup()
        for j in range(n_dates):
            d = texte(DATES[j], 18, GRIS)
            if d.width > cote * 0.9:
                d.scale_to_fit_width(cote * 0.9)
            self.dates.add(d.next_to(self.cases["A", j], UP, buff=0.15))
        self.add(self.equipes, self.dates)
        self.n_dates = n_dates

    def lettre(self, e, j, couleur=JAUNE):
        t = texte("J", 24, NOIR, gras=True).move_to(self.cases[e, j])
        fond = Square(self.cote * 0.86, stroke_width=0, fill_color=couleur, fill_opacity=1).move_to(
            self.cases[e, j]
        )
        return VGroup(fond, t)

    def calendrier(self, rencontres, couleur=JAUNE):
        """Les cases J d'un calendrier (une rencontre par date)."""
        g = VGroup()
        for j, paire in enumerate(rencontres):
            for e in paire:
                g.add(self.lettre(e, j, couleur))
        return g


class Interrupteurs(VGroup):
    """Les 15 rencontres × 6 dates : un rond par rencontre et par date."""

    def __init__(self, ecart=0.36):
        super().__init__()
        self.ronds = {}
        for i, p in enumerate(PAIRES):
            for j in range(6):
                r = Circle(0.12, stroke_color=GRIS, stroke_width=2, fill_color=NOIR, fill_opacity=1)
                r.move_to(RIGHT * j * ecart * 1.6 + DOWN * i * ecart)
                self.ronds[p, j] = r
                self.add(r)
        self.noms = VGroup(
            *[
                texte(f"{p[0]}–{p[1]}", 17).next_to(self.ronds[p, 0], LEFT, buff=0.22)
                for p in PAIRES
            ]
        )
        self.dates = VGroup(
            *[
                texte(DATES[j], 15, GRIS).next_to(self.ronds["AB", j], UP, buff=0.18)
                for j in range(6)
            ]
        )
        self.add(self.noms, self.dates)

    def allumer(self, p, j, couleur=JAUNE):
        return self.ronds[p, j].animate.set_fill(couleur, 1).set_stroke(couleur)

    def eteindre(self, p, j):
        return self.ronds[p, j].animate.set_fill(NOIR, 1).set_stroke(GRIS)


# --- 1. Le problème -------------------------------------------------------------------


class S01Probleme(Base):
    def construct(self):
        t = texte("Comment le planificateur", 52, BLANC, gras=True)
        t2 = texte("construit un calendrier", 52, CYAN, gras=True).next_to(t, DOWN)
        self.play(Write(VGroup(t, t2)), run_time=2)
        self.wait(2)
        self.play(FadeOut(t), FadeOut(t2))

        self.titre("Le problème")
        g = Grille(n_dates=5, cote=0.85).move_to(ORIGIN + UP * 0.25)
        self.play(LaggedStart(*[FadeIn(e) for e in g.equipes], lag_ratio=0.1))
        self.play(LaggedStart(*[FadeIn(d) for d in g.dates], lag_ratio=0.1))
        self.play(Create(g[0]), run_time=1.5)
        self.legende("Une saison : des équipes, des dates, des règles. Il faut remplir la grille.")
        hasard = VGroup(
            *[
                g.lettre(e, j, GRIS)
                for e, j in [("A", 0), ("D", 0), ("B", 2), ("F", 1), ("C", 3), ("E", 4)]
            ]
        )
        self.play(LaggedStart(*[FadeIn(h) for h in hasard], lag_ratio=0.2))
        self.legende("À la main, on trouve un calendrier. Mais est-ce le meilleur ?")
        self.play(FadeOut(hasard))
        self.vider()


# --- 2. Lecture de la saison ----------------------------------------------------------


class S02Lecture(Base):
    def construct(self):
        self.titre("1. Lecture de la saison")
        noms = ["Saison", "Équipes", "Dates et lieux", "Contraintes", "Objectifs", "Calcul"]
        onglets = (
            VGroup(
                *[
                    VGroup(
                        RoundedRectangle(
                            corner_radius=0.1,
                            width=2.0,
                            height=0.6,
                            stroke_color=GRIS,
                            fill_color=GRIS_FONCE,
                            fill_opacity=1,
                        ),
                        texte(f"{i + 1}. {n}", 18),
                    )
                    for i, n in enumerate(noms)
                ]
            )
            .arrange(RIGHT, buff=0.12)
            .shift(UP * 1.6)
        )
        for o in onglets:
            o[1].move_to(o[0])
        self.play(LaggedStart(*[FadeIn(o) for o in onglets], lag_ratio=0.1))
        erreur = texte("Matchs par équipe manquant", 24, ROUGE).next_to(
            onglets[0], DOWN, buff=0.3, aligned_edge=LEFT
        )
        self.play(onglets[0][0].animate.set_stroke(ROUGE, 3), FadeIn(erreur))
        self.legende("Le moteur vérifie d'abord que la saison est complète et cohérente.")
        self.play(onglets[0][0].animate.set_stroke(GRIS, 1), FadeOut(erreur))

        fiche = RoundedRectangle(
            corner_radius=0.15,
            width=8.0,
            height=3.4,
            stroke_color=CYAN,
            fill_color=GRIS_FONCE,
            fill_opacity=1,
        ).shift(DOWN * 0.7)
        lignes = (
            VGroup(
                texte("Saison", 30, CYAN, gras=True),
                texte("6 équipes, 2 matchs chacune", 26),
                texte("5 dates, 1 match par date", 26),
                texte("C indisponible le 20/9 ; jamais A contre B", 26),
                texte("Objectifs : espacer, puis régulariser", 26),
            )
            .arrange(DOWN, aligned_edge=LEFT, buff=0.18)
            .move_to(fiche)
        )
        self.play(FadeIn(fiche, shift=DOWN * 0.3))
        self.play(LaggedStart(*[FadeIn(li) for li in lignes], lag_ratio=0.2))
        self.legende("La page envoie la saison au moteur, qui tourne dans le navigateur.")
        self.vider()


# --- 3. Vérifications rapides ----------------------------------------------------------


class S03Verifications(Base):
    def construct(self):
        self.titre("2. Vérifications rapides")
        socle = Polygon(
            [-0.4, -1.6, 0],
            [0.4, -1.6, 0],
            [0, -0.6, 0],
            color=GRIS,
            fill_color=GRIS,
            fill_opacity=1,
        )
        fleau = Line(LEFT * 4.2, RIGHT * 4.2, color=BLANC, stroke_width=6).shift(DOWN * 0.6)
        gauche = VGroup(
            texte("6 équipes × 2 matchs", 30), texte("= 12 places = 6 matchs", 30, JAUNE)
        ).arrange(DOWN, buff=0.12)
        droite = VGroup(texte("5 dates × 1 match", 30), texte("= 5 matchs", 30, CYAN)).arrange(
            DOWN, buff=0.12
        )
        gauche.next_to(fleau.get_start(), UP, buff=0.3)
        droite.next_to(fleau.get_end(), UP, buff=0.3)
        balance = VGroup(fleau, gauche, droite)
        self.play(FadeIn(socle), Create(fleau))
        self.play(FadeIn(gauche), FadeIn(droite))
        self.legende(
            "Avant tout calcul, on compte : les places à jouer, et ce que les dates offrent."
        )
        self.play(balance.animate.rotate(0.12, about_point=fleau.get_center()), run_time=1.2)
        manque = texte("Il manque une place de match.", 28, ROUGE).shift(UP * 2.2)
        self.play(FadeIn(manque))
        self.wait(2)
        droite2 = VGroup(texte("6 dates × 1 match", 30), texte("= 6 matchs", 30, CYAN)).arrange(
            DOWN, buff=0.12
        )
        droite2.rotate(0.12).move_to(droite)
        self.play(FadeOut(manque), Transform(droite, droite2))
        self.legende("On ajoute une date, le 15 novembre : la balance s'équilibre.", attente=1)
        self.play(balance.animate.rotate(-0.12, about_point=fleau.get_center()), run_time=1.2)
        self.wait(1.5)
        self.legende(
            "D'autres comptes du même genre : assez d'équipes disponibles chaque soir, pas trop de matchs d'affilée."
        )
        self.legende(
            "Ils attrapent les impossibilités évidentes en une fraction de seconde. Ils ne prouvent pas que tout ira bien."
        )
        self.vider()


# --- 4. Le modèle -------------------------------------------------------------------------


class S04Modele(Base):
    def construct(self):
        self.titre("3. Le modèle : des interrupteurs")
        inter = Interrupteurs().scale_to_fit_height(4.9).to_edge(LEFT, buff=0.9).set_y(-0.2)
        grille = Grille(cote=0.65).to_edge(RIGHT, buff=0.9).set_y(0.3)
        self.play(FadeIn(inter.noms), FadeIn(inter.dates))
        self.play(
            LaggedStart(*[Create(r) for r in inter.ronds.values()], lag_ratio=0.005), run_time=2
        )
        self.legende("15 rencontres possibles × 6 dates = 90 interrupteurs.")
        self.legende("Chaque interrupteur dit : cette rencontre se joue à cette date, oui ou non.")
        self.play(FadeIn(grille))
        self.play(inter.allumer("CE", 0))
        lien = VGroup(grille.lettre("C", 0), grille.lettre("E", 0))
        self.play(Indicate(inter.noms[PAIRES.index("CE")], color=JAUNE), FadeIn(lien))
        self.legende("C–E allumé le 6 septembre : C et E jouent ce soir-là.")
        self.legende(
            "90 interrupteurs : 2 puissance 90 combinaisons, plus d'un milliard de milliards de milliards."
        )
        self.legende(
            "Une vraie saison en a des centaines. On ne peut pas toutes les essayer : il faut des règles."
        )
        self.vider()


# --- 5. Les règles obligatoires --------------------------------------------------------


class S05Regles(Base):
    def construct(self):
        self.titre("4. Les règles obligatoires")
        inter = Interrupteurs().scale_to_fit_height(4.9).to_edge(LEFT, buff=0.9).set_y(-0.2)
        self.add(inter)
        regles = [
            "Chaque date a son nombre de matchs : ici, 1.",
            "Chaque équipe joue 2 matchs.",
            "Une rencontre se joue au plus une fois.",
            "C ne peut pas le 20 septembre.",
            "A ne joue jamais B.",
            "Au plus 2 matchs en 31 jours.",
        ]
        liste = VGroup(*[texte(f"{i + 1}. {r}", 22) for i, r in enumerate(regles)])
        liste.arrange(DOWN, aligned_edge=LEFT, buff=0.32).to_edge(RIGHT, buff=0.6).shift(UP * 0.3)

        # 1. une colonne = 1 match
        self.play(FadeIn(liste[0]))
        compteurs = VGroup(
            *[texte("= 1", 15, CYAN).next_to(inter.dates[j], UP, buff=0.08) for j in range(6)]
        )
        self.play(LaggedStart(*[FadeIn(c) for c in compteurs], lag_ratio=0.1))
        self.wait(1.5)
        # 2. chaque équipe 2 matchs
        self.play(FadeIn(liste[1]))
        lignes_a = [inter.noms[PAIRES.index(p)] for p in PAIRES if "A" in p]
        self.play(*[Indicate(n, color=CYAN) for n in lignes_a])
        self.wait(1)
        # 3. une rencontre au plus une fois
        self.play(FadeIn(liste[2]))
        bornes = VGroup(
            *[texte("≤ 1", 14, CYAN).next_to(inter.ronds[p, 5], RIGHT, buff=0.15) for p in PAIRES]
        )
        self.play(LaggedStart(*[FadeIn(b) for b in bornes], lag_ratio=0.03))
        self.wait(1)
        # 4. C indisponible le 20/9
        self.play(FadeIn(liste[3]))
        self.play(
            *[
                inter.ronds[p, 1].animate.set_fill(GRIS_FONCE, 1).set_stroke(GRIS_FONCE)
                for p in PAIRES
                if "C" in p
            ]
        )
        self.wait(1.5)
        # 5. jamais A–B
        self.play(FadeIn(liste[4]))
        self.play(
            *[
                inter.ronds["AB", j].animate.set_fill(GRIS_FONCE, 1).set_stroke(GRIS_FONCE)
                for j in range(6)
            ],
            inter.noms[0].animate.set_color(GRIS),
        )
        self.wait(1.5)
        # 6. fenêtre glissante
        self.play(FadeIn(liste[5]))
        haut = inter.dates.get_top()[1] + 0.1
        bas = inter.ronds["EF", 0].get_bottom()[1] - 0.1
        pas = inter.ronds["AB", 1].get_center()[0] - inter.ronds["AB", 0].get_center()[0]
        fenetre = Rectangle(width=pas * 2.2, height=haut - bas, stroke_color=JAUNE, stroke_width=3)
        fenetre.move_to([inter.ronds["AB", 0].get_center()[0] + pas * 0.6, (haut + bas) / 2, 0])
        self.play(Create(fenetre))
        self.play(
            fenetre.animate.shift(RIGHT * pas * 3.8), run_time=3, rate_func=rate_functions.linear
        )
        self.play(FadeOut(fenetre))

        self.legende(
            "Avec une équipe aide, d'autres interrupteurs disent qui aide chaque soir, avec leurs propres règles."
        )
        self.legende(
            "Le solveur, HiGHS, cherche des interrupteurs qui respectent toutes ces règles à la fois."
        )
        self.vider()


# --- 6. Un premier calendrier --------------------------------------------------------


class S06Premier(Base):
    def construct(self):
        self.titre("5. Un premier calendrier")
        inter = Interrupteurs().scale_to_fit_height(4.9).to_edge(LEFT, buff=0.9).set_y(-0.2)
        grille = Grille(cote=0.7).to_edge(RIGHT, buff=0.9).set_y(0.0)
        self.add(inter, grille)
        essais = [
            ["AD", "BF", "CE", "AE", "BC", "DF"],
            ["AF", "CD", "BE", "AC", "DF", "BE"],
            ["BC", "AE", "DF", "AC", "BF", "DE"],
        ]
        for essai in essais:
            self.play(*[inter.allumer(p, j, GRIS) for j, p in enumerate(essai)], run_time=0.35)
            self.play(*[inter.eteindre(p, j) for j, p in enumerate(essai)], run_time=0.25)
        self.play(*[inter.allumer(p, j) for j, p in enumerate(PREMIER)])
        cal = grille.calendrier(PREMIER)
        self.play(LaggedStart(*[FadeIn(c) for c in cal], lag_ratio=0.08))
        self.legende("Un calendrier qui respecte toutes les règles. Mais est-il bon ?")
        cadre = VGroup(*[grille.cases["D", j].copy().set_fill(opacity=0) for j in (2, 3)])
        self.add(cadre)
        self.play(*[c.animate.set_stroke(ROUGE, 5) for c in cadre])
        note = texte("D : 14 jours entre deux matchs", 26, ROUGE).next_to(grille, UP, buff=0.3)
        self.play(FadeIn(note))
        self.legende(
            "D joue le 4 et le 18 octobre : deux semaines seulement entre ses deux matchs."
        )
        self.vider()


# --- 7. Les objectifs ---------------------------------------------------------------------


def cadenas(couleur=VERT):
    corps = RoundedRectangle(
        corner_radius=0.05,
        width=0.36,
        height=0.3,
        color=couleur,
        fill_color=couleur,
        fill_opacity=1,
    )
    anse = Arc(radius=0.13, start_angle=0, angle=3.1416, color=couleur, stroke_width=5).next_to(
        corps, UP, buff=0
    )
    return VGroup(corps, anse)


class Jauge(VGroup):
    def __init__(self, nom, maximum, valeur, unite="jours", largeur=4.5):
        super().__init__()
        self.maximum, self.largeur, self.unite = maximum, largeur, unite
        self.nom = texte(nom, 22)
        self.fond = Rectangle(
            width=largeur, height=0.3, stroke_color=GRIS, fill_color=GRIS_FONCE, fill_opacity=1
        )
        self.fond.next_to(self.nom, DOWN, aligned_edge=LEFT, buff=0.15)
        self.barre = self._barre(valeur)
        self.valeur = self._valeur(valeur)
        self.add(self.nom, self.fond, self.barre, self.valeur)

    def _barre(self, v):
        w = max(0.02, self.largeur * v / self.maximum)
        return (
            Rectangle(width=w, height=0.3, stroke_width=0, fill_color=CYAN, fill_opacity=1)
            .align_to(self.fond, LEFT)
            .align_to(self.fond, UP)
        )

    def _valeur(self, v):
        return texte(f"{v} {self.unite}", 22, CYAN).next_to(self.fond, RIGHT, buff=0.2)

    def aller(self, v):
        return [Transform(self.barre, self._barre(v)), Transform(self.valeur, self._valeur(v))]


class S07Objectifs(Base):
    def construct(self):
        self.titre("6. Les objectifs, un par un")
        grille = Grille(cote=0.68).to_edge(LEFT, buff=1.2).set_y(0.2)
        cal = grille.calendrier(PREMIER)
        self.add(grille, cal)
        o1 = Jauge("1. Espacer les matchs : le plus petit écart", 70, 14)
        o2 = Jauge("2. Répartir régulièrement : écart à l'idéal", 220, 177)
        VGroup(o1, o2).arrange(DOWN, aligned_edge=LEFT, buff=0.7).to_edge(RIGHT, buff=1.2).shift(
            UP * 0.4
        )
        self.play(FadeIn(o1))
        self.legende(
            "Objectif 1 : que le plus petit écart entre deux matchs d'une équipe soit le plus grand possible."
        )
        nouveau = grille.calendrier(OBJECTIF_1)
        self.play(Transform(cal, nouveau), *o1.aller(28), run_time=2)
        certain = texte("Certain d'être le meilleur", 20, VERT).next_to(
            o1, DOWN, aligned_edge=LEFT, buff=0.15
        )
        verrou = cadenas().next_to(o1.valeur, RIGHT, buff=0.25)
        self.play(FadeIn(certain), FadeIn(verrou))
        self.legende(
            "28 jours, et le solveur prouve qu'on ne peut pas faire mieux. Cet objectif est figé."
        )
        self.play(FadeOut(certain))
        self.play(FadeIn(o2))
        self.legende(
            "Objectif 2 : rapprocher les matchs de chaque équipe d'une répartition régulière sur la saison."
        )
        dernier = grille.calendrier(OBJECTIF_2)
        self.play(Transform(cal, dernier), *o2.aller(149), run_time=2)
        verrou2 = cadenas().next_to(o2.valeur, RIGHT, buff=0.25)
        self.play(FadeIn(verrou2), Indicate(o1.valeur, color=VERT))
        self.legende(
            "De 177 à 149 jours d'écart à l'idéal, sans toucher aux 28 jours de l'objectif 1."
        )
        self.vider()

        self.titre("Un entonnoir")
        etages = [
            "Tous les calendriers qui respectent les règles",
            "... avec 28 jours au moins (objectif 1 figé)",
            "... et l'écart à l'idéal le plus petit (objectif 2)",
        ]
        largeurs = [11, 9, 7]
        barres = VGroup()
        for _i, (e, w) in enumerate(zip(etages, largeurs, strict=False)):
            r = Rectangle(
                width=w, height=0.9, stroke_color=CYAN, fill_color=GRIS_FONCE, fill_opacity=1
            )
            t = texte(e, 26).move_to(r)
            if t.width > w - 0.3:
                t.scale_to_fit_width(w - 0.3)
            barres.add(VGroup(r, t))
        barres.arrange(DOWN, buff=0.3).shift(UP * 0.2)
        self.play(
            LaggedStart(*[FadeIn(b, shift=DOWN * 0.2) for b in barres], lag_ratio=0.6), run_time=3
        )
        self.legende("Chaque objectif resserre l'ensemble des calendriers encore permis.")
        self.legende(
            "L'ordre compte : le premier objectif passe avant tous les autres. Vous le choisissez dans l'onglet Objectifs."
        )
        self.vider()


# --- 8. Le temps ------------------------------------------------------------------------


class S08Temps(Base):
    def construct(self):
        self.titre("7. Le temps")
        largeur = 5.5
        lignes = VGroup()
        barres = []
        for _i, nom in enumerate(["Objectif 1", "Objectif 2"]):
            n = texte(nom, 30)
            fond = Rectangle(
                width=largeur, height=0.6, stroke_color=GRIS, fill_color=GRIS_FONCE, fill_opacity=1
            )
            ligne = VGroup(n, fond).arrange(RIGHT, buff=0.4)
            lignes.add(ligne)
            barres.append(fond)
        lignes.arrange(DOWN, aligned_edge=LEFT, buff=0.8).shift(UP * 0.5 + LEFT * 1.5)
        self.play(FadeIn(lignes))
        self.legende("Chaque objectif reçoit sa part du temps de calcul.")
        b1 = (
            Rectangle(width=0.02, height=0.6, stroke_width=0, fill_color=CYAN, fill_opacity=1)
            .align_to(barres[0], LEFT)
            .align_to(barres[0], UP)
        )
        self.add(b1)
        b1_fin = (
            Rectangle(
                width=largeur * 0.3, height=0.6, stroke_width=0, fill_color=CYAN, fill_opacity=1
            )
            .align_to(barres[0], LEFT)
            .align_to(barres[0], UP)
        )
        self.play(Transform(b1, b1_fin), run_time=1.5, rate_func=rate_functions.linear)
        prouve = texte("prouvé", 28, VERT).next_to(barres[0], RIGHT, buff=0.3)
        self.play(FadeIn(prouve))
        reste = (
            Rectangle(
                width=largeur * 0.7, height=0.6, stroke_width=0, fill_color=JAUNE, fill_opacity=0.6
            )
            .align_to(barres[0], RIGHT)
            .align_to(barres[0], UP)
        )
        self.play(FadeIn(reste))
        self.legende(
            "Le solveur prouve vite le meilleur : le temps restant passe à l'objectif suivant.",
            attente=1,
        )
        bonus = Rectangle(
            width=largeur * 0.7, height=0.6, stroke_color=JAUNE, fill_color=JAUNE, fill_opacity=0.6
        ).next_to(barres[1], RIGHT, buff=0)
        self.play(Transform(reste, bonus), run_time=1.5)
        self.wait(2)
        self.legende(
            "Si le temps s'épuise avant la preuve, on garde le meilleur calendrier trouvé, sans la mention « certain »."
        )
        self.vider()


# --- 9. La vérification indépendante -------------------------------------------------


class S09Verification(Base):
    def construct(self):
        self.titre("8. La vérification indépendante")
        lignes = VGroup(
            *[texte(f"{DATES[j]}    {p[0]} – {p[1]}", 24) for j, p in enumerate(OBJECTIF_2)]
        )
        lignes.arrange(DOWN, aligned_edge=LEFT, buff=0.15)
        feuille = RoundedRectangle(
            corner_radius=0.12,
            width=3.2,
            height=3.6,
            stroke_color=JAUNE,
            fill_color=GRIS_FONCE,
            fill_opacity=1,
        )
        cal = VGroup(feuille, lignes.move_to(feuille)).to_edge(LEFT, buff=1.2)
        self.play(FadeIn(cal))
        boite = RoundedRectangle(
            corner_radius=0.15,
            width=6.2,
            height=4.4,
            stroke_color=CYAN,
            fill_color=NOIR,
            fill_opacity=1,
        ).to_edge(RIGHT, buff=0.8)
        nom = texte("Le vérificateur", 26, CYAN, gras=True).next_to(boite, UP, buff=0.15)
        self.play(Create(boite), FadeIn(nom))
        self.legende(
            "Un autre programme relit le calendrier seul. Il n'a jamais vu les interrupteurs."
        )
        controles = [
            "1 match par date",
            "2 matchs par équipe",
            "Chaque rencontre une fois au plus",
            "C ne joue pas le 20/9",
            "A ne joue jamais B",
            "Au plus 2 matchs en 31 jours",
        ]
        coches = VGroup(*[texte(f"✓  {c}", 22, VERT) for c in controles]).arrange(
            DOWN, aligned_edge=LEFT, buff=0.16
        )
        coches.move_to(boite).shift(UP * 0.5)
        self.play(cal.animate.shift(RIGHT * 0.6), run_time=0.8)
        self.play(LaggedStart(*[FadeIn(c) for c in coches], lag_ratio=0.35), run_time=3)
        valeurs = (
            VGroup(
                texte("Plus petit écart : 28 jours", 22, BLANC),
                texte("Écart à l'idéal : 149 jours", 22, BLANC),
            )
            .arrange(DOWN, aligned_edge=LEFT, buff=0.12)
            .next_to(coches, DOWN, aligned_edge=LEFT, buff=0.3)
        )
        self.play(FadeIn(valeurs))
        self.legende(
            "Chaque règle et chaque valeur sont recalculées à partir des dates et des équipes."
        )
        self.legende("Les valeurs affichées dans la page sont les siennes, pas celles du solveur.")
        self.vider()


# --- 10. Ce que voit la page ---------------------------------------------------------


class S10Page(Base):
    def construct(self):
        self.titre("9. Ce que voit la page")
        grille = Grille(cote=0.6).shift(LEFT * 3.4 + UP * 0.1)
        self.add(grille)
        etat = texte("Meilleur calendrier trouvé, affiché à 14 h 32", 22).next_to(
            grille, UP, buff=0.45
        )
        self.play(FadeIn(etat))
        cal = grille.calendrier(PREMIER)
        self.play(FadeIn(cal, run_time=0.6))
        self.legende(
            "Pendant le calcul, la page montre le meilleur calendrier trouvé, au plus toutes les cinq secondes.",
            attente=1.5,
        )
        for suivant, heure in [(OBJECTIF_1, "14 h 33"), (OBJECTIF_2, "14 h 35")]:
            nouveau = grille.calendrier(suivant)
            nouvel_etat = texte(f"Meilleur calendrier trouvé, affiché à {heure}", 22).move_to(etat)
            self.play(
                FadeOut(cal, run_time=0.3),
                FadeIn(nouveau, run_time=0.6),
                Transform(etat, nouvel_etat),
            )
            cal = nouveau
            self.wait(1.5)
        boutons = (
            VGroup(
                *[
                    VGroup(
                        RoundedRectangle(
                            corner_radius=0.1,
                            width=4.6,
                            height=0.8,
                            stroke_color=CYAN,
                            fill_color=GRIS_FONCE,
                            fill_opacity=1,
                        ),
                        texte(t, 24),
                    )
                    for t in [
                        "Télécharger le CSV (tableur)",
                        "Télécharger le Markdown",
                        "Corriger à la main",
                    ]
                ]
            )
            .arrange(DOWN, buff=0.35)
            .to_edge(RIGHT, buff=0.7)
            .set_y(0.1)
        )
        for b in boutons:
            b[1].move_to(b[0])
        self.play(LaggedStart(*[FadeIn(b) for b in boutons], lag_ratio=0.3))
        self.legende(
            "À la fin, vous le téléchargez, ou vous le corrigez à la main : chaque correction est revérifiée."
        )
        self.vider()


# --- 11. Les matchs à trois ----------------------------------------------------------


class S11Trois(Base):
    def construct(self):
        self.titre("Variante : les matchs à trois")
        paires = VGroup(*[texte(f"{p[0]}–{p[1]}", 26) for p in PAIRES]).arrange_in_grid(
            rows=5, buff=(0.45, 0.25)
        )
        paires.shift(LEFT * 4.0 + DOWN * 0.2)
        trios = [
            a + b + c
            for i, a in enumerate(EQUIPES)
            for j, b in enumerate(EQUIPES[i + 1 :], i + 1)
            for c in EQUIPES[j + 1 :]
        ]
        grille_trios = VGroup(
            *[texte(f"{t[0]}–{t[1]}–{t[2]}", 26, JAUNE) for t in trios]
        ).arrange_in_grid(rows=5, buff=(0.4, 0.25))
        grille_trios.shift(RIGHT * 2.6 + DOWN * 0.2)
        e1 = texte("15 paires", 30, BLANC).next_to(paires, UP, buff=0.3)
        e2 = texte("20 trios", 30, JAUNE).next_to(grille_trios, UP, buff=0.3)
        self.play(FadeIn(paires), FadeIn(e1))
        self.play(FadeIn(grille_trios), FadeIn(e2))
        self.legende("Pour les Poussins : un interrupteur par trio au lieu d'une paire.")
        self.legende("Mêmes étapes, et un objectif de plus : varier les adversaires.")
        fin = texte("Planificateur de championnat — AVLI", 30, CYAN, gras=True)
        self.vider()
        self.play(FadeIn(fin))
        self.wait(2.5)
        self.play(FadeOut(fin))
