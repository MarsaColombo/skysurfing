// Everything SkySurfing can do on a Mac, by family: the page "Ce que je sais faire", docs/fr/actions.md and
// test/abilities.test.ts read this one list. The test fails when an action of src/mac/ isn't here, or when a phrase marked
// free needs a model after all.
type Text = { fr: string; en: string }
export type Ability = { does: string; what: Text; say: Text; free: boolean }
// does: names of mac actions, or the engine's own steps. ~ in front of the phrase: a model reads it.
const a = (does: string, what: string, en: string, say: string, sayEn: string): Ability => ({ does, what: { fr: what, en }, say: { fr: say.replace(/^~/, ""), en: sayEn.replace(/^~/, "") }, free: !say.startsWith("~") })

export const ABILITIES: { id: string; title: Text; items: Ability[] }[] = [
  { id: "voir", title: { fr: "Tout voir", en: "See everything" }, items: [
    a("view", "Toutes les apps", "Every app", "Montre-moi toutes les applications", "Show me all my apps"),
    a("view", "Toutes les fenêtres ouvertes", "Every open window", "Montre-moi toutes les fenêtres", "Show me all the windows"),
    a("view", "Le bureau, puis le retour des fenêtres", "The desktop, then the windows back", "Montre le bureau", "Show the desktop"),
    a("view", "Le centre de contrôle", "Control Center", "Ouvre le centre de contrôle", "Open the control center"),
    a("view", "Les notifications", "Notifications", "Montre mes notifications", "Show my notifications"),
    a("view", "Spotlight, emojis, note rapide, outils de capture, Siri", "Spotlight, emoji, quick note, capture tools, Siri", "Ouvre Spotlight", "Open Spotlight"),
    a("space", "Changer de bureau, en créer, en supprimer", "Change, add and remove desktops", "Bureau suivant", "Next desktop"),
    a("space", "Emmener la fenêtre sur un autre bureau", "Take the window to another desktop", "Envoie la fenêtre sur le bureau suivant", "Move this window to the next desktop"),
  ] },
  { id: "apps", title: { fr: "Apps et fenêtres", en: "Apps and windows" }, items: [
    a("open_app", "Ouvrir une app", "Open an app", "Ouvre Safari", "Open Safari"),
    a("quit_app", "Quitter une app", "Quit an app", "Ferme Calculatrice", "Quit Calculator"),
    a("window", "Placer une fenêtre : moitié, coin, centre, plein écran", "Place a window: half, corner, centre, full screen", "Mets la fenêtre à gauche", "Put the window on the left"),
    a("tile", "Mettre des apps côte à côte", "Put apps side by side", "Mets Safari à gauche et Notes à droite", "Put Safari on the left and Notes on the right"),
    a("windows", "Masquer les autres, tout réduire, passer à la suivante", "Hide the others, minimize all, go to the next one", "Cache toutes les autres apps", "Hide the other apps"),
    a("windows", "Tout fermer", "Close everything", "Ferme toutes les applications", "Close all apps"),
    a("force_quit", "Débloquer une app figée", "Force a frozen app to quit", "~Force Safari à quitter, il ne répond plus", "~Force Safari to quit, it's frozen"),
    a("save_workspace open_workspace workspaces", "Retenir un espace de travail et le rouvrir par son nom", "Save a workspace and open it by name", "Enregistre cet espace sous le nom projet lancement", "Save this workspace as product launch"),
    a("installed_apps app_info", "Savoir si une app est installée, sa version, sa taille", "Whether an app is installed, its version and size", "~Est-ce que j'ai Photoshop ?", "~Do I have Photoshop?"),
  ] },
  { id: "pointeur", title: { fr: "Cliquer et défiler", en: "Click and scroll" }, items: [
    a("press_text", "Appuyer sur un bouton ou un lien par son nom", "Press a button or a link by its name", "~Clique sur Envoyer", "~Click Send"),
    a("numbers pointer", "Numéroter l'écran, puis cliquer sur un numéro", "Number the screen, then click a number", "Affiche les numéros", "Show numbers"),
    a("pointer", "Clic droit, double-clic, appui long", "Right click, double click, long press", "Clic droit sur Documents", "Right click on Documents"),
    a("scroll", "Défiler dans les quatre sens", "Scroll any way", "Descends", "Scroll down"),
    a("key", "Tous les raccourcis clavier", "Every keyboard shortcut", "Sélectionne tout", "Select all"),
  ] },
  { id: "texte", title: { fr: "Écrire et corriger", en: "Write and edit" }, items: [
    a("type", "Écrire là où est le curseur", "Type where the cursor is", "Écris bonjour Paul", "Type hello Paul"),
    a("edit_text", "Remplacer un mot par un autre", "Replace a word with another", "Remplace mardi par jeudi", "Replace Tuesday with Thursday"),
    a("edit_text", "Supprimer, sélectionner, copier un mot, une phrase, un paragraphe", "Delete, select or copy a word, a sentence, a paragraph", "Supprime les trois derniers mots", "Delete the last three words"),
    a("edit_text", "Gras, italique, souligné, majuscules, guillemets", "Bold, italic, underline, capitals, quotes", "Mets le dernier mot en gras", "Make the last word bold"),
    a("edit_text", "Déplacer le curseur", "Move the cursor", "Va à la fin du texte", "Go to the end of the text"),
    a("clipboard copy_text", "Lire ou remplir le presse-papiers", "Read or fill the clipboard", "Qu'est-ce que j'ai copié ?", "~What did I copy?"),
    a("read_aloud", "Lire un texte à voix haute", "Read a text out loud", "~Lis-moi cette page", "~Read me this page"),
    a("define", "La définition d'un mot", "The definition of a word", "~Donne-moi la définition de sérendipité", "~Define serendipity"),
  ] },
  { id: "fichiers", title: { fr: "Fichiers et Finder", en: "Files and Finder" }, items: [
    a("find_files list info", "Retrouver un fichier", "Find a file", "~Retrouve la facture de septembre", "~Find September's invoice"),
    a("open_file reveal", "Ouvrir un fichier ou un dossier", "Open a file or a folder", "Ouvre mes téléchargements", "Open my downloads"),
    a("read_file", "Lire et résumer un document", "Read and summarise a document", "~Résume le PDF ouvert sur le bureau", "~Summarise the PDF on my desktop"),
    a("new_folder new_file", "Créer un dossier ou un fichier", "Make a folder or a file", "Crée un dossier Factures", "~Make a folder called Invoices"),
    a("rename move copy", "Renommer, déplacer, copier", "Rename, move, copy", "~Déplace ces images dans Vacances", "~Move these pictures to Holidays"),
    a("tidy biggest", "Ranger un dossier, trouver ce qui prend de la place", "Tidy a folder, find what takes room", "Range mon bureau", "~Tidy my desktop"),
    a("undo_last redo_last", "Annuler ce qu'il vient de faire, puis le refaire", "Undo what it just did, then redo it", "Annule ce que tu viens de faire", "Undo what you just did"),
    a("trash empty_trash undo_files", "Mettre à la corbeille, vider, revenir en arrière", "Trash, empty, put back", "Vide la corbeille", "Empty the trash"),
    a("zip unzip convert", "Compresser, décompresser, convertir", "Zip, unzip, convert", "~Convertis cette image en JPG", "~Convert this picture to JPG"),
    a("preview file_details selection", "Coup d'œil et informations sur le fichier choisi", "Quick Look and details of the chosen file", "Montre un aperçu de ce fichier", "Preview this file"),
    a("tag alias", "Étiqueter, faire un alias", "Tag, make an alias", "Mets un tag rouge à ce fichier", "~Tag this file red"),
    a("share", "AirDrop, Mail, Messages", "AirDrop, Mail, Messages", "Partage ce fichier avec AirDrop", "Share this with AirDrop"),
    a("finder_view finder_home hidden_files file_endings", "Présentation et tri du Finder", "Finder view and sorting", "Trie par date", "Sort by date"),
    a("print", "Imprimer", "Print", "Imprime ce document", "Print this"),
    a("disks eject connect_server", "Disques, éjection, serveurs", "Disks, eject, servers", "Éjecte la clé USB", "~Eject the USB stick"),
  ] },
  { id: "ecran", title: { fr: "Écran et son", en: "Screen and sound" }, items: [
    a("brightness", "Luminosité", "Brightness", "Monte la luminosité", "Turn up the brightness"),
    a("volume", "Volume et silence", "Volume and mute", "Coupe le son", "Mute"),
    a("sound_output sound_input mic_level", "Choisir l'enceinte ou le micro", "Pick the speaker or the microphone", "Mets le son sur les enceintes", "~Play the sound on the speakers"),
    a("media play_music", "Musique : lecture, suivante, un titre précis", "Music: play, next, a given song", "Chanson suivante", "Next song"),
    a("screenshot record_screen", "Capture et enregistrement de l'écran", "Screenshot and screen recording", "Fais une capture d'écran", "Take a screenshot"),
    a("appearance wallpaper", "Mode sombre, fond d'écran", "Dark mode, wallpaper", "Active le mode sombre", "Turn on dark mode"),
    a("toggle", "Night Shift, noir et blanc, contraste, zoom, VoiceOver", "Night Shift, greyscale, contrast, zoom, VoiceOver", "Active Night Shift", "Turn on Night Shift"),
    a("screen_size mirror_screens", "Agrandir l'affichage, recopier l'écran", "Make everything bigger, mirror screens", "Agrandis l'affichage", "Make everything bigger"),
  ] },
  { id: "reglages", title: { fr: "Réglages du Mac", en: "Mac settings" }, items: [
    a("focus", "Ne pas déranger et concentrations", "Do Not Disturb and Focus", "Active ne pas déranger", "Turn on do not disturb"),
    a("wifi bluetooth", "Wi-Fi et Bluetooth", "Wi-Fi and Bluetooth", "Allume le Bluetooth", "Turn on Bluetooth"),
    a("control_center", "AirDrop, AirPlay et chaque bouton du centre de contrôle", "AirDrop, AirPlay and every Control Center button", "~Mets AirDrop sur Contacts uniquement", "~Set AirDrop to Contacts Only"),
    a("dock dock_autohide", "Place, taille et masquage du Dock", "Dock position, size and hiding", "Mets le Dock à gauche", "Put the Dock on the left"),
    a("toggle", "Widgets, icônes du bureau, barre des menus, Stage Manager", "Widgets, desktop icons, menu bar, Stage Manager", "Cache les widgets", "Hide the widgets"),
    a("keyboard_language", "Changer de clavier", "Change keyboard", "Passe le clavier en français", "Switch the keyboard to French"),
    a("settings", "Ouvrir la bonne page des Réglages Système", "Open the right page of System Settings", "Ouvre les réglages du son", "Open sound settings"),
    a("lock sleep_screen sleep keep_awake", "Verrouiller, éteindre l'écran, veille, rester éveillé", "Lock, screen off, sleep, stay awake", "Verrouille le Mac", "Lock the Mac"),
    a("restart shut_down log_out", "Redémarrer, éteindre, fermer la session", "Restart, shut down, log out", "Redémarre le Mac", "~Restart the Mac"),
    a("battery disk system_info network busiest", "Batterie, place libre, réseau, ce qui ralentit", "Battery, free space, network, what slows it down", "Combien de place il me reste ?", "~How much space is left?"),
  ] },
  { id: "temps", title: { fr: "Temps et personnes", en: "Time and people" }, items: [
    a("timer timers cancel_timer date", "Minuteurs, heure", "Timers, time", "Lance un minuteur de cinq minutes", "Set a timer for five minutes"),
    a("reminder reminders complete_reminder", "Rappels", "Reminders", "Rappelle-moi dans dix minutes de sortir le pain", "Remind me in ten minutes to take the bread out"),
    a("event events", "Calendrier", "Calendar", "~Mets un rendez-vous demain à 15 h", "~Add a meeting tomorrow at 3 pm"),
    a("note", "Notes", "Notes", "~Note que le code du portail a changé", "~Note that the gate opens at nine"),
    a("contact", "Contacts", "Contacts", "~Quel est le numéro de Paul ?", "~What is Paul's number?"),
  ] },
  { id: "web", title: { fr: "Web et longues tâches", en: "Web and long tasks" }, items: [
    a("open_url", "Aller sur un site, chercher", "Go to a site, search", "Cherche la météo à Cotonou", "Search for the weather in Cotonou"),
    a("switch_tab", "Onglets", "Tabs", "Ouvre un nouvel onglet", "Open a new tab"),
    a("snapshot", "Lire et résumer ce qui est à l'écran", "Read and summarise what is on screen", "~Résume cette page en trois phrases", "~Summarise this page in three sentences"),
    a("cowork", "Confier une longue tâche à Claude Cowork", "Hand a long task to Claude Cowork", "Demande à Cowork de trier mes téléchargements", "Ask Cowork to sort my downloads"),
    a("agent", "Remplir un formulaire, comparer, préparer un mail", "Fill in a form, compare, draft an email", "~Écris un mail à Paul pour décaler la réunion", "~Write an email to Paul to move the meeting"),
  ] },
  { id: "apprendre", title: { fr: "Lui apprendre", en: "Teach it" }, items: [
    a("teach_phrase phrases", "Tes propres phrases", "Your own phrases", "Quand je dis bonne nuit, coupe le son et éteins l'écran", "When I say good night, mute and turn the screen off"),
    a("recipe", "Refaire une suite d'actions par son nom", "Do a run of actions again by its name", "Enregistre ça comme mode travail", "Save that as work mode"),
    a("shortcuts run_shortcut", "Lancer un raccourci de l'app Raccourcis", "Run a shortcut from the Shortcuts app", "Lance le raccourci Itinéraire maison", "Run the Way home shortcut"),
    a("remember", "Retenir une préférence", "Remember a preference", "~Retiens que je préfère les réponses courtes", "~Remember I like short answers"),
  ] },
]
// A few to begin with, for the home page and the order bar: taken from the list above, so the same test covers them.
const PICKS = ["Montre-moi toutes les applications", "Mets Safari à gauche et Notes à droite", "Cherche la météo à Cotonou", "Active ne pas déranger"]
export const STARTERS: Text[] = PICKS.map((p) => ABILITIES.flatMap((f) => f.items).find((i) => i.say.fr === p)!.say)
