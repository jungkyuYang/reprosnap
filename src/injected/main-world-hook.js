/**
 * MV3 MAIN-world runtime hook (injected via chrome.scripting.executeScript world: "MAIN").
 * Zero web_accessible_resources, zero window.postMessage bridge, works on strict CSP sites.
 * Hooks: console.error (circular-safe), window.onerror, unhandledrejection, fetch (with URL + 1KB error body),
 * XMLHttpRequest (with 1KB error body), click + input change (semantic Playwright locators, secret-safe).
 */
export function installMainWorldHook() {
  if (window.__REPROSNAP_COLLECT__) return { installed: true, existing: true };

  const MAX = 30;
  const MAX_STEPS = 15;
  const state = {
    consoleErrors: [],
    failedRequests: [],
    clickTrail: []
  };

  function pushCapped(arr, item, max) {
    arr.push(item);
    if (arr.length > max) arr.shift();
  }

  function safeSerialize(arg) {
    if (arg instanceof Error) return arg.stack || arg.message;
    if (typeof arg === "string") return arg;
    try { return JSON.stringify(arg); } catch { return String(arg); }
  }

  function buildLocatorAndSelector(el) {
    if (!el || el.nodeType !== 1) return { selector: "", locator: null };
    const testId = el.getAttribute("data-testid") || el.getAttribute("data-test");
    if (testId) return { selector: `[data-testid="${testId}"]`, locator: { kind: "testid", value: testId } };
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute("role") || (tag === "button" ? "button" : tag === "a" ? "link" : "");
    const aria = (el.getAttribute("aria-label") || "").trim();
    const isSensitiveEl = tag === "textarea" || el.isContentEditable || (tag === "input" && ["password", "email", "tel", "number"].includes((el.type || "").toLowerCase()));
    const text = isSensitiveEl ? "" : (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 50);

    if (role && (aria || text)) {
      return { selector: `${tag}${el.id ? "#" + CSS.escape(el.id) : ""}`, locator: { kind: "role", role, value: aria || text } };
    }
    if (el.getAttribute("placeholder")) {
      return { selector: `${tag}[placeholder]`, locator: { kind: "placeholder", value: el.getAttribute("placeholder") } };
    }
    if (el.id) return { selector: `#${CSS.escape(el.id)}`, locator: { kind: "css", value: `#${CSS.escape(el.id)}` } };
    const cls = typeof el.className === "string"
      ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join("")
      : "";
    return { selector: `${tag}${cls}`, locator: { kind: "css", value: `${tag}${cls}` } };
  }

  // 1. console.error (circular-safe)
  const origError = console.error;
  console.error = function (...args) {
    try {
      const msg = args.map(safeSerialize).join(" ");
      pushCapped(state.consoleErrors, { at: new Date().toISOString(), ts: Date.now(), kind: "console.error", message: msg.slice(0, 600) }, MAX);
    } catch {}
    return origError.apply(this, args);
  };

  window.addEventListener("error", (ev) => {
    pushCapped(state.consoleErrors, {
      at: new Date().toISOString(), ts: Date.now(), kind: "window.onerror",
      message: `${ev.message || "Error"} (${ev.filename || ""}:${ev.lineno || 0})`
    }, MAX);
  });

  window.addEventListener("unhandledrejection", (ev) => {
    const reason = ev.reason instanceof Error ? ev.reason.message : safeSerialize(ev.reason || "Unhandled rejection");
    pushCapped(state.consoleErrors, { at: new Date().toISOString(), ts: Date.now(), kind: "unhandledrejection", message: reason.slice(0, 600) }, MAX);
  });

  // 2. fetch (handles URL objects + captures up to 1KB of 4xx/5xx body)
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (input, init) {
      const requests = state.failedRequests;
      const started = performance.now();
      const method = (init?.method || (input && typeof input === "object" && input.method) || "GET").toUpperCase();
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input?.url || "");
      try {
        const res = await origFetch.apply(this, arguments);
        if (res && res.status >= 400) {
          let responseBody = "";
          try { responseBody = (await res.clone().text()).slice(0, 1024); } catch {}
          pushCapped(requests, {
            at: new Date().toISOString(), ts: Date.now(), transport: "fetch", method, url,
            status: res.status, durationMs: Math.round(performance.now() - started), error: res.statusText || "", responseBody
          }, MAX);
        }
        return res;
      } catch (err) {
        pushCapped(requests, {
          at: new Date().toISOString(), ts: Date.now(), transport: "fetch", method, url,
          status: 0, durationMs: Math.round(performance.now() - started), error: err?.message || "Network error", responseBody: ""
        }, MAX);
        throw err;
      }
    };
  }

  // 3. XMLHttpRequest (Axios / legacy clients)
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__rsMeta = { method: String(method || "GET").toUpperCase(), url: url instanceof URL ? url.href : String(url || "") };
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const requests = state.failedRequests;
    const started = performance.now();
    const meta = this.__rsMeta || { method: "GET", url: "" };
    this.addEventListener("loadend", () => {
      if (this.status === 0 || this.status >= 400) {
        let responseBody = "";
        try { if (typeof this.responseText === "string") responseBody = this.responseText.slice(0, 1024); } catch {}
        pushCapped(requests, {
          at: new Date().toISOString(), ts: Date.now(), transport: "xhr", method: meta.method, url: meta.url,
          status: this.status, durationMs: Math.round(performance.now() - started), error: this.statusText || "", responseBody
        }, MAX);
      }
    }, { once: true });
    return origSend.apply(this, arguments);
  };

  // 4. Click & non-secret input change capture
  document.addEventListener("click", (ev) => {
    const target = ev.target && ev.target.closest ? ev.target.closest("button, a, input, select, [role='button']") || ev.target : ev.target;
    if (!target || target.nodeType !== 1) return;
    const { selector, locator } = buildLocatorAndSelector(target);
    const label = locator?.kind === "role" ? locator.value : (target.getAttribute("aria-label") || "").slice(0, 60);
    pushCapped(state.clickTrail, {
      at: new Date().toISOString(), ts: Date.now(), action: "click", selector, locator, tag: target.tagName.toLowerCase(), label,
      x: Math.round(ev.clientX || 0), y: Math.round(ev.clientY || 0)
    }, MAX_STEPS);
  }, true);

  document.addEventListener("change", (ev) => {
    const target = ev.target;
    if (!target || !["INPUT", "SELECT"].includes(target.tagName)) return;
    const isSecret = ["password", "email", "tel", "hidden"].includes((target.type || "").toLowerCase());
    const { selector, locator } = buildLocatorAndSelector(target);
    pushCapped(state.clickTrail, {
      at: new Date().toISOString(), ts: Date.now(), action: "fill", selector, locator,
      tag: target.tagName.toLowerCase(), label: target.getAttribute("placeholder") || target.name || "",
      value: isSecret ? "[ENV_SECRET]" : String(target.value || "").slice(0, 80)
    }, MAX_STEPS);
  }, true);

  window.__REPROSNAP_NEW_REPORT__ = () => {
    state.consoleErrors = [];
    state.failedRequests = [];
    state.clickTrail = [];
    return true;
  };

  window.__REPROSNAP_COLLECT__ = () => ({
    capturedAt: new Date().toISOString(),
    url: location.href,
    title: document.title,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    userAgent: navigator.userAgent,
    consoleErrors: state.consoleErrors,
    failedRequests: state.failedRequests,
    clickTrail: state.clickTrail
  });

  return { installed: true, existing: false };
}
