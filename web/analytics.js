const $ = (id) => document.getElementById(id);
const number = (value) => value.toLocaleString("en-IN");
const money = (value) =>
  value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
const rate = (n, d) =>
  d
    ? ((100 * n) / d).toLocaleString("en-IN", { maximumFractionDigits: 2 }) +
      "%"
    : "—";
const fraction = (n, d) => number(n) + " / " + number(d);
const labels = {
  CUSTOMER_NOT_REACHABLE: "Customer unreachable",
  ADDRESS_ISSUE: "Address issue",
  FUTURE_DELIVERY_REQUESTED: "Future delivery requested",
  CUSTOMER_REFUSED: "Customer refused",
  COD_NOT_READY: "COD payment pending",
  en: "English",
  hi: "Hindi",
  ta: "Tamil",
  hinglish: "Hinglish",
  other: "Other",
  OTHER: "Other",
};
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function bar(value, total) {
  const node = document.createElement("progress");
  node.max = total || 1;
  node.value = value;
  node.setAttribute("aria-hidden", "true");
  return node;
}
function metric(label, value, detail) {
  const card = element("div", label);
  card.append(element("strong", value), element("span", detail));
  $("metrics").append(card);
}
function line(id, label, value, denominator) {
  const row = element("div", label);
  row.className = "line";
  row.append(
    element(
      "b",
      denominator === undefined
        ? number(value)
        : fraction(value, denominator) + " · " + rate(value, denominator),
    ),
  );
  if (denominator !== undefined) row.append(bar(value, denominator));
  $(id).append(row);
}
function groups(id, title, rows, total) {
  function add(...cells) {
    const row = document.createElement("div");
    row.className = "group";
    row.append(...cells);
    $(id).append(row);
  }
  add(
    ...[title, "Share", "NDRs", "Interventions"].map((label) =>
      element("span", label),
    ),
  );
  for (const item of [...rows].sort((a, b) => b.total - a.total)) {
    add(
      element("span", labels[item.code] ?? item.code),
      bar(item.total, total),
      element("span", number(item.total)),
      element(
        "b",
        number(item.interventions) +
          " · " +
          rate(item.interventions, item.total),
      ),
    );
  }
}
function calculate() {
  const deliveries = $("delivered").valueAsNumber;
  const spend = $("spend").valueAsNumber;
  const gross = deliveries * $("return-cost").valueAsNumber;
  const valid = $("calculator").matches(":valid");
  $("net").textContent = valid ? money(gross - spend) : "—";
  $("gross").textContent = valid
    ? money(gross) + " avoided − " + money(spend) + " spent"
    : "";
  $("unit").textContent = valid
    ? deliveries
      ? money(spend / deliveries) +
        " per delivery" +
        (spend > 10 * deliveries ? " · Above review threshold" : "")
      : "No deliveries to calculate unit cost."
    : "";
  $("hint").textContent =
    "Use 0–" +
    number(Number($("delivered").max)) +
    " distinct shipments with interventions and nonnegative spend.";
}
function render(d) {
  const {
    total,
    interventions,
    distinctInterventions,
    status,
    outcomes,
    evaluation: e,
  } = d;
  const inputs = ["delivered", "spend", "return-cost"].map(
    (id) => $(id)?.value,
  );
  $("report").replaceChildren($("snapshot").content.cloneNode(true));
  $("asOf").textContent =
    "As of " +
    new Date(d.asOf).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }) +
    " IST";
  metric(
    "Intervention rate",
    rate(interventions, total),
    fraction(interventions, total) + " NDRs",
  );
  metric("NDRs", number(total), "All demo records");
  metric(
    "Distinct shipments",
    number(distinctInterventions),
    "With interventions",
  );
  metric(
    "Resolution rate",
    rate(d.resolved, total),
    fraction(d.resolved, total) + " incl. returns",
  );
  groups("reasons", "Reason", d.reasons, total);
  groups("languages", "Language", d.languages, total);
  line("outcomes", "Reattempt booked", outcomes.reattempt);
  line("outcomes", "Address corrected", outcomes.address);
  line("outcomes", "Payment mode changed", outcomes.prepaid);
  line("outcomes", "Return confirmed", outcomes.rto);
  line("outcomes", "Archived", outcomes.archived);
  line("outcomes", "Other, including open cases", outcomes.other);
  line("activity", "Agent message posted", d.contacted, total);
  line("activity", "Customer replied", d.replied, total);
  line("activity", "Reminder flagged", d.reminded, total);
  $("duration").textContent =
    "Median time from case creation to resolution across valid intervals · " +
    (d.medianMinutes === null
      ? "Unavailable"
      : number(d.medianMinutes) + " min");
  line("status", "Active", status.active, total);
  line("status", "Human review", status.human, total);
  line("status", "Verifying", status.verifying, total);
  line("status", "Closed", status.closed, total);
  line("status", "Opted out", status.optedOut, total);
  $("sample").textContent =
    fraction(e.sample.passed, e.sample.total) +
    " passed across " +
    number(e.sample.groups) +
    " distinct conversation sequences.";
  for (const item of e.languages)
    line("replay", labels[item.code] ?? item.code, item.passed, item.total);
  line("tests", "Initial holdout", e.initial.passed, e.initial.total);
  line("tests", "Follow-up holdout", e.followUp.passed, e.followUp.total);
  line("tests", "Regression replay", e.regression.passed, e.regression.total);
  $("revision").textContent = "Replay revision · " + e.revision;
  $("delivered").max = distinctInterventions;
  if (inputs[0] !== undefined)
    [$("delivered").value, $("spend").value, $("return-cost").value] = inputs;
  $("calculator").oninput = calculate;
  $("calculator").onsubmit = (event) => event.preventDefault();
  calculate();
}
let generation = 0;
function lock(message = "") {
  generation++;
  tabs.stop();
  $("dashboard").hidden = true;
  $("report").replaceChildren();
  $("asOf").textContent = "";
  $("gate").hidden = false;
  $("loginError").textContent = message;
}
const request = (path, options) =>
  fetch("/desk/" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    ...options,
  });
