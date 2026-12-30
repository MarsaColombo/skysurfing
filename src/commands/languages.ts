// Every language macOS can hear. The orders done instantly, without a model, are French and English; in any other
// language the model does the understanding. Yes, no and stop never wait for a model: here they are, in every language.
const LOCALE = () => process.env.SKY_LOCALE || "en-US";
// The language they speak, named in English for the model, when it is neither French nor English.
export function otherLanguage(locale = LOCALE()): string | undefined {
  if (/^(fr|en)(?![a-z])/i.test(locale)) return undefined;
  try { return new Intl.DisplayNames("en", { type: "language" }).of(locale.replace("_", "-")); } catch { return undefined; }
}

// Its name as the recognisers of other languages write it: "スカイSafariを開いて", "Sky打开", "Skype открой".
export const NAME_ELSEWHERE = /^\s*(?:(?:sky|skype)(?:[ -]?surfing)?(?![a-z])|скайп?(?!\p{L})|スカイ|스카이|سكاي(?!\p{L})|स्काई|סקיי?(?!\p{L})|σκάι(?!\p{L})|สกาย|斯凯)[\s\p{P}]*/iu;

const WORDS: Record<string, [yes: string, no: string, stop: string]> = {
  ar: ["نعم|أجل|ايوه|أيوه", "لا", "توقف|قف|إلغاء|الغاء"], ca: ["sí|si|d'acord", "no", "atura|para|cancel·la"], cs: ["ano|jo", "ne", "stop|zastav|zruš|přestaň"],
  da: ["ja", "nej", "stop|annuller"], de: ["ja|jawohl|ja bitte", "nein", "stopp|stop|halt|abbrechen|hör auf"], el: ["ναι", "όχι", "σταμάτα|στοπ|ακύρωση"],
  es: ["sí|si|vale|claro", "no", "para|alto|detente|cancela|cancelar|basta"], fi: ["kyllä|joo", "ei", "seis|lopeta|peruuta"], he: ["כן", "לא", "עצור|תעצור|בטל"],
  hi: ["हाँ|हां|जी हाँ|haan|han", "नहीं|nahin|nahi", "रुको|रुक जाओ|बंद करो|रद्द करो|ruko|bas"], hr: ["da", "ne", "stani|stop|prekini|odustani"], hu: ["igen", "nem", "állj|stop|mégse"],
  id: ["ya|iya", "tidak|nggak", "berhenti|stop|batal|batalkan"], it: ["sì|si|va bene", "no", "fermati|ferma|stop|basta|annulla"], ja: ["はい|うん|ええ", "いいえ|いや|だめ", "止めて|やめて|ストップ|止まれ|キャンセル"],
  ko: ["네|예|응", "아니요|아니오|아니", "멈춰|그만|중지|취소|정지"], ms: ["ya", "tidak|tak", "berhenti|batal"], nb: ["ja", "nei", "stopp|avbryt"], nl: ["ja", "nee", "stop|hou op|annuleer|annuleren"],
  pl: ["tak", "nie", "stop|przestań|anuluj|zatrzymaj"], pt: ["sim|claro", "não|nao", "para|pare|parar|cancela|cancelar"], ro: ["da", "nu", "stop|oprește|oprește-te|anulează"],
  ru: ["да|ага", "нет", "стоп|остановись|хватит|отмена|отмени"], sk: ["áno|hej", "nie", "stop|zastav|zruš|prestaň"], sv: ["ja", "nej", "stopp|stoppa|avbryt|sluta"],
  th: ["ใช่|ใช่ครับ|ใช่ค่ะ|ตกลง", "ไม่|ไม่ใช่", "หยุด|ยกเลิก"], tr: ["evet", "hayır", "dur|iptal|iptal et"], uk: ["так", "ні", "стоп|зупинись|досить|скасуй"], vi: ["có|vâng|đồng ý", "không", "dừng|dừng lại|hủy"],
  zh: ["是|是的|好|好的|对|對|可以", "不|不是|不要|不行", "停|停止|停下|取消"],
};
WORDS.yue = WORDS.wuu = WORDS.zh; WORDS.no = WORDS.nb;

// "Sí.", "停止", "Sky, stopp": said alone, as the word the rest of the code knows. Anything longer is left as it was: a yes
// with something after it isn't a plain yes.
export function plainWord(raw: string, locale = LOCALE()): string {
  const words = WORDS[locale.split(/[-_]/)[0].toLowerCase()];
  if (!words) return raw;
  const said = raw.toLowerCase().replace(/’/g, "'").replace(NAME_ELSEWHERE, "").replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");
  const at = words.findIndex((w) => w.split("|").includes(said));
  return at < 0 ? raw : ["oui", "non", "stop"][at];
}
