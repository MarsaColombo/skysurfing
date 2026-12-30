// French or English: the language you speak to it (SKY_LOCALE), or the Mac's until you choose.
import type { Text } from "./schema"
let french = (typeof navigator === "undefined" ? "fr" : navigator.language).startsWith("fr")
export const setLanguage = (locale: string) => { french = locale.startsWith("fr"); document.documentElement.lang = french ? "fr" : "en" }
export const isFrench = () => french
export const t = (fr: string, en: string) => (french ? fr : en)
export const tx = (text: Text) => (french ? text.fr : text.en)
export const usd = (n: number) => new Intl.NumberFormat(french ? "fr-FR" : "en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.01 ? 4 : 2 }).format(n)
// The engine calls itself SkySurfing in its own messages.
export const brand = (s: string) => s.replace(/\bSky\b/g, "SkySurfing")
