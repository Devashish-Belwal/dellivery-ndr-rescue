import { createHash } from "node:crypto";
const limits = new Map<string, number[]>();
async function reserve(key: string, background: boolean) {
  const id = createHash("sha256").update(key).digest("hex");
  for (;;) {
    const now = Date.now();
    for (const [k, v] of limits) if (v.at(-1)! <= now - 60000) limits.delete(k);
    const calls = (limits.get(id) ?? []).filter((x) => x > now - 60000);
    if (calls.length < (background ? 22 : 30)) {
      limits.set(id, [...calls, now]);
      return;
    }
    await sleep(calls[0] + 60001 - now);
  }
}
import { z } from "zod";
import { setTimeout as sleep } from "node:timers/promises";
export type Transport = (request: Request) => Promise<Response>;
// Only locally constructed messages may be displayed in the operator timeline.
export class CarrierRejection extends Error {}
const feed = z.object({
  next_page: z.number().int().positive().nullish(),
  data: z.array(
    z.object({
      awb: z.string(),
      ndr_id: z.string(),
      attempted_at: z.string().optional(),
      reason_code: z.string(),
      brand: z.string().optional(),
      customer: z.object({
        phone: z.string().optional(),
        preferred_language: z.string().nullish(),
      }),
      address: z.object({ city: z.string() }),
    }),
  ),
});
export type Ndr = z.infer<typeof feed>["data"][number];
export class Tms {
  #key: string;
  #send: Transport;
  #onRetry?: (reason: string) => void;
  constructor(
    key: string,
    send: Transport = fetch,
    onRetry?: (reason: string) => void,
  ) {
    this.#key = key;
    this.#send = send;
    this.#onRetry = onRetry;
  }
  async #request(path: string, init: RequestInit = {}) {
    for (let i = 0; i < 4; i++) {
      if (this.#send === fetch)
        await reserve(this.#key, path.includes("per_page="));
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
      if (
        response &&
        response.status < 500 &&
        ![408, 429].includes(response.status)
      )
        throw new CarrierRejection(
          "TMS rejected request (HTTP " + response.status + ")",
        );
      const delay = Number(response?.headers.get("retry-after") ?? 0) * 1000;
      if (i < 3) {
        this.#onRetry?.(request.method + " " + (response?.status ?? "network"));
        await sleep(
          Math.max(
            Number.isFinite(delay) ? delay : 0,
            150 * 2 ** i + Math.random() * 100,
          ),
        );
      }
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
  async *pages(status: "open" | "closed" = "open") {
    let page: number | null = 1;
    const visited = new Set<number>();
    while (page !== null) {
      if (visited.has(page)) throw Error("Repeated feed cursor");
      visited.add(page);
      const response = await this.#request(
        "ndr?status=" + status + "&per_page=50&page=" + page,
      );
      const batch: z.infer<typeof feed> = feed.parse(await response.json());
      yield batch.data;
      page = batch.next_page ?? null;
    }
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
            brand: z.string().optional(),
            customer: z.object({
              phone: z.string().optional(),
              preferred_language: z.string().nullish(),
            }),
            address: z.object({ city: z.string() }),
          }),
        ),
      })
      .parse(await res.json())
      .data.find((e) => e.awb === awb);
  }
  async shipment(awb: string) {
    return (await this.#request("shipments/" + encodeURIComponent(awb))).json();
  }
  async applied(awb: string, action: string, body: Record<string, string>) {
    const shipment = await this.shipment(awb);
    switch (action) {
      case "reattempt": {
        const slot = shipment.next_attempt;
        if (slot && (slot.date !== body.date || slot.slot !== body.slot))
          throw new CarrierRejection("Conflicting booking");
        return slot?.date === body.date && slot?.slot === body.slot;
      }
      case "address":
        return Object.entries(body).every(
          ([k, v]) => shipment.address?.[k] === v,
        );
      case "payment-mode": {
        const mode = shipment.payment_mode?.toLowerCase();
        // The sandbox records link dispatch separately from settlement.
        return (
          mode === "prepaid" ||
          (mode === "prepaid_pending" &&
            Array.isArray(shipment.timeline) &&
            shipment.timeline.some(
              (entry: { event?: string }) =>
                entry?.event === "PAYMENT_LINK_SENT",
            ))
        );
      }
      case "opt-out":
        return shipment.opted_out === true;
      case "rto":
        return shipment.status === "RTO_CONFIRMED";
      default:
        return false;
    }
  }
  async serves(pin: string) {
    const res = await this.#request("pincodes/" + encodeURIComponent(pin));
    const result = z
      .object({ valid: z.boolean(), serviceable: z.boolean() })
      .parse(await res.json());
    return result.valid && result.serviceable;
  }
}
