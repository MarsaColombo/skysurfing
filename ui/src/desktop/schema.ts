// Every setting the window shows: one entry each, in the words of the person using it. The inventory
// (docs/fr/reglages.md) is written from this list, and test/reglages.test.ts checks it against src/core/settings.ts.
export type Text = { fr: string; en: string }
export type Section = "voice" | "brain" | "spending" | "control" | "privacy"
export type Kind = "choice" | "toggle" | "usd" | "number" | "text" | "url" | "json" | "shortcut" | "model"
export type Setting = {
  key: string
  section: Section
  kind: Kind
  label: Text
  help: Text
  def: string // what the engine does when nothing is set
  options?: { v: string; label: Text; help?: Text }[]
  advanced?: boolean
  min?: number; max?: number; unit?: Text; per?: number // per: shown value × per = stored value
  placeholder?: string
  when?: (get: (key: string) => string) => boolean // hidden while it would change nothing
  words?: string // extra words the search should find it by
}
const x = (fr: string, en: string): Text => ({ fr, en })
const same = (s: string): Text => ({ fr: s, en: s })

export const SECTIONS: { id: Section | "permissions" | "accounts" | "app"; label: Text; help: Text; words?: string }[] = [ // words: what the page holds besides its settings, for the search
  { id: "voice", label: x("Voix et langue", "Voice and language"), help: x("Comment tu lui parles, et comment il te répond.", "How you talk to it, and how it answers."), words: "test micro choix microphone son sound whisper empreinte print" },
  { id: "brain", label: x("Cerveau", "Brain"), help: x("Qui réfléchit quand un ordre demande plus qu'un geste simple.", "Who thinks when an order needs more than a simple move."), words: "clé clef api key ollama modèle trousseau keychain" },
  { id: "spending", label: x("Dépenses", "Spending"), help: x("Des plafonds en dollars, vérifiés avant chaque appel payant.", "Dollar limits, checked before every paid call.") },
  { id: "control", label: x("Contrôle", "Control"), help: x("Comment il agit sur ton Mac, et comment l'arrêter net.", "How it acts on your Mac, and how to stop it dead.") },
  { id: "privacy", label: x("Confidentialité", "Privacy"), help: x("Ce qu'il peut voir, ce qui peut sortir de ton Mac.", "What it may see, what may leave your Mac.") },
  { id: "accounts", label: x("Comptes Claude et ChatGPT", "Claude and ChatGPT accounts"), help: x("Tes apps d'IA peuvent se servir de ses mains.", "Your AI apps can borrow its hands."), words: "cowork codex abonnement subscription relier link" },
  { id: "permissions", label: x("Autorisations macOS", "macOS permissions"), help: x("Ce que macOS lui permet de faire.", "What macOS lets it do."), words: "micro microphone accessibilité reconnaissance vocale speech enregistrement écran screen" },
  { id: "app", label: x("Application", "Application"), help: x("Relancer l'accueil, ouvrir les journaux, d'où vient SkySurfing.", "Replay the welcome, open the logs, where SkySurfing comes from."), words: "à propos about version licence license skysurfing journal log moteur engine" },
]

// What macOS can hear, sent by Swift. Each language is named in itself; French and English come first: their orders need no model.
export let LOCALES: [string, string][] = [["fr-FR", "Français (France)"], ["en-US", "English (United States)"]]
export function offerLocales(heard: string[]) {
  const name = (id: string) => { const n = new Intl.DisplayNames(id, { type: "language", languageDisplay: "standard" }).of(id) ?? id; return n.charAt(0).toLocaleUpperCase(id) + n.slice(1) }
  const rank = (id: string) => (id.startsWith("fr") ? 0 : id.startsWith("en") ? 1 : 2)
  LOCALES = heard.map((id) => id.replace("_", "-")).filter((id) => /^[a-z]{2,3}-([A-Z]{2}|\d{3})$/.test(id)).map((id): [string, string] => [id, name(id)])
    .sort(([a, x], [b, y]) => rank(a) - rank(b) || x.localeCompare(y))
  SETTINGS.find((s) => s.key === "SKY_LOCALE")!.options = LOCALES.map(([v, l]) => ({ v, label: same(l) }))
}
export const instant = (locale: string) => /^(fr|en)/.test(locale)
export const PTT_KEYS: Record<string, Text> = { "61": x("Option droite", "Right Option"), "54": x("Commande droite", "Right Command"), "62": x("Contrôle droite", "Right Control"), "63": same("Fn") }