const submit = $("passwordLogin");
let checking = false;
async function checkSession() {
  if (checking || $("dashboard").hidden) return;
  checking = true;
  tabs.announce();
  const current = generation;
  try {
    const r = await request("session", { signal: AbortSignal.timeout(5000) });
    if (current === generation && !r.ok)
      lock(
        r.status === 401
          ? "Signed out. Sign in again."
          : "Could not verify session. Reload to retry.",
      );
  } catch {
    if (current === generation)
      lock("Could not verify session. Reload to retry.");
  } finally {
    checking = false;
  }
}
setInterval(checkSession, 3000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void checkSession();
});
window.addEventListener("focus", checkSession);
window.addEventListener("pagehide", () => lock());
async function refresh() {
  const current = generation;
  $("judgeLogin").disabled =
    $("refresh").disabled =
    submit.disabled =
    $("logout").disabled =
      true;
  $("error").textContent = $("loginError").textContent = "";
  $("refresh").lastChild.textContent = "Refreshing…";
  try {
    const response = await request("analytics");
    if ([401, 403].includes(response.status))
      return lock($("gate").hidden ? "Session expired. Sign in again." : "");
    if (!response.ok) throw Error();
    const data = await response.json();
    if (current !== generation) return;
    render(data);
    tabs.start(deskOrigin);
    $("gate").hidden = true;
    $("dashboard").hidden = false;
  } catch {
    $($("gate").hidden ? "error" : "loginError").textContent =
      "Could not load analytics. Please try again.";
  } finally {
    $("refresh").lastChild.textContent = "Refresh";
    $("judgeLogin").disabled =
      $("refresh").disabled =
      submit.disabled =
      $("logout").disabled =
        false;
  }
}
$("judgeLogin").onclick = () => signIn(true);
$("login").onsubmit = (event) => {
  event.preventDefault();
  return signIn(false);
};
async function signIn(asJudge) {
  if ($("passwordLogin").disabled) return;
  $("judgeLogin").disabled = $("passwordLogin").disabled = true;
  $("loginError").textContent = "";
  try {
    const response = await request("login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        asJudge ? { publicJudge: true } : { password: $("password").value },
      ),
    });
    if (!response.ok) {
      $("loginError").textContent =
        response.status === 429
          ? "Too many attempts. Wait a minute."
          : "Sign-in failed. Try again.";
      return;
    }
    await refresh();
  } catch {
    $("loginError").textContent = "Sign-in unavailable. Please try again.";
  } finally {
    $("password").value = "";
    $("judgeLogin").disabled = submit.disabled = false;
  }
}
$("openDesk").hidden = !deskOrigin;
const tabs = dashboardTabs($("openDesk"), "/desk/open-desk", "Delivery desk");
$("logout").onclick = async () => {
  $("logout").disabled = $("refresh").disabled = true;
  try {
    const signOut = async (url) => {
      const response = await fetch(url, {
        method: "POST",
        credentials: "include",
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok && response.status !== 401) throw Error();
    };
    if (deskOrigin) await signOut(deskOrigin + "/desk/logout");
    await signOut("/desk/logout");
    lock();
    $("password").focus();
  } catch {
    $("error").textContent = "Sign-out failed. Please retry.";
  } finally {
    $("logout").disabled = $("refresh").disabled = false;
  }
};
$("refresh").onclick = refresh;
window.addEventListener("pageshow", (event) => {
  if (event.persisted) refresh();
});
async function start() {
  if (!location.hash.startsWith("#desk=")) return refresh();
  const code = location.hash.slice(6);
  history.replaceState(null, "", "/");
  $("gate").hidden = true;
  try {
    const response = await fetch("/desk/session/analytics", {
      signal: AbortSignal.timeout(8000),
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) throw Error();
    await refresh();
    if ($("dashboard").hidden) lock("Could not load analytics. Please reload.");
  } catch {
    lock(
      "The desk link expired or is unavailable. Open Analytics from the desk again or sign in here.",
    );
  }
}
void start();
