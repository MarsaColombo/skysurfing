// What stands between the person and a working SkySurfing, worst first, each with the one thing to do about it.
import { t, usd } from "./i18n.ts" // the extension lets Node run this file in the tests
import type { Backstage, Engine, Permissions, Values } from "./types"

export type Fix = { label: string; do: "permission" | "restart" | "logs" | "settings" | "link" | "repair" | "check" | "ollama"; arg?: string }
export type Issue = { id: string; bad: boolean; title: string; help: string; fixes: Fix[] }
export type Facts = { engine: Engine; engineError?: string; permissions?: Permissions; get: (key: string) => string; values: Values; backstage?: Backstage; brain?: Brain }
// What the chosen online model answered to one real request; undefined until it is asked.
export type Brain = "asking" | "ok" | "credit" | "auth" | "network" | "model" | "busy"

export const needsCloud = (get: Facts["get"]) => !["", "native", "local"].includes(get("SKY_INTELLIGENCE_MODE"))
export const needsLocal = (get: Facts["get"]) => ["local", "balanced", "economy"].includes(get("SKY_INTELLIGENCE_MODE"))
export function overBudget(get: Facts["get"], b?: Backstage): "day" | "month" | null {
  if (!b) return null
  const over = (key: string, spent: number) => get(key) !== "" && spent >= Number(get(key))
  return over("SKY_BUDGET_MONTH_USD", b.spending.month) ? "month" : over("SKY_BUDGET_DAY_USD", b.spending.day) ? "day" : null
}

// An account that is signed in but can't answer, and what to do about it.
export function brainIssue(brain: Brain | undefined, id: string, label: string): Issue | null {
  const again: Fix = { label: t("Vérifier", "Check"), do: "check" }, claude = id === "anthropic"
  const make = (title: string, help: string, ...fixes: Fix[]) => ({ id: "brain", bad: false, title, help, fixes })
  switch (brain) {
    case "credit": return claude
      ? make(t("Ton compte Claude n'a pas de crédit", "Your Claude account has no credit"), t("Abonné Max, Ultra ou Team ? Des crédits sont inclus chaque mois : active-les dans Facturation, sur claude.ai. Sinon, ajoute du crédit sur la Console.", "On a Max, Ultra or Team plan? Credits are included every month: claim them under Billing on claude.ai. Otherwise, add credit in the Console."),
        { label: t("Activer mes crédits", "Claim my credits"), do: "link", arg: "https://claude.ai/settings/billing" }, { label: t("Ajouter du crédit", "Add credit"), do: "link", arg: "https://platform.claude.com/spending/billing" }, again)
      : make(t(`Ton compte ${label} n'a pas de crédit`, `Your ${label} account has no credit`), t("Recharge-le sur le site du fournisseur, puis vérifie.", "Top it up on the provider's site, then check."), again)
    case "auth": return make(t(`${label} refuse la connexion`, `${label} refuses the connection`), claude ? t("Déconnecte-toi, puis connecte-toi de nouveau.", "Sign out, then sign in again.") : t("Supprime la clé, puis ajoutes-en une autre.", "Remove the key, then add another."), { label: t("Ouvrir Cerveau", "Open Brain"), do: "settings", arg: "brain" }, again)
    case "network": return make(t(`${label} ne répond pas`, `${label} doesn't answer`), t("Vérifie ta connexion Internet, puis réessaie.", "Check your Internet connection, then try again."), again)
    case "model": return make(t("Le modèle choisi ne marche pas avec ce compte", "The chosen model doesn't work with this account"), t("Choisis-en un autre dans Cerveau, Options avancées.", "Pick another in Brain, Advanced options."), { label: t("Ouvrir Cerveau", "Open Brain"), do: "settings", arg: "brain" }, again)
    case "busy": return make(t(`${label} est débordé`, `${label} is overloaded`), t("Rien à changer de ton côté. Réessaie dans un instant.", "Nothing to change on your side. Try again in a moment."), again)
    default: return null
  }
}

export function issues({ engine, permissions: p, get, backstage: b, brain }: Facts): Issue[] {
  const out: Issue[] = []
  const add = (id: string, bad: boolean, title: string, help: string, ...fixes: Fix[]) => out.push({ id, bad, title, help, fixes })
  if (engine === "failed") add("engine", true, t("Le moteur s'est arrêté", "The engine stopped"), t("Relance-le. S'il s'arrête encore, le journal dit pourquoi.", "Start it again. If it stops once more, the log says why."),
    { label: t("Relancer", "Start again"), do: "restart" }, { label: t("Ouvrir le journal", "Open the log"), do: "logs" })
  if (p && p.accessibility !== "granted") add("accessibility", true, t("Il ne peut pas encore agir", "It can't act yet"), t("Active SkySurfing dans Accessibilité pour qu'il puisse cliquer et taper.", "Turn SkySurfing on in Accessibility so it can click and type."), { label: t("Autoriser", "Allow"), do: "permission", arg: "accessibility" }, { label: t("Déjà activé ?", "Already on?"), do: "repair" })
  if (p) {
    const deaf = p.microphone !== "granted" ? "microphone" : p.speech !== "granted" ? "speech" : null
    if (deaf) add(deaf, p[deaf] === "denied", t("Il ne t'entend pas", "It can't hear you"), (deaf === "microphone" ? t("Autorise le micro.", "Allow the microphone.") : t("Autorise la reconnaissance vocale.", "Allow speech recognition.")) + " " + t("En attendant, tu peux écrire tes ordres.", "Meanwhile you can type your orders."), { label: t("Autoriser", "Allow"), do: "permission", arg: deaf })
  }
  if (p && [p.apps, p.files].includes("unasked") && p.accessibility === "granted") add("early", false, t("macOS a encore des questions", "macOS still has questions"), t("Réponds-y maintenant : sinon il te coupera au milieu d'un ordre.", "Answer them now, or it will interrupt you in the middle of an order."), { label: t("Répondre", "Answer"), do: "settings", arg: "permissions" })
  const over = overBudget(get, b)
  if (over) add("budget", false, over === "day" ? t("Plafond du jour atteint", "Today's limit reached") : t("Plafond du mois atteint", "This month's limit reached"),
    t(`Seuls les ordres gratuits marchent. Tu as dépensé ${usd(over === "day" ? b!.spending.day : b!.spending.month)}.`, `Only free orders work. You have spent ${usd(over === "day" ? b!.spending.day : b!.spending.month)}.`), { label: t("Changer le plafond", "Change the limit"), do: "settings", arg: "spending" })
  if (b && needsCloud(get)) {
    const id = get("SKY_CLOUD_PROVIDER"), provider = b.providers.find((x) => x.id === id)
    if (id && provider?.keyRequired && !provider.key) add("key", false, t(`${provider.label} n'est pas connecté`, `${provider.label} isn't connected`), t("Les ordres simples marchent ; ceux qui demandent de réfléchir attendent la connexion.", "Simple orders work; those that need thinking wait for the connection."), { label: t("Connecter", "Connect"), do: "settings", arg: "brain" })
    const wrong = provider?.key ? brainIssue(brain, id, provider.label) : null
    if (wrong) out.push(wrong)
  }
  if (b && needsLocal(get) && get("SKY_LOCAL_PROVIDER") === "ollama" && b.ollama.installed && !b.ollama.running) add("ollama", false, t("Ollama est fermé", "Ollama is closed"), t("Ouvre l'app Ollama : c'est elle qui fait tourner le modèle de ton Mac.", "Open the Ollama app: it runs your Mac's model."), { label: t("Ouvrir Ollama", "Open Ollama"), do: "ollama" })
  return out
}