const cloud = (get: (k: string) => string) => !["native", "local"].includes(get("SKY_INTELLIGENCE_MODE"))
const local = (get: (k: string) => string) => !["native", "performance"].includes(get("SKY_INTELLIGENCE_MODE"))
const custom = (get: (k: string) => string) => get("SKY_INTELLIGENCE_MODE") === "custom"
const thinks = (get: (k: string) => string) => get("SKY_INTELLIGENCE_MODE") !== "native"
const ownServer = (get: (k: string) => string) => get("SKY_CLOUD_PROVIDER") === "custom" || get("SKY_LOCAL_PROVIDER") === "custom" || custom(get)
const handsFree = (get: (k: string) => string) => get("SKY_MODE") !== "ptt"
const dollars = { kind: "usd" as const, section: "spending" as const, def: "", unit: same("$") }

export const SETTINGS: Setting[] = [
  // ---------- voice ----------
  { key: "SKY_LOCALE", section: "voice", kind: "choice", def: "en-US", label: x("Ta langue", "Your language"), words: "langage français anglais accent locale",
    help: x("La langue que tu parles, et celle de ses réponses. En français et en anglais, les ordres courants sont immédiats et gratuits ; dans les autres langues, Claude ou ton modèle les comprend.", "The language you speak, and the one it answers in. In French and English, everyday orders are instant and free; in other languages, Claude or your model understands them."), options: LOCALES.map(([v, l]) => ({ v, label: same(l) })) },
  { key: "SKY_MODE", section: "voice", kind: "choice", def: "ptt", label: x("Quand il t'écoute", "When it listens"), words: "mains libres mot d'appel sky skysurfing réveil micro push to talk",
    help: x("Sur une touche, sur son nom, ou tout le temps.", "On a key, on its name, or all the time."), options: [
      { v: "ptt", label: x("Quand je tiens une touche", "While I hold a key"), help: x("Le micro ne sert que pendant que tu appuies.", "The microphone is used only while you press.") },
      { v: "wake", label: x("Quand je l'appelle", "When I call it"), help: x("Dis « Sky » ou « SkySurfing », puis ton ordre.", "Say “Sky” or “SkySurfing”, then your order.") },
      { v: "always", label: x("Tout le temps", "All the time"), help: x("Chaque phrase entendue peut devenir un ordre.", "Any sentence it hears may become an order.") }] },
  { key: "SKY_PTT_KEYCODE", section: "voice", kind: "choice", def: "61", label: x("La touche pour parler", "The talk key"), words: "raccourci clavier option commande fn",
    help: x("Tiens-la pendant que tu parles, relâche pour envoyer.", "Hold it while you talk, let go to send."), when: (g) => g("SKY_MODE") === "ptt", options: Object.entries(PTT_KEYS).map(([v, label]) => ({ v, label })) },
  { key: "SKY_SPEAK", section: "voice", kind: "toggle", def: "0", label: x("Répondre à voix haute", "Answer out loud"), words: "parler son synthèse vocale",
    help: x("Il dit ses réponses avec la voix de ton Mac, sans rien envoyer.", "It says its answers with your Mac's voice; nothing is sent.") },
  { key: "SKY_ONLY_MY_VOICE", section: "voice", kind: "toggle", def: "1", when: handsFree, label: x("N'obéir qu'à ma voix", "Obey only my voice"), words: "reconnaître empreinte vocale autres personnes",
    help: x("Une fois ta voix apprise, il ignore les autres. Éteint, il obéit à tout le monde.", "Once it knows your voice, it ignores others. Off, it obeys everyone.") },
  { key: "SKY_NAMES", section: "voice", kind: "text", def: "", label: x("Mots à reconnaître", "Words to recognise"), words: "noms vocabulaire dictionnaire", placeholder: "GitHub, Cotonou",
    help: x("Des noms que macOS comprend mal, séparés par des virgules.", "Names macOS gets wrong, separated by commas.") },
  { key: "SKY_STT", section: "voice", kind: "choice", def: "apple", advanced: true, label: x("Qui transcrit ta voix", "Who writes down your voice"), words: "whisper apple reconnaissance vocale transcription",
    help: x("Apple suit une langue ; Whisper les reconnaît toutes, sur ce Mac.", "Apple follows one language; Whisper detects any, on this Mac."), options: [{ v: "apple", label: same("Apple") }, { v: "whisper", label: x("Whisper (toutes les langues)", "Whisper (any language)") }] },
  { key: "SKY_VOICE", section: "voice", kind: "choice", def: "auto", advanced: true, when: handsFree, label: x("Écoute mains libres", "Hands-free listening"),
    help: x("Comment il repère la fin d'une phrase quand aucune touche n'est tenue.", "How it finds the end of a sentence when no key is held."), options: [{ v: "auto", label: x("Au son (conseillé)", "From the sound (recommended)") }, { v: "classic", label: x("Avec l'écoute d'Apple", "With Apple's listener") }] },
  { key: "SKY_AWAKE_MS", section: "voice", kind: "number", def: "300000", advanced: true, when: (g) => g("SKY_MODE") === "wake", per: 60000, min: 0, max: 60, unit: same("min"), label: x("Rester éveillé après un ordre", "Stay awake after an order"),
    help: x("Pendant ce temps, tu peux enchaîner sans redire son nom.", "Meanwhile you can go on without saying its name."), words: "veille minutes" },
  { key: "SKY_SILENCE_MS", section: "voice", kind: "number", def: "550", advanced: true, when: handsFree, min: 200, max: 3000, unit: same("ms"), label: x("Silence qui termine une phrase", "Silence that ends a sentence"),
    help: x("Plus long si tu fais des pauses, plus court pour aller vite.", "Longer if you pause, shorter to go faster.") },
  { key: "SKY_WHISPER_FALLBACK", section: "voice", kind: "toggle", def: "1", advanced: true, when: handsFree, label: x("Deuxième oreille", "Second ear"),
    help: x("Whisper réécoute la phrase quand celle d'Apple ne ressemble à aucun ordre.", "Whisper listens again when Apple's words match no order.") },

  // ---------- brain ----------
  { key: "SKY_INTELLIGENCE_MODE", section: "brain", kind: "choice", def: "", label: x("Comment il réfléchit", "How it thinks"), words: "ia modèle mode intelligence gratuit local cloud",
    help: x("Les ordres simples n'ont jamais besoin d'un modèle.", "Simple orders never need a model."), options: [
      { v: "native", label: x("Sans modèle", "No model"), help: x("Gratuit. Il ouvre, cherche, clique, fait défiler. Rien ne sort du Mac.", "Free. It opens, searches, clicks, scrolls. Nothing leaves the Mac.") },
      { v: "local", label: x("Un modèle sur ce Mac", "A model on this Mac"), help: x("Gratuit et privé, avec Ollama ou LM Studio.", "Free and private, with Ollama or LM Studio.") },
      { v: "balanced", label: x("Équilibré", "Balanced"), help: x("Le local pour les ordres rapides, le cloud pour réfléchir et rédiger.", "Local for quick orders, cloud for thinking and writing.") },
      { v: "economy", label: x("Économe", "Economy"), help: x("Le cloud le moins cher, seulement quand il le faut.", "The cheapest cloud model, only when needed.") },
      { v: "performance", label: x("Le plus capable", "Most capable"), help: x("Le meilleur modèle cloud, dans la limite de tes plafonds.", "The best cloud model, within your limits.") },
      { v: "custom", label: x("Sur mesure", "Custom"), help: x("Tu choisis le modèle de chaque genre de tâche.", "You pick the model for each kind of task.") }] },
  { key: "SKY_CLOUD_PROVIDER", section: "brain", kind: "choice", def: "", when: cloud, label: x("Fournisseur cloud", "Cloud provider"), words: "claude anthropic openai gemini deepseek openrouter groq clé api",
    help: x("Claude se connecte sans clé, depuis ton navigateur. Les autres demandent une clé API.", "Claude signs in without a key, from your browser. The others take an API key."), options: [
      { v: "", label: x("Aucun", "None") }, { v: "anthropic", label: same("Claude") }, { v: "openai", label: same("OpenAI") }, { v: "gemini", label: same("Google Gemini") }, { v: "deepseek", label: same("DeepSeek") },
      { v: "openrouter", label: same("OpenRouter") }, { v: "groq", label: same("Groq") }, { v: "custom", label: x("Mon serveur", "My own server") }] },
  { key: "SKY_LOCAL_PROVIDER", section: "brain", kind: "choice", def: "ollama", when: local, label: x("Modèles sur ce Mac", "Models on this Mac"), words: "ollama lm studio",
    help: x("L'app qui fait tourner les modèles chez toi.", "The app that runs models at home."), options: [{ v: "ollama", label: same("Ollama") }, { v: "lmstudio", label: same("LM Studio") }, { v: "custom", label: x("Mon serveur", "My own server") }] },
  { key: "SKY_CLOUD_FALLBACK", section: "brain", kind: "choice", def: "ask", when: (g) => cloud(g) && local(g), label: x("Si le modèle local n'y arrive pas", "If the local model can't do it"), words: "payant secours",
    help: x("Peut-il passer au modèle payant ?", "May it switch to the paid model?"), options: [{ v: "ask", label: x("Me demander", "Ask me") }, { v: "auto", label: x("Oui, sans demander", "Yes, without asking") }, { v: "never", label: x("Jamais", "Never") }] },
  ...(["CLOUD", "LOCAL"] as const).flatMap((where): Setting[] => (["FAST", "SMART", "VISION"] as const).map((tier): Setting => ({
    key: `SKY_${where}_${tier}_MODEL`, section: "brain", kind: "model", def: "", advanced: true, when: where === "CLOUD" ? (g) => cloud(g) && !!g("SKY_CLOUD_PROVIDER") && !custom(g) : (g) => local(g) && !custom(g), words: "modèle",
    label: tier === "FAST" ? x(`Modèle rapide (${where === "CLOUD" ? "cloud" : "ce Mac"})`, `Quick model (${where === "CLOUD" ? "cloud" : "this Mac"})`) : tier === "SMART" ? x(`Modèle de réflexion (${where === "CLOUD" ? "cloud" : "ce Mac"})`, `Thinking model (${where === "CLOUD" ? "cloud" : "this Mac"})`) : x(`Modèle qui voit (${where === "CLOUD" ? "cloud" : "ce Mac"})`, `Seeing model (${where === "CLOUD" ? "cloud" : "this Mac"})`),
    help: tier === "FAST" ? x("Pour les ordres courts. Vide : le choix conseillé.", "For short orders. Empty: the recommended one.") : tier === "SMART" ? x("Pour planifier, résumer, rédiger. Vide : le choix conseillé.", "To plan, summarise, write. Empty: the recommended one.") : x("Pour lire une image de fenêtre. Vide : le choix conseillé.", "To read a picture of a window. Empty: the recommended one."),
  }))),
  ...(["FAST", "SMART", "VISION"] as const).map((tier): Setting => ({ key: `SKY_CUSTOM_${tier}`, section: "brain", kind: "text", def: "", when: custom, placeholder: "ollama:qwen3:1.7b, anthropic:claude-haiku-5-5",
    label: tier === "FAST" ? x("Pour les ordres rapides", "For quick orders") : tier === "SMART" ? x("Pour réfléchir et rédiger", "For thinking and writing") : x("Pour lire l'écran en image", "For reading the screen as a picture"),
    help: x("Des paires fournisseur:modèle, la meilleure d'abord, séparées par des virgules.", "provider:model pairs, best first, separated by commas.") })),
  { key: "SKY_CLAUDE_EFFORT", section: "brain", kind: "choice", def: "", advanced: true, when: (g) => cloud(g) && (g("SKY_CLOUD_PROVIDER") === "anthropic" || custom(g)), label: x("Effort de Claude", "Claude's effort"),
    help: x("Plus d'effort réfléchit mieux, mais plus lentement et plus cher.", "More effort thinks better, but slower and at a higher cost."), options: [{ v: "", label: x("Automatique", "Automatic") }, { v: "low", label: x("Léger", "Low") }, { v: "medium", label: x("Moyen", "Medium") }, { v: "high", label: x("Élevé", "High") }] },
  { key: "SKY_CLAUDE_ENGINE", section: "brain", kind: "choice", def: "loop", advanced: true, when: (g) => cloud(g) && (g("SKY_CLOUD_PROVIDER") === "anthropic" || custom(g)), label: x("Moteur de Claude", "Claude engine"),
    help: x("L'API directe est la plus rapide ; l'Agent SDK est l'ancien chemin.", "The direct API is the fastest; the Agent SDK is the older path."), options: [{ v: "loop", label: x("API directe", "Direct API") }, { v: "sdk", label: same("Agent SDK") }] },
  { key: "SKY_TOOLSET", section: "brain", kind: "choice", def: "", advanced: true, when: thinks, label: x("Outils donnés au modèle", "Tools given to the model"),
    help: x("Un petit modèle s'en sort mieux avec peu d'outils.", "A small model does better with few tools."), options: [{ v: "", label: x("Selon sa taille", "By its size") }, { v: "lite", label: x("Peu d'outils", "Few tools") }, { v: "full", label: x("Tous les outils", "All tools") }] },
  { key: "SKY_INTENT", section: "brain", kind: "toggle", def: "1", advanced: true, when: local, label: x("Aider les petits modèles", "Help small models"),
    help: x("Il leur demande une intention simple au lieu d'un plan complet.", "It asks them for a simple intent instead of a full plan.") },
  { key: "SKY_OLLAMA_URL", section: "brain", kind: "url", def: "http://127.0.0.1:11434", advanced: true, when: local, label: x("Adresse d'Ollama", "Ollama address"), help: x("À changer seulement si Ollama tourne ailleurs.", "Change it only if Ollama runs elsewhere.") },
  { key: "SKY_OLLAMA_KEEP_ALIVE", section: "brain", kind: "text", def: "10m", advanced: true, when: local, placeholder: "10m", label: x("Garder le modèle en mémoire", "Keep the model in memory"), help: x("Plus long répond plus vite, mais occupe la mémoire (10m, 1h).", "Longer answers faster but uses memory (10m, 1h).") },
  { key: "SKY_OLLAMA_NUM_CTX", section: "brain", kind: "number", def: "8192", advanced: true, when: local, min: 2048, max: 262144, unit: same("tokens"), label: x("Contexte d'Ollama", "Ollama context"), help: x("Ce que le modèle garde en tête. Plus grand demande plus de mémoire.", "What the model keeps in mind. Larger needs more memory.") },
  { key: "SKY_OLLAMA_PRELOAD", section: "brain", kind: "toggle", def: "1", advanced: true, when: local, label: x("Charger le modèle au démarrage", "Load the model at start"), help: x("Le premier ordre part plus vite.", "The first order starts sooner.") },
  { key: "SKY_LMSTUDIO_URL", section: "brain", kind: "url", def: "http://127.0.0.1:1234/v1", advanced: true, when: (g) => g("SKY_LOCAL_PROVIDER") === "lmstudio" || custom(g), label: x("Adresse de LM Studio", "LM Studio address"), help: x("Celle affichée dans son onglet Developer.", "The one shown in its Developer tab.") },
  { key: "SKY_CUSTOM_URL", section: "brain", kind: "url", def: "", when: ownServer, placeholder: "http://127.0.0.1:8000/v1", label: x("Adresse de ton serveur", "Your server's address"), help: x("Tout serveur compatible OpenAI ; l'adresse finit par /v1.", "Any OpenAI-compatible server; the address ends in /v1.") },
  { key: "SKY_CUSTOM_LOCAL", section: "brain", kind: "toggle", def: "0", advanced: true, when: ownServer, label: x("Ton serveur calcule sur ce Mac", "Your server runs on this Mac"), help: x("Coche seulement si rien ne part ailleurs : il comptera comme local et gratuit.", "Only if nothing goes elsewhere: it will count as local and free.") },
  { key: "SKY_CUSTOM_STREAM_USAGE", section: "brain", kind: "toggle", def: "0", advanced: true, when: ownServer, label: x("Demander les tokens à ton serveur", "Ask your server for token counts"), help: x("Pour suivre la dépense, si ton serveur sait le faire.", "To track spending, if your server supports it.") },

  // ---------- spending ----------
  { ...dollars, key: "SKY_BUDGET_TASK_USD", label: x("Au plus par ordre", "Most per order"), words: "budget plafond limite argent prix coût", help: x("Un ordre s'arrête avant de dépasser ce montant. Vide : pas de plafond.", "An order stops before passing this amount. Empty: no limit.") },
  { ...dollars, key: "SKY_BUDGET_DAY_USD", label: x("Au plus par jour", "Most per day"), words: "budget plafond limite argent prix coût", help: x("Au-delà, il ne fait plus que les ordres gratuits jusqu'à demain. Vide : pas de plafond.", "Past it, only free orders work until tomorrow. Empty: no limit.") },
  { ...dollars, key: "SKY_BUDGET_MONTH_USD", label: x("Au plus par mois", "Most per month"), words: "budget plafond limite argent prix coût", help: x("Compté du premier au dernier jour du mois. Vide : pas de plafond.", "Counted over the calendar month. Empty: no limit.") },
  { key: "SKY_MAX_MODEL_CALLS", section: "spending", kind: "number", def: "12", advanced: true, min: 1, max: 100, unit: x("appels", "calls"), label: x("Appels au modèle par ordre", "Model calls per order"), help: x("Évite qu'un ordre tourne en rond.", "Keeps an order from going round in circles.") },
  { key: "SKY_MAX_TASK_SECONDS", section: "spending", kind: "number", def: "180", advanced: true, min: 5, max: 3600, unit: same("s"), label: x("Durée d'un ordre", "Time per order"), help: x("Passé ce délai, il s'arrête et te dit où il en est.", "Past it, it stops and tells you where it got to.") },
  { key: "SKY_PAID_WARMUP", section: "spending", kind: "toggle", def: "0", advanced: true, when: cloud, label: x("Préchauffer Claude", "Warm up Claude"), help: x("Un petit appel payant au démarrage, pour répondre plus vite ensuite.", "One small paid call at start, to answer faster afterwards.") },
  { key: "SKY_ALLOW_UNKNOWN_PRICE", section: "spending", kind: "toggle", def: "0", advanced: true, when: cloud, label: x("Accepter un prix inconnu", "Accept an unknown price"), help: x("Sinon, un modèle sans prix connu est refusé tant qu'un plafond est fixé.", "Otherwise a model with no known price is refused while a limit is set.") },
  { key: "SKY_PRICES", section: "spending", kind: "json", def: "", advanced: true, when: cloud, placeholder: '{"groq:modele":{"inPerM":0.1,"outPerM":0.3}}', label: x("Tes propres prix", "Your own prices"), help: x("En dollars par million de tokens, au format JSON.", "In dollars per million tokens, as JSON.") },

  // ---------- control ----------
  { key: "SKY_STOP_KEY", section: "control", kind: "shortcut", def: "ctrl+opt+escape", label: x("Arrêt d'urgence", "Emergency stop"), words: "stop raccourci annuler panique", help: x("Depuis n'importe quelle app, coupe tout ce qu'il est en train de faire.", "From any app, cuts everything it is doing.") },
  { key: "SKY_CURSOR_SPEED", section: "control", kind: "choice", def: "normal", label: x("Vitesse du curseur", "Cursor speed"), words: "souris rapide lent", help: x("Lent pour suivre des yeux ce qu'il fait, rapide pour gagner du temps.", "Slow to follow what it does, fast to save time."), options: [{ v: "slow", label: x("Lent", "Slow") }, { v: "normal", label: x("Normal", "Normal") }, { v: "fast", label: x("Rapide", "Fast") }] },
  { key: "SKY_PREPARE", section: "control", kind: "toggle", def: "1", advanced: true, when: thinks, label: x("Commencer avant la fin de ta phrase", "Start before you finish"), help: x("Il interroge le modèle rapide pendant que tu parles ; coupe-le pour dépenser un peu moins.", "It asks the quick model while you talk; turn it off to spend a little less.") },
  { key: "SKY_TERMINAL", section: "control", kind: "choice", def: "read", label: x("Commandes de terminal", "Terminal commands"), words: "terminal commande shell zsh git script", help: x("Dans un espace fermé : jamais tes mots de passe, jamais d'accès administrateur. Internet te demande toujours un oui.", "In a closed space: never your passwords, never admin rights. Reaching the Internet always asks you."), options: [{ v: "off", label: x("Aucune", "None") }, { v: "read", label: x("Regarder seulement", "Look only") }, { v: "full", label: x("Regarder et modifier tes dossiers", "Look and change your folders") }] },
  { key: "SKY_ALLOW_SHELL", section: "control", kind: "toggle", def: "0", advanced: true, label: x("Autoriser les commandes système", "Allow shell commands"), words: "terminal applescript script", help: x("Un modèle pourrait lancer des commandes sur ton Mac. À laisser coupé si tu hésites.", "A model could run commands on your Mac. Leave it off if in doubt.") },

  // ---------- privacy ----------
  { key: "SKY_PRIVATE_APPS", section: "privacy", kind: "text", def: "Messages, Tailscale, 1Password, Passwords, Keychain Access, Bitwarden, Dashlane", label: x("Apps privées", "Private apps"), words: "bloquer interdire mots de passe messages", help: x("Il ne les ouvre et ne les lit que si tu les nommes toi-même.", "It opens and reads them only if you name them yourself.") },
  { key: "SKY_CLOUD_SCREENSHOTS", section: "privacy", kind: "toggle", def: "0", when: cloud, label: x("Envoyer des images de fenêtres au cloud", "Send window pictures to the cloud"), words: "capture écran screenshot image", help: x("Seulement quand une fenêtre ne peut pas être lue en texte, comme un jeu ou un dessin.", "Only when a window can't be read as text, such as a game or a drawing.") },
]

