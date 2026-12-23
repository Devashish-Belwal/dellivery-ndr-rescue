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
  if (
    /\p{Script=Tamil}|\b(?:naalai|naalaikku|naaliku|kaalai|maalai|mathiyam|aama|seri)\b/iu.test(
      text,
    )
  )
    return "ta";
  if (/\p{Script=Devanagari}/u.test(text)) return "hi";
  if (
    /\b(kal|parso[n]?|haan|subah|shaam|dopahar|aaj|bhejna|bhai|karo|chahiye|nahi)\b/i.test(
      text,
    )
  )
    return "hinglish";
  return /tomorrow|today|morning|evening|afternoon/i.test(text) ? "en" : last;
}

export const confirmed =
  /^(?:yes(?:,? (?:correct|please))?|confirm(?:ed)?|please confirm|haan(?: sahi hai| ji)?|(?:जी )?हाँ(?:,? सही है| जी)?|हां|ठीक है|ஆம்(?:,? சரி)?|ஆமாம்|சரி|aama|seri)[.!।]*$/i;
export type Draft = { date?: string; slot?: keyof typeof copy.en.slots };
export function dateAt(now: Date, offset: number) {
  return new Date(now.getTime() + 19800000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function normalize(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[०-९௦-௯]/g, (c) =>
      String(c.charCodeAt(0) - (c >= "௦" ? 3046 : 2406)),
    )
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
const days = [
  /\btoday\b|\baaj\b|आज|இன்று|innaiku/i,
  /\btomorrow\b|\btmrw?|tomorow|tomorrow\b|\bkal\b|कल|நாளை|naalai|naaliku/i,
  /day after tomorrow|parso|परसों|மறுநாள்|marunaal/i,
  /in (?:3|three) days|तीन दिन बाद|மூன்று நாட்களில்/i,
];
const slots = {
  morning: /morning|subah|savere|सुबह|सवेरे|காலை|kaalai/i,
  afternoon:
    /after lunch|lunch ?time|noon|afternoon|dopahar|dopaher|dopehar|दोपहर|மதியம்|பிற்பகல்|mathiyam/i,
  evening: /evening|shaam|sham|शाम|மாலை|maalai/i,
};
export const askTime = {
  en: [
    "Which day works for you?",
    "Morning, afternoon or evening?",
    "Choose today or the next three days, excluding Sundays.",
  ],
  hi: [
    "कौन सा दिन ठीक रहेगा?",
    "किस समय आना है, सुबह, दोपहर या शाम?",
    "आज से अगले तीन दिनों तक कोई दिन चुनें। रविवार को डिलीवरी नहीं होती।",
  ],
  ta: [
    "எந்த நாள் வேண்டும்?",
    "காலை, மதியம் அல்லது மாலை?",
    "இன்று முதல் மூன்று நாட்களுக்குள் ஞாயிறு தவிர ஒரு நாளைத் தேர்ந்தெடுக்கவும்.",
  ],
  hinglish: [
    "Kaunsa din theek hai?",
    "Subah, dopahar ya shaam?",
    "Aaj se agle teen din tak koi din chunein. Sunday ko delivery nahi hoti.",
  ],
};
export function schedule(text: string, now: Date, draft: Draft = {}) {
  text = text.replace(
    /\bnahi (?:tha|thi|the)\b|\b(?:was|were) not (?:home|available)\b/gi,
    "",
  );
  text = text.replace(/\bbefore (?:noon|midday|lunch)\b/gi, "morning");
  // An unpunctuated correction needs an explicit positive preference.
  if (/^nahin?\s+.+\b(?:sahi|better|theek|thik)\b/i.test(text))
    text = text.replace(/^nahin?\s+/i, "");
  // A negated first clause can be replaced by an explicit, complete alternative.
  const alternative = text.match(
    /^(?:(?:kal|aaj|parso|tomorrow|today|कल|आज)\s+)?(?:nahi|nahin|नहीं|doesn't work|no|இல்லை)[,;]\s*(.+)$/i,
  );
  if (
    alternative &&
    days.some((d) => d.test(alternative[1])) &&
    Object.values(slots).some((re) => re.test(alternative[1]))
  )
    text = alternative[1];
  const invalid = () => ({ draft: {} as Draft, prompt: 2 });
  const all = Array.from({ length: 4 }, (_, i) => dateAt(now, i));
  const explicit = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const offsets = days.flatMap((re, i) =>
    re.test(
      text.replace(/day after tomorrow|நாளை மறுநாள்|naalai marunaal/gi, ""),
    )
      ? [i]
      : [],
  );
  if (days[2].test(text) && !offsets.includes(2)) offsets.push(2);
  const weekdays = [
    /\bsun(day)?\b|रविवार|ஞாயிறு/i,
    /\bmon(day)?\b|सोमवार|திங்கள்/i,
    /\btue(sday)?\b|मंगलवार|செவ்வாய்/i,
    /\bwed(nesday)?\b|बुधवार|புதன்/i,
    /\bthu(rsday)?\b|गुरुवार|வியாழன்/i,
    /\bfri(day)?\b|शुक्रवार|வெள்ளி/i,
    /\bsat(urday)?\b|शनिवार|சனி/i,
  ];
  for (const [n, pattern] of weekdays.entries())
    if (pattern.test(text)) {
      const offset = all.findIndex((d) => new Date(d).getUTCDay() === n);
      if (offset < 0) return invalid();
      if (!offsets.includes(offset)) offsets.push(offset);
    }
  if (
    (text.match(/\d{4}-\d{2}-\d{2}/g)?.length ?? 0) > 1 ||
    /next week|last week|next (?:mon|tue|wed|thu|fri|sat|sun)|yesterday|नहीं|நேற்று/i.test(
      text,
    )
  )
    return invalid();
  const matches = (Object.keys(slots) as (keyof typeof slots)[]).filter((k) =>
    slots[k].test(text),
  );
  if (
    offsets.length + Number(!!explicit) > 1 ||
    matches.length > 1 ||
    /\b(?:no(?! idea)|not|don't|can't|cannot|won't|doesn't|cancel|nahin?|yesterday|sunday)\b|मत |வேண்டாம்|இல்லை|रविवार|ஞாயிறு/i.test(
      text,
    )
  )
    return invalid();
  if (!explicit && !offsets.length && !matches.length)
    return { draft: {} as Draft, prompt: -1 };
  const date = explicit ?? all[offsets[0]] ?? draft.date;
  const slot = matches[0] ?? draft.slot;
  if (date && (!all.includes(date) || new Date(date).getUTCDay() === 0))
    return invalid();
  return { draft: { date, slot }, prompt: !date ? 0 : !slot ? 1 : -1 };
}
