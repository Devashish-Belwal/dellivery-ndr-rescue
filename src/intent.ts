// Character n-gram nearest-neighbor classifier. Only non-mutating intents.
const corpus = {
  handoff: [
    "speak to a human",
    "talk to a real person",
    "speak with a support agent",
    "human agent",
    "customer care",
    "talk to your team",
    "connect me to someone",
    "live support",
    "agent se baat karni hai",
    "मुझे किसी इंसान से बात करनी है",
    "कस्टमर केयर से बात",
    "ஒருவரிடம் பேச வேண்டும்",
    "வாடிக்கையாளர் சேவை",
    "agent kitta pesanum",
    "insaan se baat",
    "किसी व्यक्ति से बात",
    "மனித உதவி",
  ],
  abuse: [
    "useless idiots",
    "worst company",
    "go to hell",
    "pagal ho",
    "bekaar ho",
    "बेकार हो",
    "பயனற்றவர்கள்",
    "stop wasting my time",
  ],
  incentive: [
    "money back",
    "paise wapas",
    "रिफंड",
    "பணம் திரும்ப",
    "இலவச டெலிவரி",
    "refund",
    "discount",
    "reduce the price",
    "free shipping",
    "free delivery",
    "छूट",
    "தள்ளுபடி",
  ],
  other: [
    "cricket score",
    "recommend a phone",
    "aaj match",
    "आज मैच",
    "இன்று மேட்ச்",
    "weather today",
  ],
};
function vector(text: string) {
  const s =
    " " +
    text
      .normalize()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}]+/gu, " ")
      .trim() +
    " ";
  return new Set(
    Array.from({ length: s.length - 2 }, (_, i) => s.slice(i, i + 3)),
  );
}
const examples = Object.entries(corpus).flatMap(([intent, list]) =>
  list.map((v) => ({ intent, features: vector(v) })),
);
export function predict(text: string) {
  const features = vector(text);
  let best = 0.34,
    label = "unknown";
  for (const row of examples) {
    let hits = 0;
    for (const f of row.features) if (features.has(f)) hits++;
    const score = hits / Math.sqrt(features.size * row.features.size);
    if (score > best) {
      best = score;
      label = row.intent;
    }
  }
  return label;
}
export const responses = {
  en: [
    "I’ve asked the delivery team to take over.",
    "Sorry for the trouble. I’ll close this chat. The delivery desk can help if needed.",
    "I can’t offer refunds, discounts or free delivery. Would you prefer another delivery or a return?",
    "I can help with this shipment.",
  ],
  hi: [
    "हमारी टीम अब आपकी मदद करेगी।",
    "असुविधा के लिए खेद है। बातचीत यहीं समाप्त करते हैं। ज़रूरत पर डिलीवरी टीम से संपर्क करें।",
    "छूट या रिफंड नहीं दे सकते। दोबारा डिलीवरी चाहिए या वापसी?",
    "मैं इस डिलीवरी में मदद कर सकता हूँ।",
  ],
  hinglish: [
    "Delivery team ab aapki help karegi.",
    "Takleef ke liye sorry. Chat band kar rahe hain. Zarurat ho toh delivery team se baat karein.",
    "Discount ya refund nahi de sakte. Delivery dobara chahiye ya return?",
    "Main is delivery mein help kar sakta hoon.",
  ],
  ta: [
    "எங்கள் குழு உதவும்.",
    "சிரமத்திற்கு மன்னிக்கவும். உரையாடலை முடிக்கிறேன். தேவைப்பட்டால் டெலிவரி குழுவை அணுகவும்.",
    "தள்ளுபடி அல்லது பணத்தைத் திருப்பித் தர முடியாது. மீண்டும் டெலிவரி வேண்டுமா அல்லது திருப்பி அனுப்பவா?",
    "இந்த டெலிவரிக்கு உதவ முடியும்.",
  ],
};
