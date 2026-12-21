import { z } from "zod";
import { setTimeout as sleep } from "node:timers/promises";
export type Transport = (request: Request) => Promise<Response>;
export class Tms {
  #key: string;
  #send: Transport;
  constructor(key: string, send: Transport = fetch) {
    this.#key = key;
    this.#send = send;
  }
  async #request(path: string, init: RequestInit = {}) {
    for (let i = 0; i < 4; i++) {
      const request = new Request(
        "https://d2fx6o52qv8n2b.cloudfront.net/v1/" + path,
        {
          ...init,
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          headers: { Authorization: "Bearer " + this.#key, ...init.headers },
        },
      );
      let response: Response | undefined;
      try {
        response = await this.#send(request);
      } catch (err) {
        if (!(err instanceof TypeError || err instanceof DOMException))
          throw err;
      }
      if (response?.ok) return response;
      await response?.body?.cancel();
      if (response && response.status < 500 && response.status !== 429)
        throw new Error("TMS rejected request");
      const delay = Number(response?.headers.get("retry-after") ?? 0) * 1000;
      if (i < 3)
        await sleep(Math.max(delay, 150 * 2 ** i + Math.random() * 100));
    }
    throw new Error("TMS unavailable");
  }
  async write(
    awb: string,
    action: "reattempt" | "opt-out" | "rto" | "address" | "payment-mode",
    payload: object,
    id: string,
  ) {
    const result = await this.#request(
      "shipments/" + encodeURIComponent(awb) + "/" + action,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": id },
        body: JSON.stringify(payload),
      },
    );
    await result.body?.cancel();
  }
  async lookup(awb: string) {
    const res = await this.#request(
      "ndr?status=open&awb=" + encodeURIComponent(awb),
    );
    return z
      .object({
        data: z.array(
          z.object({
            awb: z.string(),
            ndr_id: z.string(),
            reason_code: z.string(),
            customer: z.object({ preferred_language: z.string().nullish() }),
            address: z.object({ city: z.string() }),
          }),
        ),
      })
      .parse(await res.json())
      .data.find((e) => e.awb === awb);
  }
  async serves(pin: string) {
    const res = await this.#request("pincodes/" + encodeURIComponent(pin));
    const result = z
      .object({ valid: z.boolean(), serviceable: z.boolean() })
      .parse(await res.json());
    return result.valid && result.serviceable;
  }
}
