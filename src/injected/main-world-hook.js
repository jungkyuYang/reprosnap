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
    startUrl: "",
    consoleErrors: [],
    failedRequests: [],
    clickTrail: []
  };

  function markStartUrl() {
    if (!state.startUrl && typeof location !== "undefined" && location?.href) {
      state.startUrl = location.href;
    }
  }

  function pushCapped(arr, item, max) {
    arr.push(item);
    if (arr.length > max) arr.shift();
  }

  // 0. Retroactive Rewind (0 extra permissions): pull prior 4xx/5xx fetch/XHR entries from PerformanceResourceTiming
  try {
    const perfEntries = typeof performance?.getEntriesByType === "function" ? performance.getEntriesByType("resource") : [];
    const baseTs = performance.timeOrigin || Date.now() - performance.now();
    for (const r of perfEntries) {
      if ((r.initiatorType === "fetch" || r.initiatorType === "xmlhttprequest") && r.responseStatus >= 400) {
        const ts = Math.round(baseTs + (r.startTime || 0));
        pushCapped(state.failedRequests, {
          at: new Date(ts).toISOString(), ts, transport: "rewind", method: "REQ", url: String(r.name || ""),
          status: r.responseStatus, durationMs: Math.round(r.duration || 0), error: "Prior failed request (Rewind)", responseBody: ""
        }, MAX);
      }
    }
  } catch {}

  function safeSerialize(arg) {
    if (arg instanceof Error) return arg.stack || arg.message;
    if (typeof arg === "string") return arg;
    try { return JSON.stringify(arg); } catch { return String(arg); }
  }

  function escapeCss(val) {
    const str = String(val ?? "");
    return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(str) : str.replace(/[^A-Za-z0-9_-]/g, "\\$&");
  }

  function buildLocatorAndSelector(el) {
    if (!el || el.nodeType !== 1) return { selector: "", locator: null };
    const testId = el.getAttribute("data-testid") || el.getAttribute("data-test");
    if (testId) {
      const escapedTestId = escapeCss(testId);
      return { selector: `[data-testid="${escapedTestId}"]`, locator: { kind: "testid", value: testId } };
    }
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute("role") || (tag === "button" ? "button" : tag === "a" ? "link" : "");
    const aria = (el.getAttribute("aria-label") || "").trim();
    const isSensitiveEl = tag === "textarea" || el.isContentEditable || (tag === "input" && ["password", "email", "tel", "number"].includes((el.type || "").toLowerCase()));
    const text = isSensitiveEl ? "" : (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 50);

    if (role && (aria || text)) {
      return { selector: `${tag}${el.id ? "#" + escapeCss(el.id) : ""}`, locator: { kind: "role", role, value: aria || text } };
    }
    if (el.getAttribute("placeholder")) {
      return { selector: `${tag}[placeholder]`, locator: { kind: "placeholder", value: el.getAttribute("placeholder") } };
    }
    if (el.id) return { selector: `#${escapeCss(el.id)}`, locator: { kind: "css", value: `#${escapeCss(el.id)}` } };
    const cls = typeof el.className === "string"
      ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${escapeCss(c)}`).join("")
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

  // 2. fetch (non-blocking error body capture, ignores AbortError, stamps start ts for causal correlation)
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (input, init) {
      const requests = state.failedRequests;
      const started = performance.now();
      const startTs = Date.now();
      const method = (init?.method || (input && typeof input === "object" && input.method) || "GET").toUpperCase();
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input?.url || "");
      try {
        const res = await origFetch.apply(this, arguments);
        if (res && res.status >= 400) {
          const entry = {
            at: new Date().toISOString(), ts: startTs, transport: "fetch", method, url,
            status: res.status, durationMs: Math.round(performance.now() - started), error: res.statusText || "", responseBody: ""
          };
          pushCapped(requests, entry, MAX);
          try {
            const cloned = res.clone();
            void cloned.text().then((txt) => {
              entry.responseBody = String(txt || "").slice(0, 1024);
            }).catch(() => {});
          } catch {}
        }
        return res;
      } catch (err) {
        if (err?.name !== "AbortError") {
          pushCapped(requests, {
            at: new Date().toISOString(), ts: startTs, transport: "fetch", method, url,
            status: 0, durationMs: Math.round(performance.now() - started), error: err?.message || "Network error", responseBody: ""
          }, MAX);
        }
        throw err;
      }
    };
  }

  // 3. XMLHttpRequest (Axios / legacy clients; ignores explicit abort, supports responseType === "json")
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__rsMeta = { method: String(method || "GET").toUpperCase(), url: url instanceof URL ? url.href : String(url || "") };
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const requests = state.failedRequests;
    const started = performance.now();
    const startTs = Date.now();
    const meta = this.__rsMeta || { method: "GET", url: "" };
    let aborted = false;
    this.addEventListener("abort", () => { aborted = true; }, { once: true });
    this.addEventListener("loadend", () => {
      if (aborted) return;
      if (this.status === 0 || this.status >= 400) {
        let responseBody = "";
        try {
          if (this.responseType === "json" && this.response != null) {
            responseBody = JSON.stringify(this.response).slice(0, 1024);
          } else if (typeof this.responseText === "string") {
            responseBody = this.responseText.slice(0, 1024);
          }
        } catch {}
        pushCapped(requests, {
          at: new Date().toISOString(), ts: startTs, transport: "xhr", method: meta.method, url: meta.url,
          status: this.status, durationMs: Math.round(performance.now() - started), error: this.statusText || "", responseBody
        }, MAX);
      }
    }, { once: true });
    return origSend.apply(this, arguments);
  };

  // 4. Click & non-secret input/select/textarea change capture (Shadow DOM aware)
  const SENSITIVE_FIELD_RE = /(?:password|passwd|secret|token|api[_-]?key|otp|pin|cvv|cvc|ssn|cc-|card[_-]?num)/i;

  document.addEventListener("click", (ev) => {
    const rawTarget = (typeof ev.composedPath === "function" ? ev.composedPath()[0] : null) || ev.target;
    const target = rawTarget && rawTarget.closest ? rawTarget.closest("button, a, input, select, textarea, [role='button']") || rawTarget : rawTarget;
    if (!target || target.nodeType !== 1) return;
    markStartUrl();
    const { selector, locator } = buildLocatorAndSelector(target);
    const label = locator?.kind === "role" ? locator.value : (target.getAttribute("aria-label") || "").slice(0, 60);
    pushCapped(state.clickTrail, {
      at: new Date().toISOString(), ts: Date.now(), action: "click", selector, locator, tag: target.tagName.toLowerCase(), label,
      x: Math.round(ev.clientX || 0), y: Math.round(ev.clientY || 0)
    }, MAX_STEPS);
  }, true);

  document.addEventListener("change", (ev) => {
    const target = (typeof ev.composedPath === "function" ? ev.composedPath()[0] : null) || ev.target;
    if (!target || !["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
    markStartUrl();
    const inputType = (target.type || "").toLowerCase();
    const fieldHints = `${target.name || ""} ${target.id || ""} ${target.getAttribute?.("autocomplete") || ""} ${target.getAttribute?.("aria-label") || ""} ${target.getAttribute?.("placeholder") || ""}`;
    const isSecret =
      ["password", "email", "tel", "hidden", "number"].includes(inputType) ||
      SENSITIVE_FIELD_RE.test(fieldHints);
    const { selector, locator } = buildLocatorAndSelector(target);
    let action = "fill";
    let value = isSecret ? "[ENV_SECRET]" : String(target.value || "").slice(0, 80);
    if (target.tagName === "SELECT") {
      action = "select";
    } else if (inputType === "checkbox" || inputType === "radio") {
      action = target.checked ? "check" : "uncheck";
      value = String(Boolean(target.checked));
    }
    pushCapped(state.clickTrail, {
      at: new Date().toISOString(), ts: Date.now(), action, selector, locator,
      tag: target.tagName.toLowerCase(), label: target.getAttribute("placeholder") || target.name || "",
      value
    }, MAX_STEPS);
  }, true);

  window.__REPROSNAP_NEW_REPORT__ = () => {
    state.startUrl = "";
    state.consoleErrors = [];
    state.failedRequests = [];
    state.clickTrail = [];
    return true;
  };

  window.__REPROSNAP_COLLECT__ = () => ({
    capturedAt: new Date().toISOString(),
    url: location.href,
    startUrl: state.startUrl || location.href,
    title: document.title,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    userAgent: navigator.userAgent,
    consoleErrors: state.consoleErrors,
    failedRequests: state.failedRequests,
    clickTrail: state.clickTrail
  });

  return { installed: true, existing: false };
}
