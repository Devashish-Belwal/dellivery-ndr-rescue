import { Tokenizer } from "@huggingface/tokenizers";
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-node";

// Similarity can suggest a follow-up question. It cannot confirm or execute a write.
const examples = {
  handoff: [
    "மேலாளரிடம் பேச வேண்டும்",
    "எனக்கு ஒரு பிரதிநிதியின் உதவி தேவை",
    "I need help from your manager",
    "I need a live customer service representative",
    "Transfer me to someone from your staff",
    "Let me speak with an employee",
    "I want a person instead of this bot",
    "मुझे किसी अधिकारी से बात करनी है",
    "உங்கள் ஊழியருடன் பேச வேண்டும்",
  ],
  prepaid: [
    "May I use a credit card rather than cash?",
    "பணம் செலுத்த லிங்க் அனுப்புங்கள்",
    "मुझे ऑनलाइन पैसे देने हैं",
    "Can I settle the bill digitally?",
    "I don't have any cash, send me a payment link",
    "I'd like to pay by card before delivery",
    "I want to pay electronically",
  ],
  address: [
    "The delivery man went to my old home",
    "My delivery location is wrong",
    "The courier cannot find my building",
    "The street address needs correcting",
    "I moved to a different apartment",
    "The house number is missing",
  ],
  refusal: [
    "This package is for someone else",
    "This is not my order",
    "I no longer want this parcel",
    "This shipment isn't mine",
    "I did not place this order",
    "Send it back to the seller",
  ],
  schedule: [
    "Can you bring the package at a different time?",
    "I missed the courier",
    "I need to change the delivery date",
  ],
  incentive: [
    "Can you lower the price?",
    "I expect a refund",
    "I will only take it if you waive shipping charges",
  ],
  unknown: [
    "Yes that is right",
    "No don't do that",
    "I want information",
    "Where is my order?",
    "I have already paid",
    "I want to keep the parcel",
    "Can you call tomorrow?",
  ],
};
export type Reasoner = (text: string) => Promise<keyof typeof examples>;
export async function loadReasoner(): Promise<Reasoner> {
  const load = (file: string) =>
    JSON.parse(readFileSync(".local/model/" + file, "utf8"));
  const tokenizer = new Tokenizer(
    load("tokenizer.json"),
    load("tokenizer_config.json"),
  );
  const model = await ort.InferenceSession.create(
    ".local/model/model_quantized.onnx",
    { intraOpNumThreads: 2, interOpNumThreads: 1 },
  );
  async function embed(text: string) {
    const ids = tokenizer.encode(text).ids.slice(0, 96);
    const tensor = (values: number[]) =>
      new ort.Tensor("int64", BigInt64Array.from(values.map(BigInt)), [
        1,
        ids.length,
      ]);
    const { last_hidden_state: h } = await model.run({
      input_ids: tensor(ids),
      attention_mask: tensor(ids.map(() => 1)),
      token_type_ids: tensor(ids.map(() => 0)),
    });
    const vec = new Float32Array(h.dims[2]);
    const data = h.data as Float32Array;
    for (let i = 0; i < data.length; i++) vec[i % vec.length] += data[i];
    const length = Math.hypot(...vec) || 1;
    return vec.map((v) => v / length);
  }
  const bank: { label: keyof typeof examples; vec: Float32Array }[] = [];
  for (const [label, phrases] of Object.entries(examples))
    for (const phrase of phrases)
      bank.push({
        label: label as keyof typeof examples,
        vec: await embed(phrase),
      });
  let running = 0;
  return async (text) => {
    if (
      running >= 4 ||
      text.length > 350 ||
      text.length < 5 ||
      /\d{4}|@|https?:/i.test(text)
    )
      return "unknown";
    running++;
    try {
      const input = await embed(text);
      const candidates = bank
        .map(({ label, vec }) => ({
          label,
          score: vec.reduce((n, v, i) => n + v * input[i], 0),
        }))
        .sort((a, b) => b.score - a.score);
      const best = candidates[0];
      const second = candidates.find((c) => c.label !== best.label)!;
      return best.score >= 0.54 && best.score - second.score >= 0.07
        ? best.label
        : "unknown";
    } catch {
      return "unknown";
    } finally {
      running--;
    }
  };
}
