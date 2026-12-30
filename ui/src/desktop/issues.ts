// What stands between the person and a working SkySurfing, worst first, each with the one thing to do about it.
import { t, usd } from "./i18n.ts" // the extension lets Node run this file in the tests
import type { Backstage, Engine, Permissions, Values } from "./types"

export type Fix = { label: string; do: "permission" | "restart" | "logs" | "settings"; arg?: string }
export type Issue = { id: string; bad: boolean; title: string; help: string; fixes: Fix[] }
export type Facts = { engine: Engine; engineError?: string; permissions?: Permissions; get: (key: string) => string; values: Values; backstage?: Backstage }

export const needsCloud = (get: Facts["get"]) => !["", "native", "local"].includes(get("SKY_INTELLIGENCE_MODE"))
export const needsLocal = (get: Facts["get"]) => ["local", "balanced", "economy"].includes(get("SKY_INTELLIGENCE_MODE"))
export function overBudget(get: Facts["get"], b?: Backstage): "day" | "month" | null {
  if (!b) return null
  const over = (key: string, spent: number) => get(key) !== "" && spent >= Number(get(key))
  return over("SKY_BUDGET_MONTH_USD", b.spending.month) ? "month" : over("SKY_BUDGET_DAY_USD", b.spending.day) ? "day" : null
}

export function issues({ engine, permissions: p, get, backstage: b }: Facts): Issue[] {
  const out: Issue[] = []
  const add = (id: string, bad: boolean, title: string, help: string, ...fixes: Fix[]) => out.push({ id, bad, title, help, fixes })
  if (engine === "failed") add("engine", true, t("Le moteur s'est arrêté", "The engine stopped"), t("Relance-le. S'il s'arrête encore, le journal dit pourquoi.", "Start it again. If it stops once more, the log says why."),
    { label: t("Relancer", "Start again"), do: "restart" }, { label: t("Ouvrir le journal", "Open the log"), do: "logs" })
  if (p && p.accessibility !== "granted") add("accessibility", true, t("Il ne peut pas encore agir", "It can't act yet"), t("Active SkySurfing dans Accessibilité pour qu'il puisse cliquer et taper.", "Turn SkySurfing on in Accessibility so it can click and type."), { label: t("Autoriser", "Allow"), do: "permission", arg: "accessibility" })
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
  }
  if (b && needsLocal(get) && get("SKY_LOCAL_PROVIDER") === "ollama" && b.ollama.installed && !b.ollama.running) add("ollama", false, t("Ollama est fermé", "Ollama is closed"), t("Ouvre l'app Ollama : c'est elle qui fait tourner le modèle de ton Mac.", "Open the Ollama app: it runs your Mac's model."))
  return out
}