export const DEFAULTS: Record<string, string> = Object.fromEntries(SETTINGS.map((s) => [s.key, s.def]))

// null when the value can be saved, else what to do about it.
export function problem(s: Setting, value: string): Text | null {
  const v = value.trim()
  if (!v) return null
  if (s.kind === "usd" && !(Number.isFinite(Number(v)) && Number(v) >= 0)) return x("Écris un montant, par exemple 0.25", "Type an amount, such as 0.25")
  if (s.kind === "number") { const n = Number(v); if (!Number.isInteger(n) || n < s.min! || n > s.max!) return x(`Écris un nombre entier entre ${s.min} et ${s.max}`, `Type a whole number from ${s.min} to ${s.max}`) }
  if (s.kind === "url") { try { if (!/^https?:$/.test(new URL(v).protocol)) throw 0 } catch { return x("L'adresse doit commencer par http:// ou https://", "The address must start with http:// or https://") } }
  if (s.kind === "json") { try { JSON.parse(v) } catch { return x("Ce n'est pas du JSON valide : vérifie les guillemets et les accolades", "Not valid JSON: check the quotes and braces") } }
  if (/^SKY_CUSTOM_(FAST|SMART|VISION)$/.test(s.key) && !v.split(",").every((p) => /^\s*(ollama|anthropic|openai|gemini|deepseek|openrouter|groq|lmstudio|custom):\S+\s*$/.test(p))) return x("Écris fournisseur:modèle, par exemple anthropic:claude-haiku-5-5", "Type provider:model, such as anthropic:claude-haiku-5-5")
  return null
}

export const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, " ")
export const found = (text: string, query: string) => { const all = plain(text); return plain(query).split(/\s+/).filter(Boolean).every((w) => all.includes(w)) }
export function matches(s: Setting, query: string): boolean {
  return found([s.label.fr, s.label.en, s.help.fr, s.help.en, s.words ?? "", s.key, ...(s.options ?? []).flatMap((o) => [o.label.fr, o.label.en])].join(" "), query)
}
