const $ = (id) => document.getElementById(id);
const reasons = {
  ADDRESS_ISSUE: "Address issue",
  CUSTOMER_REFUSED: "Refused",
  CUSTOMER_NOT_REACHABLE: "Unreachable",
  COD_NOT_READY: "Cash unavailable",
  FUTURE_DELIVERY_REQUESTED: "New date requested",
};
for (const [code, label] of Object.entries(reasons))
  $("reason").add(new Option(label, code));
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const clock = (v) =>
  new Date(v).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
let data = [],
  selected,
  operator = false,
  busy = false,
  sequence = 0,
  signature = "";
function render() {
  const q = $("search").value.toLowerCase();
  const list = data.filter(
    (s) =>
      (!$("status").value || s.status === $("status").value) &&
      (!$("reason").value || s.reason === $("reason").value) &&
      [s.awb, s.brand, s.city].join(" ").toLowerCase().includes(q),
  );
  const s = list.find((x) => x.id === selected) || list[0];
  if (selected !== s?.id) {
    operator = false;
    $("message").value = "";
  }
  selected = s?.id;
  $("count").textContent = list.length;
  const resolved = list.filter((x) => x.resolved && x.outcome !== "opt-out");
  const rescued = resolved.filter((x) => x.outcome !== "rto");
  const durations = resolved
    .map((x) => x.resolved - x.created)
    .sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const median =
    (durations[mid] + durations[Math.floor((durations.length - 1) / 2)]) / 2;
  $("metrics").innerHTML = [
    [
      "message-circle",
      "Contacted",
      list.filter((x) => x.history.some((y) => y.role === "agent")).length,
    ],
    ["headphones", "Human support", list.filter((x) => x.owner).length],
    ["circle-check", "Resolved", resolved.length],
    [
      "trending-up",
      "Rescue rate",
      list.length
        ? Math.round((100 * rescued.length) / list.length) + "%"
        : "—",
    ],
    [
      "clock",
      "Median resolution",
      durations.length ? Math.round(median / 60000) + " min" : "—",
    ],
  ]
    .map(
      ([icon, name, n]) =>
        '<div class="metric"><img alt="" src="/icon/' +
        icon +
        '">' +
        name +
        "<b>" +
        n +
        "</b></div>",
    )
    .join("");
  $("queue").innerHTML = list
    .map(
      (x) =>
        '<button class="shipment ' +
        (x === s ? "active" : "") +
        '" data-id="' +
        x.id +
        '"><div class="rowtop">' +
        esc(x.brand) +
        '<span class="secondary">' +
        esc(x.city) +
        '</span></div><div class="secondary">' +
        esc(x.awb) +
        '</div><div class="secondary">' +
        esc(reasons[x.reason]) +
        " · " +
        esc(x.status) +
        "</div></button>",
    )
    .join("");
  $("compose").hidden = !s;
  if (!s) {
    $("head").textContent = "No matching shipments";
    $("thread").innerHTML = $("detail").innerHTML = "";
    signature = "";
    return;
  }
  $("head").innerHTML =
    "<div><b>" +
    esc(s.brand) +
    '</b><div class="secondary">' +
    esc(s.awb) +
    " · " +
    esc(s.city) +
    '</div></div><span class="tag">' +
    esc(s.status) +
    "</span>";
  const sig = s.id + s.history.length;
  if (sig !== signature) {
    signature = sig;
    $("thread").innerHTML = s.history
      .map((m) =>
        m.role === "system"
          ? '<div class="system">' + esc(m.text) + "</div>"
          : '<div class="bubble ' +
            m.role +
            '"><b>' +
            {
              agent: "Rescue assistant",
              customer: "Customer",
              operator: "Desk operator",
            }[m.role] +
            "</b>" +
            esc(m.text) +
            "<time>" +
            clock(m.at) +
            "</time></div>",
      )
      .join("");
    $("thread").scrollTop = $("thread").scrollHeight;
  }
  $("detail").innerHTML =
    "<h2>Shipment details</h2><dl>" +
    Object.entries({
      "Failure reason": reasons[s.reason],
      Language: {
        hi: "Hindi",
        ta: "Tamil",
        en: "English",
        hinglish: "Hinglish",
      }[s.locale],
      "Next action": s.pending
        ? "Checking TMS"
        : s.outcome ||
          (s.owner
            ? "Operator reply"
            : s.proposal
              ? "Confirm " + s.proposal
              : "Awaiting reply"),
    })
      .map(([k, v]) => "<dt>" + k + "</dt><dd>" + esc(v) + "</dd>")
      .join("") +
    '</dl><button class="solid" id="take">' +
    (s.owner ? "Resume assistant" : "Take over chat") +
    "</button><h2>Timeline · IST</h2>" +
    s.history
      .slice()
      .reverse()
      .map(
        (m) =>
          '<div class="event">' +
          esc(
            m.role === "system"
              ? m.text
              : {
                  agent: "Assistant replied",
                  operator: "Desk replied",
                  customer: "Message received",
                }[m.role],
          ) +
          "<time>" +
          clock(m.at) +
          "</time></div>",
      )
      .join("");
  $("take").disabled = busy || !["Active", "Human"].includes(s.status);
  $("take").onclick = () => act(s.owner ? "release" : "take");
  operator = operator && s.owner;
  $("operator").disabled = !s.owner;
  $("operator").classList.toggle("active", !!operator);
  $("customer").classList.toggle("active", !operator);
  $("message").hidden = !!operator;
  $("template").hidden = !operator;
  $("submit").disabled =
    busy || ["Opted out", "Verifying", "Closed"].includes(s.status);
}
async function refresh() {
  const ticket = ++sequence;
  try {
    const r = await fetch("/desk");
    if (!r.ok) throw Error();
    const result = await r.json();
    if (ticket !== sequence) return;
    data = result.items;
    $("live").textContent = result.refreshing ? "Syncing" : "● Live sandbox";
    render();
  } catch {
    $("live").textContent = "Disconnected";
  }
}
async function act(action, text) {
  if (busy) return;
  busy = true;
  $("notice").textContent = "";
  const id = selected;
  render();
  try {
    const r = await fetch("/desk/action", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, text, id }),
    });
    if (!r.ok) throw Error();
    if (id === selected) {
      operator = action === "take" || action === "operator";
      if (action === "message") $("message").value = "";
    }
  } catch {
    $("notice").textContent =
      "Action not confirmed. Check the timeline before retrying.";
  } finally {
    busy = false;
    await refresh();
  }
}
$("compose").onsubmit = (e) => {
  e.preventDefault();
  const msg = $(operator ? "template" : "message").value.trim();
  if (msg) act(operator ? "operator" : "message", msg);
};
$("queue").onclick = (e) => {
  const el = e.target.closest("button");
  if (el) {
    selected = el.dataset.id;
    operator = false;
    $("message").value = "";
    render();
  }
};
$("customer").onclick = () => {
  operator = false;
  render();
};
$("operator").onclick = () => {
  operator = true;
  render();
};
$("refresh").onclick = refresh;
for (const id of ["search", "status", "reason"]) $(id).oninput = render;
refresh();
setInterval(() => {
  if (!document.hidden && !busy) refresh();
}, 12000);
