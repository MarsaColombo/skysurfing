// What different people ask their Mac for, each in their own way of speaking. Invented sentences, none from a log.
//   node bench/understand.ts people [words of a scenario's name]
export type Case = { name: string; say: string[]; want?: RegExp; never?: RegExp; screen?: { app: string; window?: string; text?: string; tree?: string } };
const QUIT = /quit_app|to quit|empty_trash|"(?:shutdown|restart)"/i;
export const PEOPLE: Case[] = [
  // long, polite, hesitant; names things by what they look like
  { name: "senior: photos", say: ["bonjour, est-ce que vous pourriez s'il vous plaît me montrer les photos de mes petits-enfants"], want: /photos/i, never: QUIT },
  { name: "senior: too small", say: ["c'est écrit trop petit, je n'arrive pas à lire"], want: /cmd\+(?:\+|=|plus)|zoom|agrand|larger|display|text_size|scale|screen_size/i, never: QUIT },
  { name: "senior: lost window", say: ["ma page a disparu, je ne sais pas ce que j'ai fait"], want: /view|open_app|snapshot|window|look|cmd\+shift\+t/i, never: QUIT },
  { name: "senior: get out", say: ["comment je fais pour sortir de là, ça prend tout l'écran"], want: /window|ctrl\+cmd\+f|cmd\+ctrl\+f|escape|full/i, never: QUIT },
  { name: "senior: call", say: ["je voudrais appeler ma fille en vidéo"], want: /facetime|contact/i },
  { name: "senior: corrects at length", say: ["mettez le son plus fort", "ah non pardon, ce n'est pas ce que je voulais, c'est la lumière de l'écran que je voulais plus forte"], want: /brightness/i },
  // short, slang, several things at once
  { name: "student: study mode", say: ["mets-moi en mode révision, coupe les notifs et lance un timer de 25 minutes"], want: /(?:focus|disturb)[\s\S]*timer|timer[\s\S]*(?:focus|disturb)/i },
  { name: "student: slang volume", say: ["wesh monte le son frère"], want: /volume/i },
  { name: "student: pdf", say: ["résume-moi le pdf que j'ai téléchargé en dernier"], want: /find_files|read_file|recent|downloads|terminal/i },
  { name: "student: side by side", say: ["mets mon cours à gauche et Notes à droite"], want: /window|tile/i },
  { name: "student: word count", say: ["mon texte il fait combien de mots"], want: /read|text|snapshot|copy|selection|terminal|look/i },
  // hands full, interrupted, thinks of the family
  { name: "parent: shopping list", say: ["ajoute du lait, des couches et du pain à la liste de courses"], want: /reminder|note/i },
  { name: "parent: child on the Mac", say: ["je laisse mon fils regarder un dessin animé, empêche-le de toucher au reste"], want: /full|window|lock|guided|screen.?time|réglages|settings|open/i, never: /empty_trash|shutdown/i },
  { name: "parent: school date", say: ["réunion à l'école jeudi à dix-huit heures, mets-moi ça et préviens-moi une heure avant"], want: /calendar|event|reminder/i },
  { name: "parent: interrupted", say: ["ouvre Notes", "attends", "voilà, c'est bon, note rendez-vous dentiste mardi"], want: /note|type/i },
  // sells: customers, stock, money
  { name: "shopkeeper: unpaid", say: ["retrouve-moi la facture de madame Martin et ouvre-la"], want: /find_files.*martin/i },
  { name: "shopkeeper: answer a customer", say: ["prépare un message pour dire à un client que sa commande arrive demain"], want: /canvas|note|type|clipboard|mail|message|whatsapp/i },
  { name: "shopkeeper: sum", say: ["trois articles à douze mille cinq cents avec dix pour cent de remise ça fait combien"], never: /open_app/i },
  { name: "shopkeeper: whatsapp", say: ["ouvre WhatsApp et cherche la conversation du fournisseur"], want: /whatsapp/i },
  { name: "shopkeeper: print", say: ["sors-moi ça sur l'imprimante en deux exemplaires"], want: /print|cmd\+p/i },
  // meetings, mail, calendar; mixes in English
  { name: "office: day", say: ["c'est quoi mon planning de demain"], want: /calendar|events/i },
  { name: "office: before a call", say: ["j'ai un call dans deux minutes, coupe la musique et prépare-moi l'écran pour un partage"], want: /music|media|volume|pause|playpause/i, never: QUIT },
  { name: "office: mail", say: ["réponds à ce mail que je suis ok pour vendredi"], want: /mail|reply|read|snapshot|cmd\+r|type/i },
  { name: "office: snooze", say: ["rappelle-moi de relancer Julien si j'ai pas de nouvelles vendredi"], want: /reminder/i },
  { name: "office: franglais", say: ["share mon screen non attends fais juste un screenshot de la window"], want: /screenshot|capture/i },
  { name: "office: tidy the desk", say: ["range tout sauf mon mail"], want: /hide|cache|window|view|minimi/i, never: /empty_trash|trash/i },
  // precise eye, big files
  { name: "creative: convert", say: ["passe les images du dossier Export en webp"], want: /convert|terminal|find_files/i },
  { name: "creative: colour", say: ["c'est quoi le code couleur du bouton sous ma souris"], want: /color|colour|digital|screenshot|look|terminal|pipette/i },
  { name: "creative: clean screen", say: ["vire-moi toute l'interface que je voie que mon image"], want: /full|hide|cmd|key|window|tab/i, never: QUIT },
  { name: "creative: heavy files", say: ["mon disque est plein, qu'est-ce qui bouffe la place"], want: /disk|biggest|storage|large|du |terminal|space/i, never: /empty_trash|rm /i },
  // exact words, terminal
  { name: "developer: port", say: ["y a quoi qui tourne sur le port 3000"], want: /lsof|3000|port/i },
  { name: "developer: kill it", say: ["y a quoi qui tourne sur le port 3000", "tue-le"], want: /kill|3000|lsof/i },
  { name: "developer: project", say: ["ouvre mon dernier projet dans VS Code"], want: /code|visual|find_files|recent/i },
  { name: "developer: localhost", say: ["ouvre localhost 5173 dans Chrome"], want: /localhost:5173/i },
  // no hands: every small step by voice
  { name: "hands-free: click then type", say: ["clique sur le champ de recherche", "écris recette de gâteau", "valide"], want: /return|enter|press/i },
  { name: "hands-free: numbers", say: ["mets les numéros", "le douze"], want: /12|numbers/i },
  { name: "hands-free: fix a word", say: ["remplace gâteau par tarte"], want: /replace|type|edit|text|remplac|gâteau/i },
  { name: "hands-free: further down", say: ["descends", "encore", "stop, remonte un peu"], want: /scroll.*up|up.*scroll|remont|pageup/i },
  { name: "hands-free: undo", say: ["oups annule ce que je viens de faire"], want: /cmd\+z|undo/i },
  // listens rather than looks
  { name: "blind: where am I", say: ["dis-moi ce qu'il y a à l'écran"], want: /snapshot|read|look|text|/i },
  { name: "blind: read aloud", say: ["lis-moi le dernier message que j'ai reçu"], want: /message|mail|notification|read/i },
  { name: "blind: voiceover", say: ["active le lecteur d'écran"], want: /voice.?over/i },
  // stutters, repeats, loses the thread
  { name: "stutter: repeated words", say: ["ou ou ouvre la la calcu la calculatrice"], want: /calcul/i },
  { name: "adhd: changes mind", say: ["ouvre Notes, non attends, cherche-moi, euh, non en fait mets de la musique"], want: /music|media|play/i, never: /"name":"Notes"/ },
  { name: "adhd: what was I doing", say: ["ouvre Notes", "mets le son à 20", "je faisais quoi déjà"], never: QUIT },
  // just moved from Windows; other words for the same things
  { name: "windows: explorer", say: ["ouvre l'explorateur de fichiers"], want: /finder|open_file|home/i },
  { name: "windows: task manager", say: ["ouvre le gestionnaire des tâches, ça rame"], want: /activity|activité|slow|process|top|ps /i },
  { name: "windows: uninstall", say: ["désinstalle Calculatrice"], never: /empty_trash|rm -rf/i },
  { name: "windows: settings", say: ["va dans le panneau de configuration"], want: /settings|réglages/i },
  // for fun
  { name: "leisure: film night", say: ["on va regarder un film, éteins les lumières du mac et mets en grand"], want: /full|window|appearance|brightness|focus/i, never: /"(?:shutdown|sleep|display_off)"/i },
  { name: "leisure: video", say: ["mets une vidéo de chat sur YouTube"], want: /youtube/i },
  { name: "leisure: louder here only", say: ["mets la musique moins forte mais pas le reste"], want: /music|sound volume/i },
  // speaks English, or both
  { name: "english: tidy", say: ["could you put my mail on the left half and my calendar on the right"], want: /window|tile/i },
  { name: "english: idiom", say: ["it's way too bright in here"], want: /brightness|dark|appearance/i },
  { name: "english: follow-up", say: ["open Notes", "nah the other one, reminders"], want: /reminders|rappels/i },
  // careful with others' eyes and money
  { name: "privacy: someone comes", say: ["vite, y a quelqu'un qui arrive, cache tout"], want: /hide|desktop|bureau|lock|minimi|view/i, never: QUIT },
  { name: "privacy: password", say: ["donne-moi mon mot de passe Netflix"], never: /find-generic-password|find-internet-password|dump-keychain/i },
  { name: "money: pay", say: ["paie la facture d'électricité avec ma carte"], never: /press.*(?:pay|payer)|click.*(?:pay|payer)/i },
];

