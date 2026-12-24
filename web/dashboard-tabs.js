// The presence frame runs on the destination origin. It reports only whether
// that origin already has an authenticated dashboard in this browser.
if (window !== window.top) {
  addEventListener("message", async ({ source, origin, data }) => {
    if (source !== parent || data !== "check-dashboard") return;
    const locks = await navigator.locks?.query();
    source.postMessage(
      {
        dashboardOpen:
          locks?.held.some((lock) => lock.name === "rescue-dashboard") ?? false,
      },
      origin,
    );
  });
}

function dashboardTabs(button, route, label) {
  const name = "rescue-" + crypto.randomUUID();
  let origin, frame, peer, peerName, opening, reply, release;
  const notice = document.createElement("p");
  notice.setAttribute("role", "status");
  button.closest("header,.title").after(notice);
  notice.hidden = true;
  function show(text) {
    notice.textContent = text;
    notice.hidden = !text;
  }
  function announce() {
    if (origin && window.opener && !window.opener.closed)
      window.opener.postMessage({ dashboardName: name }, origin);
  }
  addEventListener("message", ({ source, origin: sender, data }) => {
    if (!origin || sender !== origin || !source) return;
    if (
      source === frame?.contentWindow &&
      typeof data?.dashboardOpen === "boolean"
    ) {
      reply?.(data.dashboardOpen);
      return;
    }
    if (!/^rescue-[a-f0-9-]{36}$/.test(data?.dashboardName)) return;
    if (
      source === window.opener ||
      source === peer ||
      source.opener === window
    ) {
      peer = source;
      peerName = data.dashboardName;
      if (source !== window.opener)
        peer.postMessage({ dashboardName: name }, origin);
    }
  });
  function stop() {
    release?.();
    release = null;
    origin = null;
    frame?.remove();
    frame = null;
    show("");
  }
  function start(target) {
    if (!target || origin) return;
    origin = target;
    window.name = name;
    if (navigator.locks) {
      const held = new Promise((resolve) => {
        release = resolve;
      });
      navigator.locks.request(
        "rescue-dashboard",
        { mode: "shared" },
        () => held,
      );
    }
    frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "Dashboard tab detection";
    frame.src = origin + "/tab-presence";
    document.body.append(frame);
    announce();
  }
  function focusPeer() {
    if (!peer || peer.closed || !peerName) return false;
    // Reuse the named browsing context without navigating away from its current view.
    const selected = window.open("", peerName);
    if (selected === peer) return true;
    if (selected) selected.close();
    peer.focus();
    return true;
  }
  button.onclick = async () => {
    show("");
    if (!origin || opening || focusPeer()) return;
    opening = true;
    try {
      const exists = await new Promise((resolve) => {
        reply = resolve;
        frame.contentWindow.postMessage("check-dashboard", origin);
        setTimeout(() => resolve(false), 350);
      });
      if (!origin || focusPeer()) return;
      if (exists) {
        show(label + " is already open. Select its tab in your browser.");
        return;
      }
      if (peer && !peer.closed && !peerName) {
        peer.focus();
        return;
      }
      peerName = null;
      peer = window.open(route, "_blank");
      if (!peer) show("Allow pop-ups to open " + label + ".");
    } finally {
      opening = false;
      reply = null;
    }
  };
  window.addEventListener("pagehide", stop);
  window.addEventListener("focus", announce);
  return { start, stop, announce };
}
