export const copy = {
  en: {
    ask: "Which day and slot work for delivery?",
    confirm: "Confirm delivery",
    slots: { morning: "morning", afternoon: "afternoon", evening: "evening" },
    done: "Delivery scheduled.",
    stop: "You are opted out.",
  },
  hi: {
    ask: "डिलीवरी किस दिन और किस समय चाहिए?",
    confirm: "क्या इस समय डिलीवरी तय कर दूँ",
    slots: { morning: "सुबह", afternoon: "दोपहर", evening: "शाम" },
    done: "डिलीवरी तय हो गई है।",
    stop: "अब आपको संदेश नहीं भेजे जाएँगे।",
  },
  ta: {
    ask: "எந்த நாள், எந்த நேரத்தில் டெலிவரி வேண்டும்?",
    confirm: "இந்த நேரத்தில் டெலிவரி செய்யலாமா",
    slots: { morning: "காலை", afternoon: "மதியம்", evening: "மாலை" },
    done: "டெலிவரி திட்டமிடப்பட்டது.",
    stop: "இனி உங்களுக்கு செய்திகள் அனுப்பப்படாது.",
  },
  hinglish: {
    ask: "Delivery kis din aur kis time chahiye?",
    confirm: "Delivery confirm kar doon",
    slots: { morning: "subah", afternoon: "dopahar", evening: "shaam" },
    done: "Delivery schedule ho gayi hai.",
    stop: "Ab messages nahi aayenge.",
  },
};
export type Language = keyof typeof copy;
export function language(text: string, last: Language): Language {
  if (/\p{Script=Tamil}/u.test(text)) return "ta";
  if (/\p{Script=Devanagari}/u.test(text)) return "hi";
  if (/\b(kal|parso|haan|subah|shaam|dopahar|aaj|bhejna)\b/i.test(text))
    return "hinglish";
  return /tomorrow|today|morning|evening|afternoon/i.test(text) ? "en" : last;
}
export function schedule(text: string) {
  const days = /day after tomorrow|parso|परसों|மறுநாள்/i.test(text)
    ? 2
    : /tomorrow|\bkal\b|कल|நாளை/i.test(text)
      ? 1
      : /today|aaj|आज|இன்று/i.test(text)
        ? 0
        : null;
  const slot = /morning|subah|सुबह|காலை/i.test(text)
    ? "morning"
    : /afternoon|dopahar|दोपहर|மதியம்/i.test(text)
      ? "afternoon"
      : /evening|shaam|शाम|மாலை/i.test(text)
        ? "evening"
        : null;
  if (
    days === null ||
    !slot ||
    /\b(no|not|don't|cancel)\b|मत |வேண்டாம்/i.test(text)
  )
    return null;
  return { days, slot } as const;
}
export const confirmed =
  /^(yes(,? correct)?|haan( sahi hai)?|हाँ(,? सही है)?|ஆம்(,? சரி)?)[.!।]*$/i;
