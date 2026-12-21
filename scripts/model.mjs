import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const revision = "2c4055b12046f11709e9df2c122e59ffbdc2f900";
await mkdir(".local/model", { recursive: true });
for (const name of [
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/model_quantized.onnx",
]) {
  const response = await fetch(
    "https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/" +
      revision +
      "/" +
      name,
  );
  if (!response.ok) throw Error(name + " " + response.status);
  const buf = Buffer.from(await response.arrayBuffer());
  const expected = {
    "tokenizer.json":
      "b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441",
    "tokenizer_config.json":
      "3f5961b9ac86288cccdb97f32fb848d6187c78e1603958c53f3ea1f296b7d8a2",
    "onnx/model_quantized.onnx":
      "66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc",
  };
  if (createHash("sha256").update(buf).digest("hex") !== expected[name])
    throw Error("Unexpected download: " + name);
  console.log("Verified", name);
  await writeFile(".local/model/" + name.split("/").pop(), buf);
}
