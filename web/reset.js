// Served only to authenticated operators. Never put the token in storage or URLs.
export function mount() {
  const trigger = document.createElement("button");
  trigger.id = "resetBtn";
  trigger.type = "button";
  trigger.innerHTML = '<img alt="" src="/icon/rotate-ccw">Reset';
  document.querySelector(".controls").append(trigger);
  const dialog = document.createElement("dialog");
  dialog.id = "resetDialog";
  dialog.setAttribute("aria-labelledby", "resetTitle");
  dialog.innerHTML = `
 <form method="dialog" autocomplete="off">
   <small>OPERATOR ONLY</small>
   <h2 id="resetTitle">Reset sandbox</h2>
   <section id="resetEntry">
     <p>Enter your private reset token to preview the records. No data changes until you confirm.</p>
     <label>Reset token<input id="resetToken" type="password" autocomplete="off" required spellcheck="false" autofocus></label>
   </section>
   <section id="resetReview" hidden>
     <label>Reset scope<select id="resetScope">
       <option value="demo">Demo only</option>
       <option value="all">All Rescue data, including grader history</option>
     </select></label>
     <div id="resetImpact" role="status"></div>
     <p>This permanently replaces the selected records with 2,000 fresh demo shipments. Everyone will be signed out and existing customer links will expire.</p>
     <label>Type <strong id="resetPhrase"></strong> to confirm<input id="resetConfirm" autocomplete="off" spellcheck="false" disabled required></label>
   </section>
   <p id="resetError" role="alert"></p>
   <div class="resetActions">
     <button type="button" id="resetCancel">Cancel</button>
     <button type="submit" id="resetSubmit" class="solid">Review reset</button>
   </div>
 </form>
 <div id="resetProgress" role="status" aria-live="polite" hidden>
   <div class="resetSpinner" aria-hidden="true"></div>
   <h2 id="resetLoading"></h2>
   <p id="resetHint"></p>
 </div>`;
  document.body.append(dialog);
  const el = (id) => dialog.querySelector("#" + id);
  const form = dialog.querySelector("form"),
    submit = el("resetSubmit"),
    scope = el("resetScope"),
    confirm = el("resetConfirm"),
    token = el("resetToken"),
    error = el("resetError");
  let preview,
    secret = "",
    pending = false;
  const phrase = () => "RESET " + scope.value.toUpperCase();
  function clear() {
    preview = undefined;
    secret = "";
    form.reset();
    token.value = confirm.value = error.textContent = "";
    token.disabled = false;
    confirm.disabled = true;
    el("resetEntry").hidden = false;
    el("resetReview").hidden = true;
    submit.className = "solid";
    submit.textContent = "Review reset";
    submit.disabled = false;
  }
  function review() {
    const all = scope.value === "all";
    const count = all ? preview.total : preview.demo;
    const blocked = all ? preview.pending : preview.demo_pending;
    el("resetImpact").textContent =
      count.toLocaleString("en-IN") +
      " records will be removed. " +
      (all
        ? "This includes all evaluator conversations."
        : "Evaluator conversations will be kept.");
    el("resetPhrase").textContent = phrase();
    error.textContent = blocked
      ? "Resolve pending carrier changes before resetting this scope."
      : "";
    confirm.value = "";
    confirm.disabled = !!blocked;
    submit.disabled = true;
    submit.className = "resetDanger";
    submit.textContent = all ? "Reset all data" : "Reset demo";
  }
  function loading(value, writing) {
    pending = value;
    form.hidden = value;
    el("resetProgress").hidden = !value;
    if (value) {
      el("resetLoading").textContent = writing
        ? "Resetting sandbox…"
        : "Checking reset access…";
      el("resetHint").textContent = writing
        ? "Preparing 2,000 fresh shipments. Keep this tab open. This can take several minutes."
        : "Loading record counts and checking pending operations.";
      dialog.focus();
    }
  }
  scope.onchange = review;
  confirm.oninput = () => {
    submit.disabled = confirm.disabled || confirm.value !== phrase();
  };
  trigger.onclick = () => {
    clear();
    dialog.showModal();
  };
  el("resetCancel").onclick = () => dialog.close();
  dialog.oncancel = (e) => {
    if (pending) e.preventDefault();
  };
  dialog.onclose = clear;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (pending || submit.disabled) return;
    const writing = !!preview;
    if (writing && (confirm.value !== phrase() || confirm.disabled)) return;
    if (!writing) secret = token.value.trim();
    token.value = "";
    error.textContent = "";
    loading(true, writing);
    const uncertain =
      "Reset could not be confirmed. Check the dashboard and preview again before retrying.";
    let message = writing
      ? uncertain
      : "Could not load the preview. Check your connection and try again.";
    let focus = token;
    try {
      const response = await fetch("/desk/reset", {
        method: writing ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(writing ? 300000 : 20000),
        headers: {
          "x-reset-token": secret,
          ...(writing ? { "content-type": "application/json" } : {}),
        },
        body: writing
          ? JSON.stringify({
              scope: scope.value,
              generation: preview.generation,
              confirm: confirm.value,
            })
          : undefined,
      });
      if (!response.ok) {
        if (response.status === 403)
          message = "Access denied. Check your reset token and operator login.";
        if (response.status === 401)
          message = "Your session expired. Sign in again.";
        if (response.status === 409)
          message =
            "Reset blocked. Check for pending writes or another reset, then preview again.";
        if (response.status === 429)
          message = "Too many requests. Wait a minute and try again.";
        throw Error();
      }
      const result = await response.json();
      if (writing) {
        if (
          !result.signedOut ||
          result.shipments !== 2000 ||
          result.generation === preview.generation
        )
          throw Error();
        clear();
        dialog.close();
        sessionStorage.setItem("resetComplete", "yes");
        location.reload();
        return;
      }
      if (result.preparing) {
        message =
          "Another reset is already running. Try again once it finishes.";
        throw Error();
      }
      preview = result;
      token.disabled = true;
      el("resetEntry").hidden = true;
      el("resetReview").hidden = false;
      review();
      focus = scope;
    } catch {
      clear();
      error.textContent = message;
    } finally {
      loading(false, writing);
      if (dialog.open) focus.focus();
    }
  };
  return {
    open: () => dialog.open,
    remove() {
      clear();
      dialog.remove();
      trigger.remove();
    },
  };
}
