import type { Session } from "./app.ts";
import type { Store } from "./store.ts";

const reasons = [
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
];
const languages = ["en", "hi", "hinglish", "ta"];

function status(s: Session) {
  if (s.stopped) return "optedOut";
  if (s.pending) return "verifying";
  if (s.done) return "closed";
  return s.owner ? "human" : "active";
}
function outcome(s: Session) {
  if (!s.done || s.pending) return "other";
  switch (s.outcome) {
    case "payment-mode":
      return "prepaid";
    case "reattempt":
    case "address":
    case "rto":
    case "archived":
      return s.outcome;
    default:
      return "other";
  }
}

// Retain only version metadata and fields needed for counts, deduplication and timing.
function project(s: Session, store: Store) {
  const action = outcome(s);
  const intervention =
    action === "address" || action === "reattempt" || action === "prepaid";
  const elapsed = s.resolved === undefined ? NaN : s.resolved - s.created;
  return {
    id: s.id,
    version: s.version,
    status: status(s),
    outcome: action,
    shipment: intervention ? store.fingerprint(s.awb) : undefined,
    duration:
      (intervention || action === "rto") &&
      Number.isFinite(elapsed) &&
      elapsed >= 0
        ? elapsed
        : null,
    contacted: s.history.some((m) => m.role === "agent"),
    replied: s.history.some((m) => m.role === "customer"),
    reminded: !!s.reminded,
    reason: reasons.includes(s.reason) ? s.reason : "OTHER",
    language: languages.includes(s.locale) ? s.locale : "other",
  } as const;
}
type Row = ReturnType<typeof project>;

function breakdown(rows: Row[], key: "reason" | "language", codes: string[]) {
  const counts = new Map(
    codes.map((code) => [code, { code, total: 0, interventions: 0 }]),
  );
  for (const row of rows) {
    const code = row[key];
    const group = counts.get(code) ?? { code, total: 0, interventions: 0 };
    group.total++;
    if (row.shipment) group.interventions++;
    counts.set(code, group);
  }
  return [...counts.values()];
}

function aggregate(rows: Row[], at: number) {
  const status = { active: 0, human: 0, verifying: 0, closed: 0, optedOut: 0 };
  const outcomes = {
    reattempt: 0,
    address: 0,
    prepaid: 0,
    rto: 0,
    archived: 0,
    other: 0,
  };
  const shipments = new Set<string>();
  const durations: number[] = [];
  let contacted = 0,
    replied = 0,
    reminded = 0;
  for (const row of rows) {
    status[row.status]++;
    outcomes[row.outcome]++;
    if (row.shipment) shipments.add(row.shipment);
    if (row.duration !== null) durations.push(row.duration);
    if (row.contacted) contacted++;
    if (row.replied) replied++;
    if (row.reminded) reminded++;
  }
  durations.sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const medianMinutes = durations.length
    ? (durations[mid] + durations[Math.floor((durations.length - 1) / 2)]) /
      120000
    : null;
  const interventions =
    outcomes.reattempt + outcomes.address + outcomes.prepaid;
  return {
    asOf: new Date(at).toISOString(),
    total: rows.length,
    interventions,
    distinctInterventions: shipments.size,
    resolved: interventions + outcomes.rto,
    contacted,
    replied,
    medianMinutes,
    reminded,
    status,
    outcomes,
    reasons: breakdown(rows, "reason", reasons),
    languages: breakdown(rows, "language", languages),
  };
}

type Snapshot = ReturnType<typeof aggregate>;
type Cache = {
  tenant: string;
  rows: Row[];
  expires: number;
  value?: Snapshot;
  pending?: Promise<Snapshot>;
};

export function createAnalytics(store: Store, now: () => number = Date.now) {
  let current: Cache | undefined;
  return async (tenant: string) => {
    // Replacing the entire slot also isolates reads still running during a demo reset.
    if (current?.tenant !== tenant) current = { tenant, rows: [], expires: 0 };
    const slot = current;
    if (slot.value && now() < slot.expires) return slot.value;
    slot.pending ??= store
      .projectList(tenant, slot.rows, (s) => {
        if (s.tenant !== tenant) throw new Error("Analytics tenant mismatch");
        return project(s, store);
      })
      .then((rows) => {
        const at = now();
        const value = aggregate(rows, at);
        slot.rows = rows;
        slot.value = value;
        slot.expires = at + 10000;
        return value;
      })
      .finally(() => {
        slot.pending = undefined;
      });
    return slot.pending;
  };
}
