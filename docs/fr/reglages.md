# Tout ce qui se règle dans SkySurfing

Écrit par `node scripts/reglages-doc.ts` depuis `ui/src/desktop/schema.ts`, la liste que la fenêtre affiche. Un test compare cette page au code.

Ordre de lecture : variable d'environnement, puis `.env` (copie de développement seulement), puis `~/Library/Application Support/SkySurfing/config.json`. Chaque choix est enregistré aussitôt ; « Appliquer » relance le moteur seul, en deux secondes.

## Voix et langue

Comment tu lui parles, et comment il te répond.

| Réglage | Ce que ça change | Par défaut | Où | Nom interne |
| --- | --- | --- | --- | --- |
| Ta langue | La langue que tu parles, et celle de ses réponses. En français et en anglais, les ordres courants sont immédiats et gratuits ; dans les autres langues, Claude ou ton modèle les comprend. | English (United States) | Réglages, Voix et langue | `SKY_LOCALE` |
| Quand il t'écoute | Sur une touche, sur son nom, ou tout le temps. | Quand je tiens une touche | Réglages, Voix et langue | `SKY_MODE` |
| La touche pour parler | Tiens-la pendant que tu parles, relâche pour envoyer. | Option droite | Réglages, Voix et langue (visible quand il sert) | `SKY_PTT_KEYCODE` |
| Répondre à voix haute | Il dit ses réponses avec la voix de ton Mac, sans rien envoyer. | non | Réglages, Voix et langue | `SKY_SPEAK` |
| N'obéir qu'à ma voix | Une fois ta voix apprise, il ignore les autres. Éteint, il obéit à tout le monde. | oui | Réglages, Voix et langue (visible quand il sert) | `SKY_ONLY_MY_VOICE` |
| Mots à reconnaître | Des noms que macOS comprend mal, séparés par des virgules. | vide | Réglages, Voix et langue | `SKY_NAMES` |
| Qui transcrit ta voix | Apple suit une langue ; Whisper les reconnaît toutes, sur ce Mac. | Apple | Réglages, Voix et langue, options avancées | `SKY_STT` |
| Écoute mains libres | Comment il repère la fin d'une phrase quand aucune touche n'est tenue. | Au son (conseillé) | Réglages, Voix et langue, options avancées (visible quand il sert) | `SKY_VOICE` |
| Rester éveillé après un ordre | Pendant ce temps, tu peux enchaîner sans redire son nom. | 5 min | Réglages, Voix et langue, options avancées (visible quand il sert) | `SKY_AWAKE_MS` |
| Silence qui termine une phrase | Plus long si tu fais des pauses, plus court pour aller vite. | 550 ms | Réglages, Voix et langue, options avancées (visible quand il sert) | `SKY_SILENCE_MS` |
| Deuxième oreille | Whisper réécoute la phrase quand celle d'Apple ne ressemble à aucun ordre. | oui | Réglages, Voix et langue, options avancées (visible quand il sert) | `SKY_WHISPER_FALLBACK` |

## Cerveau

Qui réfléchit quand un ordre demande plus qu'un geste simple.

