const $ = (id) => document.getElementById(id);
let judge = false;
let chatOrigin = "";
let analyticsOrigin;
let resetControl;
if (sessionStorage.getItem("resetComplete") === "yes") {
  sessionStorage.removeItem("resetComplete");
  $("resetMessage").textContent =
    "Reset complete. 2,000 fresh shipments are ready. Sign in again.";
  $("resetMessage").hidden = false;
}
if (sessionStorage.getItem("logoutWarning")) {
  sessionStorage.removeItem("logoutWarning");
  $("loginError").textContent =
    "Desk signed out. Check any separate analytics login and sign out there.";
}
async function setResetAccess(role) {
  if (role !== "operator") {
    resetControl?.remove();
    resetControl = undefined;
    return;
  }
  if (resetControl) return;
  try {
    const { mount } = await import("/desk/reset.js");
    if (!judge && !resetControl && !document.body.classList.contains("locked"))
      resetControl = mount();
  } catch {
    $("notice").textContent =
      "Reset control unavailable. Refresh to try again.";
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
    const r = await fetch("/desk/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        asJudge ? { publicJudge: true } : { password: $("password").value },
      ),
    });
    $("password").value = "";
    if (!r.ok) {
      $("loginError").textContent =
        r.status === 429
          ? "Too many attempts. Wait a minute."
          : "Sign-in failed.";
      return;
    }
    await refresh();
  } catch {
    $("loginError").textContent = "Desk unavailable. Please retry.";
  } finally {
    $("judgeLogin").disabled = $("passwordLogin").disabled = false;
  }
}
const tabs = dashboardTabs($("analytics"), "/desk/open-analytics", "Analytics");
$("logout").onclick = async () => {
  $("logout").disabled = true;
  try {
    const signOut = async (url) => {
      const r = await fetch(url, {
        method: "POST",
        credentials: "include",
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok && r.status !== 401) throw Error();
    };
    const [desk, analytics] = await Promise.allSettled([
      signOut("/desk/logout"),
      analyticsOrigin
        ? signOut(analyticsOrigin + "/desk/logout")
        : Promise.resolve(),
    ]);
    if (desk.status === "rejected") throw Error();
    if (analytics.status === "rejected")
      sessionStorage.setItem("logoutWarning", "yes");
    location.reload();
  } catch {
    $("notice").textContent = "Could not confirm desk sign-out. Please retry.";
    $("logout").disabled = false;
  }
};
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
let visible = 50,
  revision = "",
  data = [],
  selected,
  operator = false,
  busy = false,
  sequence = 0,
  signature = "";
function costs() {
  const interventions = new Set(
    data
      .filter((x) =>
        ["address", "reattempt", "payment-mode"].includes(x.outcome),
      )
      .map((x) => x.awb),
  ).size;
  $("cohort").textContent =
    "Entire pilot · " +
    data.length +
    " shipments · " +
    interventions +
    " verified interventions";
  const total = $("spend").valueAsNumber;
  const n = $("delivered").valueAsNumber;
  $("delivered").max = interventions;
  const money = (amount) =>
    amount.toLocaleString("en-IN", { style: "currency", currency: "INR" });
  const valid = Number.isFinite(total) && total >= 0;
  const rate =
    valid && Number.isInteger(n) && n > 0 && n <= interventions
      ? total / n
      : null;
  $("estimate").textContent = !$("delivered").validity.valid
    ? "Enter a whole delivery count from 0 to " + interventions
    : "Per intervention   " +
      (valid && interventions ? money(total / interventions) : "—") +
      "\nPer delivered rescue   " +
      (rate === null
        ? "—"
        : money(rate) + (rate > 10 ? " · Review costs" : " · Within target"));
}
$("costBtn").onclick = () => {
  costs();
  $("costs").showModal();
};
$("closeCost").onclick = () => $("costs").close();
$("delivered").oninput = $("spend").oninput = costs;

let detail, loading;
async function loadDetail(item) {
  if (loading?.id === item.id && loading.version === item.version) return;
  loading?.controller.abort();
  const controller = new AbortController();
  loading = { id: item.id, version: item.version, controller };
  try {
    const r = await fetch("/desk?id=" + encodeURIComponent(item.id), {
      signal: controller.signal,
    });
    if (r.status === 401) {
      location.reload();
      return;
    }
    if (!r.ok) throw Error();
    const value = await r.json();
    if (controller.signal.aborted || selected !== item.id) return;
    detail = value;
    render();
  } catch {
    if (controller.signal.aborted || selected !== item.id) return;
    $("thread").textContent = "Unable to load the conversation. ";
    const retry = document.createElement("button");
    retry.textContent = "Retry";
    retry.onclick = () => loadDetail(item);
    $("thread").append(retry);
  } finally {
    if (loading?.controller === controller) loading = undefined;
  }
}
function render() {
  if ($("costs").open) costs();
  const q = $("search").value.toLowerCase();
  const list = data.filter(
    (s) =>
      (!$("status").value || s.status === $("status").value) &&
      (!$("reason").value || s.reason === $("reason").value) &&
      [s.awb, s.brand, s.city].join(" ").toLowerCase().includes(q),
  );
  const row = list.find((x) => x.id === selected) || list[0];
  if (selected !== row?.id) {
    operator = false;
    $("message").value = "";
  }
  selected = row?.id;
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
    ["message-circle", "Contacted", list.filter((x) => x.contacted).length],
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
  const current = list.findIndex((x) => x.id === selected);
  if (current >= visible) visible = current + 1;
  $("queue").innerHTML = list
    .slice(0, visible)
    .map(
      (x) =>
        '<button class="shipment ' +
        (x === row ? "active" : "") +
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
  if (list.length > visible) {
    const more = document.createElement("button");
    more.textContent = "Show next " + Math.min(50, list.length - visible);
    more.onclick = () => {
      visible += 50;
      render();
    };
    $("queue").append(more);
  }
  $("compose").hidden = true;
  if (!row) {
    loading?.controller.abort();
    loading = detail = undefined;
    $("head").textContent = "No matching shipments";
    $("thread").innerHTML = $("detail").innerHTML = "";
    signature = "";
    return;
  }
  if (detail?.id !== row.id || detail.version < row.version) {
    signature = "";
    $("thread").textContent = "Loading conversation…";
    $("head").textContent = row.awb;
    $("detail").replaceChildren();
    loadDetail(row);
    return;
  }
  const s = detail;
  $("compose").hidden = false;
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
  const sig = s.id + s.version;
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
      "Failed attempt": s.attemptedAt
        ? new Date(s.attemptedAt).toLocaleString("en-IN", {
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
            timeZone: "Asia/Kolkata",
          }) + " IST"
        : "Unavailable",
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
    '</dl><button id="chatLink">Open customer chat ↗</button><button id="revoke">Revoke previous links</button><button class="solid" id="take">' +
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
  $("chatLink").disabled = s.status === "Opted out";
  $("revoke").style.display = judge ? "none" : "";
  $("revoke").onclick = async () => {
    if (!confirm("Disable all existing customer links for this shipment?"))
      return;
    const r = await fetch("/desk/revoke", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: s.id }),
    });
    if (!r.ok) $("notice").textContent = "Revocation failed. Please retry.";
    await refresh();
  };
  $("chatLink").onclick = async () => {
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      $("notice").textContent = "Allow pop-ups to open the chat";
      return;
    }
    popup.opener = null;
    try {
      const r = await fetch("/desk/link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: s.id }),
      });
      if (!r.ok) throw Error();
      popup.location.replace(chatOrigin + "/#" + (await r.json()).token);
    } catch {
      popup.close();
      $("notice").textContent = "Customer link unavailable.";
    }
  };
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
let refreshing = false;
async function refresh(redraw = false) {
  refreshing = true;
  const ticket = ++sequence;
  try {
    const r = await fetch("/desk?view=queue", {
      headers: revision ? { "If-None-Match": revision } : {},
    });
    if (ticket !== sequence) return;
    if (r.status === 401) {
      if (!document.body.classList.contains("locked")) location.reload();
      return;
    }
    if (r.status === 304) {
      if (ticket === sequence && !busy && redraw) render();
      return;
    }
    if (!r.ok) throw Error();
    const result = await r.json();
    if (ticket !== sequence) return;
    revision = r.headers.get("etag") || "";
    data = result.items;
    chatOrigin = result.chatOrigin;
    analyticsOrigin = result.analyticsOrigin;
    tabs.start(analyticsOrigin);
    $("analytics").hidden = !result.analyticsEnabled;
    judge = result.role === "judge";
    document.body.classList.remove("locked");
    void setResetAccess(result.role);
    $("live").textContent =
      (judge ? "Judge · " : "") +
      (result.syncError
        ? "Sync delayed"
        : result.refreshing
          ? "Syncing"
          : "● Live sandbox");
    render();
  } catch {
    if (ticket === sequence) {
      revision = "";
      $("live").textContent = "Disconnected";
      if (document.body.classList.contains("locked"))
        $("loginError").textContent = "Queue unavailable. Please retry.";
    }
  } finally {
    if (ticket === sequence) refreshing = false;
  }
}
async function act(action, text) {
  if (busy || $("compose").hidden) return;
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
      if (action === "take" || action === "release") $("status").value = "";
      operator = action === "take" || action === "operator";
      if (action === "message") $("message").value = "";
    }
  } catch {
    $("notice").textContent =
      "Action not confirmed. Check the timeline before retrying.";
  } finally {
    busy = false;
    await refresh(true);
  }
}
$("compose").onsubmit = (e) => {
  e.preventDefault();
  const msg = $(operator ? "template" : "message").value.trim();
  if (msg) act(operator ? "operator" : "message", msg);
};
$("queue").onclick = (e) => {
  const el = e.target.closest("button");
  if (el?.dataset.id) {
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
for (const id of ["search", "status", "reason"])
  $(id).oninput = () => {
    visible = 50;
    render();
  };
let checkingSession = false;
async function checkSession() {
  if (
    !analyticsOrigin ||
    checkingSession ||
    document.body.classList.contains("locked")
  )
    return;
  checkingSession = true;
  try {
    tabs.announce();
    const response = await fetch("/desk/session", {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401) {
      document.body.classList.add("locked");
      location.reload();
    }
  } finally {
    checkingSession = false;
  }
}
const pollSession = () => void checkSession().catch(() => {});
setInterval(pollSession, 3000);
window.addEventListener("focus", pollSession);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void refresh();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) pollSession();
});
async function startDesk() {
  if (location.hash.startsWith("#analytics=")) {
    const code = location.hash.slice(11);
    history.replaceState(null, "", "/");
    $("gate").hidden = true;
    try {
      const response = await fetch("/desk/session/desk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error();
    } catch {
      $("loginError").textContent =
        "The analytics link expired or is unavailable. Open Delivery desk again or sign in here.";
      return;
    } finally {
      $("gate").hidden = false;
    }
  }
  await refresh();
}
void startDesk();
setInterval(() => {
  if (
    !document.hidden &&
    !resetControl?.open() &&
    !busy &&
    !refreshing &&
    !document.body.classList.contains("locked")
  )
    refresh();
}, 12000);
