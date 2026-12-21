const $ = (id) => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem("chat");
if (token) {
  sessionStorage.setItem("chat", token);
  history.replaceState(null, "", "/");
}
const words = {
  en: [
    "Delivery assistant",
    "Delivery team",
    "Write a message",
    "Tomorrow morning",
    "Tomorrow afternoon",
    "Tomorrow evening",
    "Yes, correct",
    "Speak to a human",
    "Send STOP to opt out",
    "Chat closed",
    "Delivery help",
  ],
  hi: [
    "डिलीवरी सहायक",
    "डिलीवरी टीम",
    "संदेश लिखें",
    "कल सुबह",
    "कल दोपहर",
    "कल शाम",
    "हाँ, सही है",
    "किसी व्यक्ति से बात",
    "संदेश रोकने के लिए STOP भेजें",
    "बातचीत समाप्त",
    "डिलीवरी सहायता",
  ],
  hinglish: [
    "Delivery assistant",
    "Delivery team",
    "Message likhiye",
    "Kal subah",
    "Kal dopahar",
    "Kal shaam",
    "Haan sahi hai",
    "Insaan se baat",
    "Band karne ke liye STOP bhejiye",
    "Chat band hai",
    "Delivery help",
  ],
  ta: [
    "டெலிவரி உதவியாளர்",
    "டெலிவரி குழு",
    "செய்தி எழுதவும்",
    "நாளை காலை",
    "நாளை மதியம்",
    "நாளை மாலை",
    "ஆம், சரி",
    "மனித உதவி",
    "நிறுத்த STOP அனுப்பவும்",
    "உரையாடல் முடிந்தது",
    "டெலிவரி உதவி",
  ],
};
let last,
  busy = false,
  waiting = false,
  choice;
function render(s) {
  const lang = choice || s.locale,
    w = words[lang];
  $("lang").value = lang;
  document.documentElement.lang = lang === "hinglish" ? "hi-Latn" : lang;
  $("state").textContent = s.closed ? w[9] : s.owner ? w[1] : w[10];
  $("message").placeholder = w[2];
  $("brand").textContent = s.brand;
  $("awb").textContent = "AWB •••• " + s.ending;
  $("note").textContent = s.closed ? w[9] : w[8];
  const pane = $("messages");
  const scroll = !last || last.messages.length !== s.messages.length;
  pane.replaceChildren();
  for (const m of s.messages) {
    const row = document.createElement("article");
    row.className = m.role;
    if (m.role !== "customer") {
      const label = document.createElement("b");
      label.textContent = m.role === "agent" ? w[0] : w[1];
      row.append(label);
    }
    row.append(document.createTextNode(m.text));
    const date = document.createElement("time");
    date.textContent =
      new Date(m.at).toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }) + " IST";
    row.append(date);
    pane.append(row);
  }
  if (scroll) pane.scrollTop = pane.scrollHeight;
  $("quick").replaceChildren();
  const sunday = new Date(Date.now() + 19800000 + 86400000).getUTCDay() === 0;
  const options = s.confirm
    ? [6, 7]
    : sunday || s.reason === "ADDRESS_ISSUE"
      ? [7]
      : [3, 4, 5, 7];
  if (!s.owner && !s.closed && !s.pending)
    for (const i of options) {
      const el = document.createElement("button");
      el.textContent = w[i];
      el.onclick = () => sync(w[i]);
      $("quick").append(el);
    }
  $("message").disabled = $("send").disabled = s.closed;
  last = s;
}
let revision = 0;
async function sync(text, language) {
  if (!token) {
    $("error").textContent = "Open your private link from the delivery desk.";
    return;
  }
  const editing = !!(text || language);
  if (busy || (!editing && waiting)) return;
  const ticket = ++revision;
  if (editing) {
    busy = true;
    $("lang").disabled = true;
    $("send").disabled = true;
    for (const button of $("quick").children) button.disabled = true;
  } else waiting = true;
  try {
    const res = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, text, language }),
    });
    if (!res.ok)
      throw Error(
        res.status === 403
          ? "This link is invalid or expired. Request a new link."
          : "Check the conversation before retrying.",
      );
    const s = await res.json();
    if (ticket !== revision) return;
    if (!editing && last && JSON.stringify(s) === JSON.stringify(last)) {
      $("error").textContent = "";
      return;
    }
    $("error").textContent = "";
    if (text && $("message").value.trim() === text) $("message").value = "";
    render(s);
  } catch (e) {
    if (ticket === revision) $("error").textContent = e.message;
  } finally {
    if (editing) {
      busy = false;
      $("lang").disabled = false;
      $("send").disabled = !last || last.closed;
      for (const button of $("quick").children) button.disabled = false;
    } else waiting = false;
  }
}
$("lang").onchange = () => {
  choice = $("lang").value;
  if (last) {
    render(last);
    sync(undefined, choice);
  }
};
document.querySelector("form").onsubmit = (e) => {
  e.preventDefault();
  const v = $("message").value.trim();
  if (v) sync(v);
};
sync();
setInterval(() => {
  if (!document.hidden && last && !last.closed) sync();
}, 5000);
