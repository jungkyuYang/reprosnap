/**
 * Deterministic sensitive-data sanitizer v0.2.0 (0 AI token cost, 100% local).
 * Redacts Bearer/Basic auth, JWTs, cloud/VCS API keys, URL creds, query/hash secrets, JSON secrets, and emails.
 */

const PATTERNS = [
  { name: "bearer", regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: "Bearer [REDACTED]" },
  { name: "basic_auth", regex: /\bBasic\s+[A-Za-z0-9+/=]{8,}/gi, replacement: "Basic [REDACTED]" },
  { name: "url_creds", regex: /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, replacement: "$1[REDACTED_CREDS]@" },
  { name: "jwt", regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, replacement: "[REDACTED_JWT]" },
  { name: "provider_keys", regex: /\b(?:sk-(?:proj-|svcacct-|ant-api\d+-|ant-)?[A-Za-z0-9_-]{16,}|(?:sk|pk|rk)_(?:live|test|proj)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, replacement: "[REDACTED_API_KEY]" },
  { name: "query_or_hash_secret", regex: /([?&#](?:token|id_token|access_token|refresh_token|api_?key|secret|password|passwd|auth|code|session|session_id|sid|key|client_secret|jwt|csrf|sig|x-amz-signature|x-amz-security-token|x-amz-credential)=)[^&#\s]+/gi, replacement: "$1[REDACTED]" },
  { name: "json_secret", regex: /("(?:password|passwd|secret|token|access_token|accessToken|refresh_token|refreshToken|id_token|idToken|client_secret|clientSecret|session_id|sessionId|private_key|privateKey|apiKey|api_key|authorization|cookie|csrf|creditCard|cvv|ssn|otp)"\s*:\s*")[^"]+(")/gi, replacement: "$1[REDACTED]$2" },
  { name: "email", regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replacement: "[REDACTED_EMAIL]" }
];

export const REDACTION_PATTERNS = Object.freeze(PATTERNS.map((p) => Object.freeze({ ...p })));

export function sanitizeText(input) {
  if (input == null) return "";
  let out = String(input);
  for (const p of PATTERNS) {
    out = out.replace(p.regex, p.replacement);
  }
  return out;
}

export function countRedactions(raw) {
  if (!raw || typeof raw !== "object") return 0;
  let total = 0;
  const scan = (val) => {
    if (!val) return;
    let text = String(val);
    for (const p of PATTERNS) {
      const m = text.match(p.regex);
      if (m) {
        total += m.length;
        text = text.replace(p.regex, p.replacement);
      }
    }
  };
  scan(raw.url);
  scan(raw.startUrl);
  scan(raw.title);
  for (const e of (raw.consoleErrors || []).slice(-30)) scan(e?.message);
  for (const r of (raw.failedRequests || []).slice(-30)) {
    scan(r?.url);
    scan(r?.error);
    scan(r?.responseBody);
  }
  for (const c of (raw.clickTrail || []).slice(-15)) {
    scan(c?.selector);
    scan(c?.label);
    scan(c?.value);
  }
  return total;
}

export function sanitizeSnapshot(raw, { includeScreenshot = false } = {}) {
  const safe = raw || {};
  const width = Math.max(1, Math.trunc(Number(safe.viewport?.width) || 1280));
  const height = Math.max(1, Math.trunc(Number(safe.viewport?.height) || 800));
  return {
    capturedAt: safe.capturedAt || new Date().toISOString(),
    url: sanitizeText(safe.url || ""),
    startUrl: safe.startUrl ? sanitizeText(safe.startUrl) : "",
    title: sanitizeText(safe.title || ""),
    viewport: { width, height },
    userAgent: sanitizeText(safe.userAgent || ""),
    consoleErrors: (safe.consoleErrors || []).slice(-30).map((e) => ({
      at: e.at || "",
      ts: Number(e.ts) || 0,
      kind: e.kind || "console.error",
      message: sanitizeText(e.message || "").slice(0, 600)
    })),
    failedRequests: (safe.failedRequests || []).slice(-30).map((r) => ({
      at: r.at || "",
      ts: Number(r.ts) || 0,
      transport: r.transport || "fetch",
      method: (r.method || "GET").toUpperCase(),
      url: sanitizeText(r.url || ""),
      status: Number(r.status) || 0,
      durationMs: Math.max(0, Math.trunc(Number(r.durationMs) || 0)),
      error: sanitizeText(r.error || "").slice(0, 300),
      responseBody: sanitizeText(r.responseBody || "").slice(0, 1024)
    })),
    clickTrail: (safe.clickTrail || []).slice(-15).map((c) => ({
      at: c.at || "",
      ts: Number(c.ts) || 0,
      action: c.action || "click",
      selector: sanitizeText(c.selector || ""),
      locator: c.locator ? {
        kind: String(c.locator.kind || "css"),
        value: sanitizeText(c.locator.value || "").slice(0, 120),
        role: sanitizeText(c.locator.role || "").slice(0, 40)
      } : null,
      tag: (c.tag || "").toLowerCase(),
      label: sanitizeText(c.label || "").replace(/[\r\n\u2028\u2029]+/g, " ").slice(0, 80),
      value: c.value != null ? sanitizeText(c.value).slice(0, 120) : undefined,
      x: typeof c.x === "number" ? Math.max(0, Math.round(c.x)) : undefined,
      y: typeof c.y === "number" ? Math.max(0, Math.round(c.y)) : undefined
    })),
    screenshotDataUrl: includeScreenshot ? (safe.screenshotDataUrl || null) : null
  };
}