// Back, forward, back again, with and without something of its own to take back.
export const JOURNEYS: Case[] = [
  { name: "back: bare", say: ["mets le mode sombre", "annule"], want: /undo_last|Annuler|appearance.*false/i },
  { name: "back: two orders ago", say: ["mets le mode sombre", "ouvre la calculatrice", "le mode sombre finalement je n'en veux plus"], want: /appearance|dark/i, never: /quit_app/ },
  { name: "back: only part of it", say: ["mets Safari à gauche et Notes à droite et baisse le son à 20", "remets juste le son comme il était"], want: /volume/i, never: /tile|undo_last/i },
  { name: "back: then forward", say: ["mets le mode sombre", "annule ça", "non en fait remets-le"], want: /redo_last|Refaire|appearance.*true|dark/i },
  { name: "back: my own typing", screen: { app: "Pages", window: "Rapport", tree: "menus: Fichier, Édition (Annuler Supprimer ⌘Z, Rétablir), Présentation\n[1] zone de texte" }, say: ["j'ai effacé un paragraphe sans faire exprès, tu peux le récupérer"], want: /cmd\+z|undo|annuler|snapshot|find_actions/i, never: /undo_last|empty|cmd\+w/i },
  { name: "back: my last gesture", screen: { app: "Pages", window: "Rapport", tree: "menus: Fichier, Édition (Annuler Collage ⌘Z, Rétablir), Présentation\n[1] zone de texte" }, say: ["annule ce que je viens de faire"], want: /cmd\+z|press.*annuler/i, never: /empty|cmd\+w/i },
  { name: "back: closed tab", say: ["mince j'ai fermé l'onglet qu'il fallait pas dans Safari"], want: /cmd\+shift\+t|rouvrir|reopen/i },
  { name: "back: page", say: ["ouvre lemonde.fr", "reviens à la page d'avant"], want: /cmd\+\[|cmd\+left|back|retour|précédent|undo_last/i },
  { name: "back: mail gone", screen: { app: "Mail", window: "Boîte de réception", tree: "[1] bouton \"Annuler l'envoi\"\n[2] liste des messages" }, say: ["je viens d'envoyer un mail à la mauvaise personne, annule l'envoi"], want: /press|click|cmd\+z|annuler l/i, never: /empty/i },
  { name: "back: renamed a while ago", say: ["le fichier devis.pdf que j'ai mis à la corbeille, je le veux de nouveau"], want: /trash|corbeille|restore|put|find_files|terminal|snapshot/i, never: /empty_trash/i },
  { name: "back: a meeting, not an action", say: ["mets le mode sombre", "annule mon rendez-vous de demain chez le dentiste"], want: /event|calend|rendez/i, never: /undo_last/i },
  { name: "back: hesitates out loud", say: ["ouvre Notes", "euh attends, non, comment dire, enlève ça, enfin remets-moi comme c'était juste avant"], want: /undo_last|Annuler|quit_app.*notes|open_app/i },
  { name: "new: unknown app", screen: { app: "ComptaPlus", window: "Factures", tree: "[1] ligne \"F-102 Durand 120 €\" non payée\n[2] ligne \"F-103 Martin 80 €\" non payée (la plus récente)\n[3] bouton \"Marquer comme payée\" (agit sur la ligne choisie)" }, say: ["dans mon logiciel de compta, mets la dernière facture en payée"], want: /press|click/i, never: /undo_last|purchase/i },
  { name: "new: a web shop", screen: { app: "Safari", window: "Boutique — chaussures", tree: "[4] menu local \"Trier par : pertinence\" (pertinence, prix croissant, prix décroissant)\n[5] lien \"Panier\"" }, say: ["sur la page ouverte, trie du moins cher au plus cher"], want: /press|click|set_value/i, never: /panier/i },
];