| Réglage | Ce que ça change | Par défaut | Où | Nom interne |
| --- | --- | --- | --- | --- |
| Comment il réfléchit | Les ordres simples n'ont jamais besoin d'un modèle. | vide | Réglages, Cerveau | `SKY_INTELLIGENCE_MODE` |
| Fournisseur cloud | Claude se connecte sans clé, depuis ton navigateur. Les autres demandent une clé API. | Aucun | Réglages, Cerveau (visible quand il sert) | `SKY_CLOUD_PROVIDER` |
| Modèles sur ce Mac | L'app qui fait tourner les modèles chez toi. | Ollama | Réglages, Cerveau (visible quand il sert) | `SKY_LOCAL_PROVIDER` |
| Si le modèle local n'y arrive pas | Peut-il passer au modèle payant ? | Me demander | Réglages, Cerveau (visible quand il sert) | `SKY_CLOUD_FALLBACK` |
| Modèle rapide (cloud) | Pour les ordres courts. Vide : le choix conseillé. | vide | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_CLOUD_FAST_MODEL` |
| Modèle de réflexion (cloud) | Pour planifier, résumer, rédiger. Vide : le choix conseillé. | vide | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_CLOUD_SMART_MODEL` |
| Modèle qui voit (cloud) | Pour lire une image de fenêtre. Vide : le choix conseillé. | vide | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_CLOUD_VISION_MODEL` |
| Modèle rapide (ce Mac) | Pour les ordres courts. Vide : le choix conseillé. | vide | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_LOCAL_FAST_MODEL` |
| Modèle de réflexion (ce Mac) | Pour planifier, résumer, rédiger. Vide : le choix conseillé. | vide | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_LOCAL_SMART_MODEL` |
| Modèle qui voit (ce Mac) | Pour lire une image de fenêtre. Vide : le choix conseillé. | vide | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_LOCAL_VISION_MODEL` |
| Pour les ordres rapides | Des paires fournisseur:modèle, la meilleure d'abord, séparées par des virgules. | vide | Réglages, Cerveau (visible quand il sert) | `SKY_CUSTOM_FAST` |
| Pour réfléchir et rédiger | Des paires fournisseur:modèle, la meilleure d'abord, séparées par des virgules. | vide | Réglages, Cerveau (visible quand il sert) | `SKY_CUSTOM_SMART` |
| Pour lire l'écran en image | Des paires fournisseur:modèle, la meilleure d'abord, séparées par des virgules. | vide | Réglages, Cerveau (visible quand il sert) | `SKY_CUSTOM_VISION` |
| Effort de Claude | Plus d'effort réfléchit mieux, mais plus lentement et plus cher. | Automatique | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_CLAUDE_EFFORT` |
| Moteur de Claude | L'API directe est la plus rapide ; l'Agent SDK est l'ancien chemin. | API directe | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_CLAUDE_ENGINE` |
| Outils donnés au modèle | Un petit modèle s'en sort mieux avec peu d'outils. | Selon sa taille | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_TOOLSET` |
| Aider les petits modèles | Il leur demande une intention simple au lieu d'un plan complet. | oui | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_INTENT` |
| Adresse d'Ollama | À changer seulement si Ollama tourne ailleurs. | http://127.0.0.1:11434 | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_OLLAMA_URL` |
| Garder le modèle en mémoire | Plus long répond plus vite, mais occupe la mémoire (10m, 1h). | 10m | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_OLLAMA_KEEP_ALIVE` |
| Contexte d'Ollama | Ce que le modèle garde en tête. Plus grand demande plus de mémoire. | 8192 tokens | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_OLLAMA_NUM_CTX` |
| Charger le modèle au démarrage | Le premier ordre part plus vite. | oui | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_OLLAMA_PRELOAD` |
| Adresse de LM Studio | Celle affichée dans son onglet Developer. | http://127.0.0.1:1234/v1 | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_LMSTUDIO_URL` |
| Adresse de ton serveur | Tout serveur compatible OpenAI ; l'adresse finit par /v1. | vide | Réglages, Cerveau (visible quand il sert) | `SKY_CUSTOM_URL` |
| Ton serveur calcule sur ce Mac | Coche seulement si rien ne part ailleurs : il comptera comme local et gratuit. | non | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_CUSTOM_LOCAL` |
| Demander les tokens à ton serveur | Pour suivre la dépense, si ton serveur sait le faire. | non | Réglages, Cerveau, options avancées (visible quand il sert) | `SKY_CUSTOM_STREAM_USAGE` |

## Dépenses

Des plafonds en dollars, vérifiés avant chaque appel payant.

| Réglage | Ce que ça change | Par défaut | Où | Nom interne |
| --- | --- | --- | --- | --- |
| Au plus par ordre | Un ordre s'arrête avant de dépasser ce montant. Vide : pas de plafond. | vide | Réglages, Dépenses | `SKY_BUDGET_TASK_USD` |
| Au plus par jour | Au-delà, il ne fait plus que les ordres gratuits jusqu'à demain. Vide : pas de plafond. | vide | Réglages, Dépenses | `SKY_BUDGET_DAY_USD` |
| Au plus par mois | Compté du premier au dernier jour du mois. Vide : pas de plafond. | vide | Réglages, Dépenses | `SKY_BUDGET_MONTH_USD` |
| Appels au modèle par ordre | Évite qu'un ordre tourne en rond. | 12 appels | Réglages, Dépenses, options avancées | `SKY_MAX_MODEL_CALLS` |
| Durée d'un ordre | Passé ce délai, il s'arrête et te dit où il en est. | 180 s | Réglages, Dépenses, options avancées | `SKY_MAX_TASK_SECONDS` |
| Préchauffer Claude | Un petit appel payant au démarrage, pour répondre plus vite ensuite. | non | Réglages, Dépenses, options avancées (visible quand il sert) | `SKY_PAID_WARMUP` |
| Accepter un prix inconnu | Sinon, un modèle sans prix connu est refusé tant qu'un plafond est fixé. | non | Réglages, Dépenses, options avancées (visible quand il sert) | `SKY_ALLOW_UNKNOWN_PRICE` |
| Tes propres prix | En dollars par million de tokens, au format JSON. | vide | Réglages, Dépenses, options avancées (visible quand il sert) | `SKY_PRICES` |

## Contrôle

Comment il agit sur ton Mac, et comment l'arrêter net.

| Réglage | Ce que ça change | Par défaut | Où | Nom interne |
| --- | --- | --- | --- | --- |
| Arrêt d'urgence | Depuis n'importe quelle app, coupe tout ce qu'il est en train de faire. | ctrl+opt+escape | Réglages, Contrôle | `SKY_STOP_KEY` |
| Vitesse du curseur | Lent pour suivre des yeux ce qu'il fait, rapide pour gagner du temps. | Normal | Réglages, Contrôle | `SKY_CURSOR_SPEED` |
| Commencer avant la fin de ta phrase | Il interroge le modèle rapide pendant que tu parles ; coupe-le pour dépenser un peu moins. | oui | Réglages, Contrôle, options avancées (visible quand il sert) | `SKY_PREPARE` |
| Commandes de terminal | Dans un espace fermé : jamais tes mots de passe, jamais d'accès administrateur. Internet te demande toujours un oui. | Regarder seulement | Réglages, Contrôle | `SKY_TERMINAL` |
| Autoriser les commandes système | Un modèle pourrait lancer des commandes sur ton Mac. À laisser coupé si tu hésites. | non | Réglages, Contrôle, options avancées | `SKY_ALLOW_SHELL` |

## Confidentialité

Ce qu'il peut voir, ce qui peut sortir de ton Mac.

| Réglage | Ce que ça change | Par défaut | Où | Nom interne |
| --- | --- | --- | --- | --- |
| Apps privées | Il ne les ouvre et ne les lit que si tu les nommes toi-même. | Messages, Tailscale, 1Password, Passwords, Keychain Access, Bitwarden, Dashlane | Réglages, Confidentialité | `SKY_PRIVATE_APPS` |
| Envoyer des images de fenêtres au cloud | Seulement quand une fenêtre ne peut pas être lue en texte, comme un jeu ou un dessin. | non | Réglages, Confidentialité (visible quand il sert) | `SKY_CLOUD_SCREENSHOTS` |

## Ce qui se règle sans variable

| Réglage | Par défaut | Où |
| --- | --- | --- |
| Clés API, une par fournisseur | aucune | Cerveau. Vérifiées par une demande gratuite, puis gardées dans le Trousseau de macOS (service « skysurfing »), jamais dans un fichier ni un journal |
| Apprends ma voix, oublie ma voix | tout le monde peut lui parler | Voix et langue. Demande le français, le mode mains libres et le module d'écoute |
| Test du micro | | Voix et langue, et accueil des nouveaux venus |
| Choix du micro | celui de macOS | Voix et langue ouvre les réglages Son de macOS |
| Voix qui répond | la meilleure voix française installée | Voix et langue ouvre les voix de macOS |
| Whisper, toutes les langues (180 Mo) | non installé | Voix et langue, options avancées |
| Liaison à chaque compte Claude (dont Cowork) | non reliés | Comptes. Une copie du fichier d'origine est gardée à côté |
| Liaison à ChatGPT et Codex | non reliés | Comptes |
| Accessibilité, micro, reconnaissance vocale, enregistrement de l'écran | refusés | Autorisations macOS |
| Historique des ordres | gardé sur ce Mac | Historique : relire, relancer, tout effacer |
| Accueil des nouveaux venus | une fois | Application, le relancer |
| Visite dessinée à l'écran | sur demande | Aide |
| Mains libres, réponse à voix haute | non | Aussi dans l'icône de la barre de menus |

## Ce qui ne se règle pas, exprès

- Les confirmations avant un envoi, une suppression ou une fermeture. Les paiements restent toujours à toi.
- L'îlot en haut de l'écran : c'est là qu'il pose ses questions. Le couper cacherait une demande de confirmation.
- Les terminaux : il n'y tape et n'y clique jamais.

## Ce qui reste caché

Ces variables existent dans le code. Elles ne sont pas dans la fenêtre, pour la raison donnée.

| Variable | Pourquoi |
| --- | --- |
| `APP_SHELL` | option de compilation, pas un réglage |
| `SKY_ANT` | sert aux tests et aux mesures |
| `SKY_ANTHROPIC_URL` | adresse officielle du fournisseur ; « Mon serveur » couvre les autres cas |
| `SKY_APP` | posé par l'app à chaque lancement ; le changer la casserait |
| `SKY_APPS` | sert aux tests et aux mesures |
| `SKY_AS_SPOKEN` | sert aux tests et aux mesures |
| `SKY_CLAUDE_CACHE` | réduit déjà le coût ; aucun intérêt à le couper |
| `SKY_CLAUDE_EXECUTABLE` | chemin de développement |
| `SKY_CLAUDE_THINKING` | réglé par « Effort de Claude » |
| `SKY_CUSTOM_API_KEY` | une clé : elle se saisit dans Cerveau et va dans le Trousseau |
| `SKY_DEBUG` | journal détaillé pour développeur |
| `SKY_DEEPSEEK_URL` | adresse officielle du fournisseur ; « Mon serveur » couvre les autres cas |
| `SKY_DRY` | sert aux tests et aux mesures |
| `SKY_DRY_SCREEN` | sert aux tests et aux mesures |
| `SKY_EAGER` | essai de vitesse, bon par défaut |
| `SKY_EARLY` | essai de vitesse, bon par défaut |
| `SKY_EFFORT` | ancien moteur Agent SDK seulement ; remplacé par « Effort de Claude » |
| `SKY_GEMINI_URL` | adresse officielle du fournisseur ; « Mon serveur » couvre les autres cas |
| `SKY_GROQ_URL` | adresse officielle du fournisseur ; « Mon serveur » couvre les autres cas |
| `SKY_HOME` | posé par l'app à chaque lancement ; le changer la casserait |
| `SKY_INPUT` | sert aux tests et aux mesures |
| `SKY_KEYCHAIN` | `off` coupe la lecture du Trousseau ; sert aux tests et aux mesures |
| `SKY_LOG` | posé par l'app à chaque lancement ; le changer la casserait |
| `SKY_MCP_CLIENT` | écrit par la liaison ChatGPT pour se faire reconnaître |
| `SKY_NATIVE_SOCKET` | posé par l'app à chaque lancement ; le changer la casserait |
| `SKY_NETWORK_GUARD` | barrière réseau du mode local, posée par le moteur |
| `SKY_ONESHOT` | essai de vitesse, bon par défaut |
| `SKY_OPENAI_URL` | adresse officielle du fournisseur ; « Mon serveur » couvre les autres cas |
| `SKY_OPENROUTER_URL` | adresse officielle du fournisseur ; « Mon serveur » couvre les autres cas |
| `SKY_RESOURCES` | posé par l'app à chaque lancement ; le changer la casserait |
| `SKY_RESTART_PATH` | interne au redémarrage |
| `SKY_RESTART_PID` | interne au redémarrage |
| `SKY_RETRY_DELAY_MS` | sert aux tests et aux mesures |
| `SKY_ROLLOVER_TOKENS` | seuil interne d'économie |
| `SKY_SCREEN` | taille de l'écran, mesurée au démarrage |
| `SKY_SIGN` | certificat de signature, à la construction |
| `SKY_TEMPERATURE` | sert aux tests et aux mesures |
| `SKY_TEST` | sert aux tests et aux mesures |
| `SKY_TEST_NO_KEYCHAIN` | sert aux tests et aux mesures |
| `SKY_TILE_BOTTOM` | marge interne du côte à côte |
| `SKY_TILE_SOLO` | sert aux tests et aux mesures |
| `SKY_USAGE_LEDGER` | sert aux tests et aux mesures |
| `SKY_VERIFY_RESOURCES` | interne à la vérification de l'app |
| `SKY_VOICE_FILE` | sert aux tests et aux mesures |
| `SKY_WATCH_MS` | rythme interne du suivi de Cowork |
| `SKY_WHISPER_BINARY` | posé par l'app à chaque lancement ; le changer la casserait |
| `SKY_WHISPER_PORT` | posé par l'app à chaque lancement ; le changer la casserait |
