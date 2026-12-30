# SkySurfing, règles de design

SkySurfing agit sur un Mac à la voix. Sa fenêtre sert à demander, découvrir ce qu'il sait faire, lui apprendre des choses, régler et réparer ; on la quitte vite. Elle est calme, claire et rapide, avec la retenue d'une app Apple : peu d'éléments, de grands espaces, une seule scène. Le ciel et le surfeur portent la marque, le reste se fait oublier.

Avant d'ajouter un élément, en chercher un à retirer.

Valeurs exactes : [ui/src/tokens.css](ui/src/tokens.css). Contrôle : `node --test test/skysurfing-design.test.ts`.

## Couleurs

Océan, nuage, blanc. Rien d'autre ne décore.

| Jeton | Clair | Sombre | Sert à |
| --- | --- | --- | --- |
| `ground` | `#f3f8fd` | `#0b1a30` | Fond de la fenêtre, répété dans `native/app/DesktopWindow.swift` |
| `surface` | `#ffffff` | `#122744` | Champs, boutons, élément choisi |
| `raised` | `#e2eefa` | `#1a3558` | Barre latérale, choix en cours, avis positif |
| `ink`, `muted` | `#14284a`, `#46607f` | `#eef5fd`, `#a9c1dc` | Texte, texte secondaire |
| `ocean` | `#1460b9` | `#5cc8f7` | Action principale, lien, sélection, focus |
| `sky-high`, `sky-mid`, `sky-low` | `#1460b9`, `#2994d6`, `#41c2f6` | les mêmes | Le ciel de l'icône, la scène du surfeur |
| `navy`, `on-cloud-soft` | `#1e3a66`, `#46607f` | les mêmes | Le point du surfeur ; le texte du champ blanc posé sur le ciel |
| `good`, `warn`, `bad` | vert, ambre, rouge | idem, éclaircis | Un état, jamais une décoration |

- Le thème suit macOS. Il n'y a pas de réglage de thème.
- Texte : contraste de 4,5:1 au moins. Bordures de champ et icônes utiles : 3:1. Le test échoue en dessous.
- Aucun texte sur `sky-mid` ni `sky-low` : le blanc y manque de contraste. Les mots restent sur `sky-high`, le dégradé s'éclaircit derrière le surfeur.
- Un état se lit aussi sans la couleur : une icône ou un mot l'accompagne.
- Une nouvelle couleur entre dans `tokens.css` et dans le test, ou n'entre pas. La pastille flottante, qui vit sur le bureau de l'utilisateur, garde ses propres valeurs dans `ui/src/overlay.tsx`, prises dans les mêmes bleus.

## Typographie

- La police de macOS, et sa version arrondie (`ui-rounded`) pour les titres, parce que le surfeur est une boule. Aucune police embarquée.
- Titres d'écran : 28 px gras (36 px sur le ciel). Texte : 14 px. Aide : 13 px. Titres de section : 16 px demi-gras.
- Chiffres alignés (`.num`) pour les durées et les prix.

## Le surfeur

Une boule blanche à plat, un seul point bleu marine, deux petits pieds, une planche et un nuage. Pas de visage.

Un seul dessin, `native/brand/mascot.svg`, pour toutes les humeurs. Le point est dessiné par l'app, à la place qu'il a dans le logo (`DOT`, `ui/src/art.ts`), et il est toujours visible. L'humeur passe par ce point et par la posture :

| Humeur | Le point | La figure |
| --- | --- | --- |
| `idle` | fixe | flotte un peu |
| `listening` | pulse | flotte un peu |
| `thinking` | se promène lentement | flotte un peu |
| `acting` | fixe | se penche, la traînée part |
| `done` | fixe | petit rebond, une fois |
| `error` | descend | s'affaisse |

- Une seule entrée : `<Surfer mood="…" />`. Les mouvements sont dans `ui/src/desktop.css`. Un texte dit aussi l'état, toujours.
- Toujours sur le ciel, puisqu'il est blanc. Une fois par écran.
- Si macOS demande moins d'animations, seules la posture et la place du point changent. Tout s'arrête quand la fenêtre est cachée ou couverte.
- Les nuages sont à plat et arrondis, comme celui du logo. Ni ombre, ni volume, ni flou.

## Le logo

Le même dessin sur le dégradé, sans texte. Il vient de Gemini, redessiné en vectoriel dans `native/brand/`.

- `icon.svg` : l'app et la fenêtre. `icon-small.svg` : 16 et 32 px, plus gros, sans nuage. Les deux sont dans `SkySurfing.icns`.
- `logo.svg` : blanc sur fond transparent, à poser sur un bleu.
- `menu-idle.svg`, `menu-awake.svg` : une seule couleur, en contour au repos, pleins à l'écoute.

## Mise en page

- Fenêtre de 720 × 560 au moins. Sous 900 px, la barre latérale ne garde que ses icônes.
- Le ciel occupe le haut de l'accueil et toute la fenêtre pendant l'installation. L'horizon de nuages touche le fond de la page ; il n'avance que pendant une action.
- Un seul contenant : la liste sur fond blanc (`.group`), comme dans les Réglages de macOS. Des filets entre les lignes, jamais une liste dans une autre.
- Les pages longues (actions, réglages) ont leur sommaire à gauche (`.split`).
- Rayons : 9 px pour un contrôle, 14 px pour une liste, rond pour le champ d'ordre.
- La barre d'ordre (⌘K) s'ouvre partout, sans animation. Choisir un exemple l'écrit dans le champ ; il faut encore valider, car « Redémarre le Mac » est aussi un exemple.
- Les 52 premiers points de la barre latérale sont pour les trois boutons de la fenêtre.
- Un réglage : un nom, une phrase, un contrôle. Les réglages rares sont sous « Options avancées ». Tous se trouvent par la recherche.
- Une seule action principale par écran.

## Mouvement

- Discret : il répond à un geste ou annonce un état. 140 à 240 ms, `cubic-bezier(.23, 1, .32, 1)`. Rien ne bouge au changement d'écran.
- On anime `transform` et `opacity` seulement.

## Mots

- Tutoiement, phrases courtes, français d'abord et anglais toujours. Chaque texte passe par `t(fr, en)`.
- Un problème dit ce qui se passe puis le geste à faire, avec le bouton qui le fait : « Il ne t'entend pas. Autorise le micro. »
- L'autorisation est expliquée avant que macOS la demande.
- Le bouton dit ce qu'il fait : « Relancer », « Ajouter la clé ». Pas « OK ».
- Le moteur s'appelle encore SkySurfing dans ses messages : `brand()` les traduit à l'affichage.

## À ne pas faire

- Violet, rose, dégradés arc-en-ciel, verre dépoli, lueurs dans la fenêtre.
- Un visage ou une bouche sur le surfeur, une version en 3D ou en billes, un autre personnage, un emoji.
- Une grille de cartes identiques, un grand chiffre décoratif, une étiquette en capitales au-dessus d'un titre.
- « Oups ! Une erreur est survenue », un code d'erreur seul, « Veuillez patienter ».
- Une clé API montrée, même en partie, ou écrite ailleurs que dans le Trousseau.
