/**
 * Deterministic zero-install HAR / cURL / Console Log sanitizer & repro converter (0 AI tokens, 100% local).
 * Reuses ReproSnap's 8-pattern secret redactor + sensitive HTTP header/cookie scrubbing.
 */
import { DOMAIN_REDACTION_PRESETS, REDACTION_PATTERNS } from "./sanitizer.js";

const SENSITIVE_HEADER_RE = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-access-token|x-refresh-token|x-csrf-token|x-xsrf-token|x-session-token|x-amz-security-token)$/i;

export function scrubCurlAndHeaderText(rawText) {
  let out = String(rawText ?? "");
  let cookies = 0;
  let authHeaders = 0;

  // 1) Chrome DevTools "Copy as cURL (bash/cmd)" cookie flags: -b '...' / --cookie "..." / -b $'...' / -b ^"..."
  out = out.replace(
    /((?:^|[\s\\^])(?:-b|--cookie)\s+)(?:(\$'|\^"|['"])((?:\\.|[^'"])*?)\2|([^\s\\^]+))/gim,
    (full, prefix, quote, quotedVal, bareVal) => {
      const val = quote ? quotedVal : bareVal;
      if (!val || val === "[REDACTED]") return full;
      cookies += 1;
      const q = quote || "'";
      const closeQ = quote === "$'" ? "'" : quote === '^"' ? '^"' : q;
      return `${prefix}${q}[REDACTED]${closeQ}`;
    }
  );

  // 2) cURL basic/digest auth flags: -u 'user:pass' / --user "user:pass" / -u user:pass
  out = out.replace(
    /((?:^|[\s\\^])(?:-u|--user)\s+)(?:(\$'|\^"|['"])((?:\\.|[^'"])*?)\2|([^\s\\^]+))/gim,
    (full, prefix, quote, quotedVal, bareVal) => {
      const val = quote ? quotedVal : bareVal;
      if (!val || val === "[REDACTED]") return full;
      authHeaders += 1;
      const q = quote || "'";
      const closeQ = quote === "$'" ? "'" : quote === '^"' ? '^"' : q;
      return `${prefix}${q}[REDACTED]${closeQ}`;
    }
  );

  // 3) cURL -H / --header flags carrying Cookie, Authorization, X-CSRF-Token, X-API-Key, etc.
  out = out.replace(
    /((?:^|[\s\\^])(?:-H|--header)\s+)(\$'|\^"|['"])([^:'"\r\n]+?)\s*:\s*((?:\\.|[^'"])*?)\2/gim,
    (full, prefix, quote, headerName, headerVal) => {
      const name = String(headerName || "").trim();
      const val = String(headerVal || "").trim();
      if (!SENSITIVE_HEADER_RE.test(name) || !val || val === "[REDACTED]") return full;
      if (/^(?:cookie|set-cookie)$/i.test(name)) cookies += 1;
      else authHeaders += 1;
      const closeQ = quote === "$'" ? "'" : quote === '^"' ? '^"' : quote;
      return `${prefix}${quote}${name}: [REDACTED]${closeQ}`;
    }
  );

  // 4) Standalone HTTP header lines pasted directly (e.g. DevTools raw request headers)
  out = out.replace(
    /^([ \t]*(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-access-token|x-refresh-token|x-csrf-token|x-xsrf-token|x-session-token|x-amz-security-token)\s*:\s*)(.+)$/gim,
    (full, prefix, val) => {
      const trimmedVal = String(val || "").trim();
      if (!trimmedVal || trimmedVal === "[REDACTED]" || /^Bearer\s+\[REDACTED\]$/i.test(trimmedVal) || /^Basic\s+\[REDACTED\]$/i.test(trimmedVal)) {
        return full;
      }
      if (/^\s*(?:cookie|set-cookie)\s*:/i.test(prefix)) cookies += 1;
      else authHeaders += 1;
      return `${prefix}[REDACTED]`;
    }
  );

  return { text: out, count: cookies + authHeaders, cookies, authHeaders };
}

function escapeRegExpStr(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskSecretPreview(rawValue) {
  const s = String(rawValue ?? "").trim();
  if (!s) return "•••";
  if (s.length <= 6) return "•••";
  if (s.length <= 12) return `${s.slice(0, 2)}•••${s.slice(-2)}`;
  return `${s.slice(0, 4)}•••${s.slice(-3)}`;
}

export function filterHarEntries(entries, query = "") {
  const list = Array.isArray(entries) ? entries : [];
  const tokens = String(query || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return list;
  return list.filter((e) => {
    const haystack = [
      e?.method,
      e?.status != null ? String(e.status) : "",
      e?.url,
      e?.graphqlError?.kind,
      e?.graphqlError?.operationName,
      e?.graphqlError?.message,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

function collectPatternAuditRows(text, location, options, rows, counter, maxRows) {
  if (!text) return;
  let working = String(text);
  const presets = Array.isArray(options?.presets) ? options.presets : [];
  const customTerms = Array.isArray(options?.customTerms) ? options.customTerms : [];
  const activePatterns = [...REDACTION_PATTERNS];
  for (const key of presets) {
    if (DOMAIN_REDACTION_PRESETS[key]) activePatterns.push(...DOMAIN_REDACTION_PRESETS[key]);
  }
  for (const p of activePatterns) {
    const matches = working.match(p.regex);
    if (!matches) continue;
    for (const m of matches) {
      counter.total += 1;
      if (rows.length < maxRows) {
        const afterToken = m.replace(p.regex, p.replacement);
        rows.push({
          kind: p.name,
          location,
          beforePreview: maskSecretPreview(m),
          afterToken: afterToken.length > 48 ? `${afterToken.slice(0, 45)}…` : afterToken,
        });
      }
    }
    working = working.replace(p.regex, p.replacement);
  }
  for (const term of customTerms) {
    const cleanTerm = String(term || "").trim();
    if (cleanTerm.length < 2) continue;
    const re = new RegExp(escapeRegExpStr(cleanTerm), "gi");
    const matches = working.match(re);
    if (!matches) continue;
    for (const m of matches) {
      counter.total += 1;
      if (rows.length < maxRows) {
        rows.push({
          kind: "custom_term",
          location,
          beforePreview: maskSecretPreview(m),
          afterToken: "[REDACTED_CUSTOM]",
        });
      }
    }
    working = working.replace(re, "[REDACTED_CUSTOM]");
  }
}

export function extractRedactionAuditRows(rawInput, options = {}, { maxRows = 12 } = {}) {
  const inputStr = String(rawInput ?? "");
  const trimmed = inputStr.trim();
  const rows = [];
  const counter = { total: 0 };
  if (!trimmed) return { totalMatches: 0, rows };

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.log && Array.isArray(parsed.log.entries)) {
        for (const entry of parsed.log.entries) {
          const req = entry?.request || {};
          const res = entry?.response || {};
          const method = String(req.method || "GET").toUpperCase();
          const shortPath = String(req.url || "/").replace(/^https?:\/\/[^/]+/i, "").split("?")[0].slice(0, 32) || "/";
          const prefix = `${method} ${shortPath}`;

          collectPatternAuditRows(req.url || "", `${prefix} · URL`, options, rows, counter, maxRows);

          for (const h of Array.isArray(req.headers) ? req.headers : []) {
            const name = String(h?.name || "").trim();
            const val = String(h?.value ?? "").trim();
            if (!name || !val || val === "[REDACTED]") continue;
            if (SENSITIVE_HEADER_RE.test(name)) {
              counter.total += 1;
              if (rows.length < maxRows) {
                rows.push({
                  kind: /^(?:cookie|set-cookie)$/i.test(name) ? "cookie" : "auth_header",
                  location: `${prefix} · header ${name}`,
                  beforePreview: maskSecretPreview(val),
                  afterToken: "[REDACTED]",
                });
              }
            } else {
              collectPatternAuditRows(val, `${prefix} · header ${name}`, options, rows, counter, maxRows);
            }
          }

          for (const c of Array.isArray(req.cookies) ? req.cookies : []) {
            const val = String(c?.value ?? "").trim();
            if (!val || val === "[REDACTED]") continue;
            counter.total += 1;
            if (rows.length < maxRows) {
              rows.push({
                kind: "cookie",
                location: `${prefix} · cookie ${String(c?.name || "session").slice(0, 24)}`,
                beforePreview: maskSecretPreview(val),
                afterToken: "[REDACTED]",
              });
            }
          }

          for (const q of Array.isArray(req.queryString) ? req.queryString : []) {
            const qName = String(q?.name || "");
            const qVal = String(q?.value ?? "").trim();
            if (!qVal || qVal === "[REDACTED]") continue;
            if (/(?:token|secret|key|auth|password|passwd|session|sid|jwt|csrf|sig|code)/i.test(qName)) {
              counter.total += 1;
              if (rows.length < maxRows) {
                rows.push({
                  kind: "query_secret",
                  location: `${prefix} · ?${qName}`,
                  beforePreview: maskSecretPreview(qVal),
                  afterToken: "[REDACTED]",
                });
              }
            } else {
              collectPatternAuditRows(qVal, `${prefix} · ?${qName}`, options, rows, counter, maxRows);
            }
          }

          if (typeof req.postData?.text === "string") {
            collectPatternAuditRows(req.postData.text, `${prefix} · req body`, options, rows, counter, maxRows);
          }

          for (const h of Array.isArray(res.headers) ? res.headers : []) {
            const name = String(h?.name || "").trim();
            const val = String(h?.value ?? "").trim();
            if (!name || !val || val === "[REDACTED]") continue;
            if (SENSITIVE_HEADER_RE.test(name)) {
              counter.total += 1;
              if (rows.length < maxRows) {
                rows.push({
                  kind: /^(?:cookie|set-cookie)$/i.test(name) ? "cookie" : "auth_header",
                  location: `${prefix} · res ${name}`,
                  beforePreview: maskSecretPreview(val),
                  afterToken: "[REDACTED]",
                });
              }
            }
          }

          for (const c of Array.isArray(res.cookies) ? res.cookies : []) {
            const val = String(c?.value ?? "").trim();
            if (!val || val === "[REDACTED]") continue;
            counter.total += 1;
            if (rows.length < maxRows) {
              rows.push({
                kind: "cookie",
                location: `${prefix} · res cookie ${String(c?.name || "session").slice(0, 24)}`,
                beforePreview: maskSecretPreview(val),
                afterToken: "[REDACTED]",
              });
            }
          }

          if (typeof res.content?.text === "string") {
            collectPatternAuditRows(res.content.text, `${prefix} · res body`, options, rows, counter, maxRows);
          }
        }
        return { totalMatches: counter.total, rows };
      }
    } catch {
      // Fall through to line-by-line text audit
    }
  }

  const lines = inputStr.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const loc = `Line ${i + 1}`;
    const lineScrub = scrubCurlAndHeaderText(line);
    if (lineScrub.count > 0) {
      // Record scrubbed header/cookie items without leaking raw values
      const headerMatches = [
        ...line.matchAll(/(?:^|[\s\\^])(?:-b|--cookie)\s+(?:\$'([^']*)'|\^"([^"]*)\^"|'([^']*)'|"([^"]*)"|([^\s\\^]+))/gi),
      ];
      for (const hm of headerMatches) {
        const val = hm[1] ?? hm[2] ?? hm[3] ?? hm[4] ?? hm[5] ?? "";
        if (!val || val === "[REDACTED]") continue;
        counter.total += 1;
        if (rows.length < maxRows) {
          rows.push({ kind: "cookie", location: `${loc} · -b/--cookie`, beforePreview: maskSecretPreview(val), afterToken: "[REDACTED]" });
        }
      }
      const userMatches = [
        ...line.matchAll(/(?:^|[\s\\^])(?:-u|--user)\s+(?:\$'([^']*)'|\^"([^"]*)\^"|'([^']*)'|"([^"]*)"|([^\s\\^]+))/gi),
      ];
      for (const um of userMatches) {
        const val = um[1] ?? um[2] ?? um[3] ?? um[4] ?? um[5] ?? "";
        if (!val || val === "[REDACTED]") continue;
        counter.total += 1;
        if (rows.length < maxRows) {
          rows.push({ kind: "auth_header", location: `${loc} · -u/--user`, beforePreview: maskSecretPreview(val), afterToken: "[REDACTED]" });
        }
      }
      const hFlagMatches = [
        ...line.matchAll(/(?:^|[\s\\^])(?:-H|--header)\s+(?:\$'|\^"|['"])([^:'"\r\n]+?)\s*:\s*((?:\\.|[^'"])*?)(?:\^"|['"])/gi),
      ];
      for (const fm of hFlagMatches) {
        const hName = String(fm[1] || "").trim();
        const hVal = String(fm[2] || "").trim();
        if (!SENSITIVE_HEADER_RE.test(hName) || !hVal || hVal === "[REDACTED]") continue;
        counter.total += 1;
        if (rows.length < maxRows) {
          rows.push({
            kind: /^(?:cookie|set-cookie)$/i.test(hName) ? "cookie" : "auth_header",
            location: `${loc} · -H ${hName}`,
            beforePreview: maskSecretPreview(hVal),
            afterToken: "[REDACTED]",
          });
        }
      }
      const rawHeader = line.match(/^[ \t]*(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-access-token|x-refresh-token|x-csrf-token|x-xsrf-token|x-session-token|x-amz-security-token)\s*:\s*(.+)$/i);
      if (rawHeader) {
        const hName = rawHeader[1].trim();
        const hVal = rawHeader[2].trim();
        if (hVal && hVal !== "[REDACTED]" && !/^(?:Bearer|Basic)\s+\[REDACTED\]$/i.test(hVal)) {
          counter.total += 1;
          if (rows.length < maxRows) {
            rows.push({
              kind: /^(?:cookie|set-cookie)$/i.test(hName) ? "cookie" : "auth_header",
              location: `${loc} · ${hName}`,
              beforePreview: maskSecretPreview(hVal),
              afterToken: "[REDACTED]",
            });
          }
        }
      }
    }
    collectPatternAuditRows(lineScrub.text, loc, options, rows, counter, maxRows);
  }

  return { totalMatches: counter.total, rows };
}

export function detectGraphqlOrRpcError(responseText, requestBody) {
  const resJson = tryParseJsonBody(responseText);
  if (!resJson || typeof resJson !== "object" || Array.isArray(resJson)) return null;
  let errorMessage = "";
  let kind = "";
  if (Array.isArray(resJson.errors) && resJson.errors.length > 0) {
    kind = "GraphQL";
    const first = resJson.errors[0];
    errorMessage = typeof first === "string" ? first : String(first?.message || first?.code || "GraphQL error");
  } else if (resJson.error && typeof resJson.error === "object" && !Array.isArray(resJson.error) && Object.keys(resJson.error).length > 0) {
    kind = "JSON-RPC";
    errorMessage = String(resJson.error.message || resJson.error.code || "RPC error");
  } else {
    return null;
  }
  const reqJson = tryParseJsonBody(requestBody);
  const operationName = reqJson && typeof reqJson.operationName === "string" ? reqJson.operationName.slice(0, 64) : "";
  return { kind, operationName, message: errorMessage.slice(0, 180) };
}

export function buildSafeCurlSnippet({ url, method = "POST", headers = {}, body = "", redactedCount = 0, options = {} }) {
  const safeUrl = redactWithCount(url || "https://app.example.com/", options).text;
  const safeMethod = String(method || "POST").toUpperCase();
  const esc = (val) => String(val ?? "").replace(/'/g, "'\\''");
  const cleanHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const key = String(k || "").trim();
    if (!key) continue;
    if (SENSITIVE_HEADER_RE.test(key)) continue;
    const safeVal = redactWithCount(String(v ?? ""), options).text;
    if (safeVal) cleanHeaders[key] = safeVal;
  }
  const safeBody = body ? redactWithCount(String(body), options).text : "";
  if (safeBody && !Object.keys(cleanHeaders).some((k) => k.toLowerCase() === "content-type")) {
    cleanHeaders["content-type"] = tryParseJsonBody(safeBody) !== null ? "application/json" : "text/plain";
  }

  const lines = [
    `# ReproSnap Zero-Leak cURL (${redactedCount} secret(s) scrubbed locally · 0 bytes uploaded)`,
    `curl -i -X ${safeMethod} '${esc(safeUrl)}'`,
  ];
  for (const [k, v] of Object.entries(cleanHeaders)) {
    lines[lines.length - 1] += " \\";
    lines.push(`  -H '${esc(k)}: ${esc(v)}'`);
  }
  lines[lines.length - 1] += " \\";
  lines.push(`  -H 'X-Repro-Source: reprosnap-zero-leak'`);
  if (safeBody) {
    lines[lines.length - 1] += " \\";
    lines.push(`  --data-raw '${esc(safeBody)}'`);
  }
  return lines.join("\n");
}

export function buildSafeFetchSnippet({ url, method = "POST", headers = {}, body = "", redactedCount = 0, options = {} }) {
  const safeUrl = redactWithCount(url || "https://app.example.com/", options).text;
  const safeMethod = String(method || "POST").toUpperCase();
  const cleanHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const key = String(k || "").trim();
    if (!key || SENSITIVE_HEADER_RE.test(key)) continue;
    const safeVal = redactWithCount(String(v ?? ""), options).text;
    if (safeVal) cleanHeaders[key] = safeVal;
  }
  const safeBody = body ? redactWithCount(String(body), options).text : "";
  const parsedJson = tryParseJsonBody(safeBody);
  if (safeBody && !Object.keys(cleanHeaders).some((k) => k.toLowerCase() === "content-type")) {
    cleanHeaders["content-type"] = parsedJson !== null ? "application/json" : "text/plain";
  }
  cleanHeaders["x-repro-source"] = "reprosnap-zero-leak";

  const lines = [
    `// ReproSnap Zero-Leak fetch() (${redactedCount} secret(s) scrubbed locally · 0 bytes uploaded)`,
    `const res = await fetch(${JSON.stringify(safeUrl)}, {`,
    `  method: ${JSON.stringify(safeMethod)},`,
    `  headers: ${JSON.stringify(cleanHeaders, null, 2).replace(/\n/g, "\n  ")}${safeBody ? "," : ""}`
  ];
  if (safeBody) {
    if (parsedJson !== null) {
      lines.push(`  body: JSON.stringify(${JSON.stringify(parsedJson, null, 2).replace(/\n/g, "\n  ")})`);
    } else {
      lines.push(`  body: ${JSON.stringify(safeBody)}`);
    }
  }
  lines.push(`});`, `console.log(res.status, await res.text());`);
  return lines.join("\n");
}

export function buildHttpClientSnippet({ url, method = "POST", headers = {}, body = "", expectedStatus = 500, redactedCount = 0, label = "ReproSnap Zero-Leak Repro", options = {} }) {
  const safeUrl = redactWithCount(url || "https://app.example.com/", options).text;
  const safeMethod = String(method || "POST").toUpperCase();
  const cleanHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const key = String(k || "").trim();
    if (!key || SENSITIVE_HEADER_RE.test(key)) continue;
    const safeVal = redactWithCount(String(v ?? ""), options).text;
    if (safeVal) cleanHeaders[key] = safeVal;
  }
  const safeBody = body ? redactWithCount(String(body), options).text : "";
  const parsedJson = tryParseJsonBody(safeBody);
  if (safeBody && !Object.keys(cleanHeaders).some((k) => k.toLowerCase() === "content-type")) {
    cleanHeaders["Content-Type"] = parsedJson !== null ? "application/json" : "text/plain";
  }

  const lines = [
    `### ${label} (observed HTTP ${expectedStatus} · ${redactedCount} secret(s) scrubbed locally)`,
    `${safeMethod} ${safeUrl}`,
  ];
  for (const [k, v] of Object.entries(cleanHeaders)) {
    lines.push(`${k}: ${v}`);
  }
  lines.push(`X-Repro-Source: reprosnap-zero-leak`);
  if (safeBody) {
    lines.push(``, parsedJson !== null ? JSON.stringify(parsedJson, null, 2) : safeBody);
  }
  return lines.join("\n");
}

export function buildCypressRequestSnippet({ url, method = "POST", headers = {}, body = "", expectedStatus = 500, redactedCount = 0, label = "sanitized API repro" }) {
  const safeUrl = redactWithCount(url || "https://app.example.com/").text;
  const safeMethod = String(method || "POST").toUpperCase();
  const cleanHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    cleanHeaders[k] = SENSITIVE_HEADER_RE.test(k) ? "[REDACTED]" : redactWithCount(v).text;
  }
  const safeBody = body ? redactWithCount(body).text : "";
  const lines = [
    `// Generated by ReproSnap (0 AI tokens · ${redactedCount} secret(s) scrubbed locally)`,
    `describe("ReproSnap API regression", () => {`,
    `  it(${JSON.stringify(label)}, () => {`,
    `    cy.request({`,
    `      method: ${JSON.stringify(safeMethod)},`,
    `      url: ${JSON.stringify(safeUrl)},`,
    `      failOnStatusCode: false,`
  ];
  if (Object.keys(cleanHeaders).length > 0) {
    lines.push(`      headers: ${JSON.stringify(cleanHeaders, null, 2).replace(/\n/g, "\n      ")},`);
  }
  if (safeBody) {
    lines.push(`      body: ${JSON.stringify(safeBody)},`);
  }
  lines.push(
    `    }).then((response) => {`,
    `      // Failing status captured: ${expectedStatus}. Assert 200 after fix.`,
    `      expect(response.status).to.eq(200);`,
    `    });`,
    `  });`,
    `});`
  );
  return lines.join("\n") + "\n";
}

export function buildPostmanCollectionJson({
  url,
  method = "POST",
  headers = {},
  body = "",
  entries = null,
  name = "ReproSnap Sanitized Repro",
}) {
  const sourceList =
    Array.isArray(entries) && entries.length > 0
      ? entries
      : [{ url, method, headers, requestBody: body }];

  const items = sourceList.map((entry, idx) => {
    const safeUrl = redactWithCount(entry?.url || "https://app.example.com/").text;
    const safeMethod = String(entry?.method || "POST").toUpperCase();
    const headerList = Object.entries(entry?.headers || {}).map(([key, value]) => ({
      key,
      value: SENSITIVE_HEADER_RE.test(key) ? "[REDACTED]" : redactWithCount(value).text,
    }));
    const rawBody = entry?.requestBody ?? entry?.body ?? "";
    const safeBody = rawBody ? redactWithCount(rawBody).text : "";
    const itemName =
      sourceList.length > 1 ? `${idx + 1}. ${safeMethod} ${safeUrl}` : `${safeMethod} ${safeUrl}`;
    return {
      name: itemName,
      request: {
        method: safeMethod,
        header: headerList,
        url: { raw: safeUrl },
        ...(safeBody ? { body: { mode: "raw", raw: safeBody } } : {}),
      },
    };
  });

  return (
    JSON.stringify(
      {
        info: {
          name,
          schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
          description: "Zero-leak sanitized API reproduction exported locally by ReproSnap",
        },
        item: items,
      },
      null,
      2,
    ) + "\n"
  );
}

export function computeRedactionBreakdown(text, extra = {}) {
  const src = String(text || "");
  const countMatches = (re) => (src.match(re) || []).length;
  return {
    authHeaders: Math.max(0, Number(extra.authHeaders) || 0) + countMatches(/\b(?:Bearer|Basic)\s+\[REDACTED\]/gi),
    cookies: Math.max(0, Number(extra.cookies) || 0),
    querySecrets: Math.max(0, Number(extra.querySecrets) || 0) + countMatches(/=\[REDACTED\]/g),
    jwt: countMatches(/\[REDACTED_JWT\]/g),
    apiKeys: countMatches(/\[REDACTED_API_KEY\]/g) + countMatches(/\[ENV_SECRET\]/g),
    emails: countMatches(/\[REDACTED_EMAIL\]/g),
  };
}

export function redactWithCount(text, options = {}) {
  let out = String(text ?? "");
  let count = 0;
  const presets = Array.isArray(options?.presets) ? options.presets : [];
  const customTerms = Array.isArray(options?.customTerms) ? options.customTerms : [];
  const activePatterns = [...REDACTION_PATTERNS];
  for (const key of presets) {
    if (DOMAIN_REDACTION_PRESETS[key]) activePatterns.push(...DOMAIN_REDACTION_PRESETS[key]);
  }
  for (const p of activePatterns) {
    const m = out.match(p.regex);
    if (m) {
      count += m.length;
      out = out.replace(p.regex, p.replacement);
    }
  }
  for (const term of customTerms) {
    const cleanTerm = String(term || "").trim();
    if (cleanTerm.length < 2) continue;
    const re = new RegExp(escapeRegExpStr(cleanTerm), "gi");
    const m = out.match(re);
    if (m) {
      count += m.length;
      out = out.replace(re, "[REDACTED_CUSTOM]");
    }
  }
  return { text: out, count };
}

function sanitizeHeaderList(headers, options = {}) {
  let count = 0;
  const clean = [];
  for (const h of Array.isArray(headers) ? headers : []) {
    const name = String(h?.name || "");
    const rawVal = String(h?.value ?? "");
    if (!name) continue;
    if (SENSITIVE_HEADER_RE.test(name.trim())) {
      if (rawVal && rawVal !== "[REDACTED]") count += 1;
      clean.push({ ...h, name, value: "[REDACTED]" });
    } else {
      const r = redactWithCount(rawVal, options);
      count += r.count;
      clean.push({ ...h, name, value: r.text });
    }
  }
  return { headers: clean, count };
}

function sanitizeCookieList(cookies) {
  let count = 0;
  const clean = [];
  for (const c of Array.isArray(cookies) ? cookies : []) {
    const rawVal = String(c?.value ?? "");
    if (rawVal && rawVal !== "[REDACTED]") count += 1;
    clean.push({ ...c, value: "[REDACTED]" });
  }
  return { cookies: clean, count };
}

export function sanitizeHarObject(harObj, options = {}) {
  if (!harObj || typeof harObj !== "object" || !harObj.log || !Array.isArray(harObj.log.entries)) {
    return null;
  }
  let redactedCount = 0;
  let authHeaderRedactions = 0;
  let cookieRedactions = 0;
  let querySecretRedactions = 0;
  const sanitizedEntries = [];
  const failedSummaries = [];
  const allSummaries = [];

  for (const entry of harObj.log.entries) {
    const req = entry?.request || {};
    const res = entry?.response || {};

    const urlRes = redactWithCount(req.url || "", options);
    redactedCount += urlRes.count;

    const reqHeaders = sanitizeHeaderList(req.headers, options);
    redactedCount += reqHeaders.count;
    for (const h of Array.isArray(req.headers) ? req.headers : []) {
      const n = String(h?.name || "").trim();
      if (/^(?:cookie|set-cookie)$/i.test(n) && h?.value && h.value !== "[REDACTED]") cookieRedactions += 1;
      else if (SENSITIVE_HEADER_RE.test(n) && h?.value && h.value !== "[REDACTED]") authHeaderRedactions += 1;
    }

    const reqCookies = sanitizeCookieList(req.cookies);
    redactedCount += reqCookies.count;
    cookieRedactions += reqCookies.count;

    const queryString = (Array.isArray(req.queryString) ? req.queryString : []).map((q) => {
      const qName = String(q?.name || "");
      const qVal = String(q?.value ?? "");
      if (/(?:token|secret|key|auth|password|passwd|session|sid|jwt|csrf|sig|code)/i.test(qName)) {
        if (qVal && qVal !== "[REDACTED]") {
          redactedCount += 1;
          querySecretRedactions += 1;
        }
        return { ...q, value: "[REDACTED]" };
      }
      const r = redactWithCount(qVal, options);
      redactedCount += r.count;
      return { ...q, value: r.text };
    });

    let postData = req.postData ? { ...req.postData } : undefined;
    if (postData) {
      if (typeof postData.text === "string") {
        const pr = redactWithCount(postData.text, options);
        redactedCount += pr.count;
        postData.text = pr.text;
      }
      if (Array.isArray(postData.params)) {
        postData.params = postData.params.map((p) => {
          const pName = String(p?.name || "");
          const pVal = String(p?.value ?? "");
          if (/(?:token|secret|key|auth|password|passwd|session|sid|jwt|csrf|sig|code)/i.test(pName)) {
            if (pVal && pVal !== "[REDACTED]") {
              redactedCount += 1;
              querySecretRedactions += 1;
            }
            return { ...p, value: "[REDACTED]" };
          }
          const pr = redactWithCount(pVal, options);
          redactedCount += pr.count;
          return { ...p, value: pr.text };
        });
      }
    }

    const resHeaders = sanitizeHeaderList(res.headers, options);
    redactedCount += resHeaders.count;
    for (const h of Array.isArray(res.headers) ? res.headers : []) {
      const n = String(h?.name || "").trim();
      if (/^(?:cookie|set-cookie)$/i.test(n) && h?.value && h.value !== "[REDACTED]") cookieRedactions += 1;
      else if (SENSITIVE_HEADER_RE.test(n) && h?.value && h.value !== "[REDACTED]") authHeaderRedactions += 1;
    }

    const resCookies = sanitizeCookieList(res.cookies);
    redactedCount += resCookies.count;
    cookieRedactions += resCookies.count;

    let content = res.content ? { ...res.content } : undefined;
    if (content && typeof content.text === "string") {
      const cr = redactWithCount(content.text, options);
      redactedCount += cr.count;
      content.text = cr.text;
    }

    const cleanEntry = {
      ...entry,
      request: {
        ...req,
        method: String(req.method || "GET").toUpperCase(),
        url: urlRes.text,
        headers: reqHeaders.headers,
        cookies: reqCookies.cookies,
        queryString,
        ...(postData ? { postData } : {})
      },
      response: {
        ...res,
        status: Number(res.status) || 0,
        statusText: String(res.statusText || ""),
        headers: resHeaders.headers,
        cookies: resCookies.cookies,
        ...(content ? { content } : {})
      }
    };
    sanitizedEntries.push(cleanEntry);

    const safeReqHeaders = {};
    for (const h of reqHeaders.headers) {
      const ln = h.name.toLowerCase();
      if (ln === "content-type" || ln === "accept" || ln === "x-requested-with") {
        safeReqHeaders[ln] = h.value;
      }
    }

    const graphqlError = detectGraphqlOrRpcError(content?.text || "", postData?.text || "");
    const summary = {
      method: cleanEntry.request.method,
      url: cleanEntry.request.url,
      status: cleanEntry.response.status,
      statusText: cleanEntry.response.statusText,
      timeMs: Math.max(0, Math.round(Number(entry?.time) || 0)),
      headers: safeReqHeaders,
      requestBody: postData?.text ? postData.text.slice(0, 600) : "",
      responseBody: content?.text ? content.text.slice(0, 600) : "",
      graphqlError,
    };
    allSummaries.push(summary);
    if (summary.status >= 400 || summary.status === 0 || Boolean(graphqlError)) {
      failedSummaries.push(summary);
    }
  }

  const sanitizedHar = {
    ...harObj,
    log: {
      ...harObj.log,
      entries: sanitizedEntries
    }
  };

  return {
    sanitizedHar,
    redactedCount,
    redactionMeta: {
      authHeaders: authHeaderRedactions,
      cookies: cookieRedactions,
      querySecrets: querySecretRedactions,
    },
    totalEntries: sanitizedEntries.length,
    failedEntries: failedSummaries,
    allEntries: allSummaries.slice(0, 30),
    focusEntries: failedSummaries.length ? failedSummaries.slice(0, 8) : allSummaries.slice(0, 3)
  };
}

export function parseFetchSnippet(rawInput, options = {}) {
  const src = String(rawInput || "");
  const m = src.match(/\bfetch\s*\(\s*(['"`])(https?:\/\/[^'"`\s]+)\1(?:\s*,\s*(\{[\s\S]*\}))?\s*\)/i);
  if (!m) return null;
  let extraRedactions = 0;
  let authHeaderRedactions = 0;
  let cookieRedactions = 0;
  const urlRes = redactWithCount(m[2], options);
  extraRedactions += urlRes.count;

  const optsBlock = m[3] || "";
  const methodMatch = optsBlock.match(/["']?method["']?\s*:\s*['"]([A-Za-z]+)['"]/i);

  // Extract headers object safely via regex key-value pairs (zero eval)
  const headers = {};
  const headersObjMatch = optsBlock.match(/["']?headers["']?\s*:\s*\{([\s\S]*?)\}/i);
  if (headersObjMatch) {
    const pairRe = /["']([^"']+)["']\s*:\s*["']((?:\\.|[^"'])*)["']/g;
    let pm;
    while ((pm = pairRe.exec(headersObjMatch[1])) !== null) {
      const name = pm[1].trim();
      const rawVal = pm[2].replace(/\\"/g, '"').replace(/\\'/g, "'");
      if (/^(?:cookie|set-cookie)$/i.test(name)) {
        if (rawVal && rawVal !== "[REDACTED]") {
          extraRedactions += 1;
          cookieRedactions += 1;
        }
      } else if (SENSITIVE_HEADER_RE.test(name)) {
        if (rawVal && rawVal !== "[REDACTED]") {
          extraRedactions += 1;
          authHeaderRedactions += 1;
        }
      } else {
        const vr = redactWithCount(rawVal, options);
        extraRedactions += vr.count;
        const ln = name.toLowerCase();
        if (ln === "content-type" || ln === "accept" || ln === "x-requested-with") {
          headers[ln] = vr.text;
        }
      }
    }
  }

  // Extract body string literal (JSON.stringify(...) or quoted string)
  let rawBody = "";
  const bodyQuoted = optsBlock.match(/["']?body["']?\s*:\s*(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)')/i);
  if (bodyQuoted) {
    rawBody = (bodyQuoted[1] ?? bodyQuoted[2] ?? "").replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, "\\");
  }
  const bodyRes = redactWithCount(rawBody, options);
  extraRedactions += bodyRes.count;
  const method = methodMatch ? methodMatch[1].toUpperCase() : rawBody ? "POST" : "GET";

  return {
    method,
    url: urlRes.text,
    headers,
    body: bodyRes.text,
    redactedCount: extraRedactions,
    redactionMeta: { authHeaders: authHeaderRedactions, cookies: cookieRedactions, querySecrets: 0 },
  };
}

export function parseCurlCommand(rawInput, options = {}) {
  const src = String(rawInput || "");
  // Normalize bash line continuations (`\` + newline) and Windows cmd (`^` + newline / `^"`)
  const normalized = src
    .replace(/\\\r?\n/g, " ")
    .replace(/\^\r?\n/g, " ")
    .replace(/\^"/g, '"');
  let extraRedactions = 0;
  let authHeaderRedactions = 0;
  let cookieRedactions = 0;

  const urlMatch = normalized.match(/['"]?(https?:\/\/[^\s'"]+)['"]?/i);
  const rawUrl = urlMatch ? urlMatch[1] : "https://app.example.com/";
  const urlRes = redactWithCount(rawUrl, options);
  extraRedactions += urlRes.count;

  const explicitMethod = normalized.match(/(?:-X|--request)\s+['"]?([A-Z]+)['"]?/i);
  const dataMatch = normalized.match(/(?:-d|--data|--data-raw|--data-binary)\s+(?:\$'([^']*)'|'([^']*)'|"((?:\\"|[^"])*)"|(\S+))/);
  const rawBody = dataMatch ? (dataMatch[1] ?? dataMatch[2] ?? dataMatch[3]?.replace(/\\"/g, '"') ?? dataMatch[4] ?? "") : "";
  const bodyRes = redactWithCount(rawBody, options);
  extraRedactions += bodyRes.count;

  const method = explicitMethod
    ? explicitMethod[1].toUpperCase()
    : rawBody
      ? "POST"
      : "GET";

  const headers = {};
  const redactedHeaders = [];
  const headerRe = /(?:-H|--header)\s+(?:\$'([^']*)'|'([^']*)'|"((?:\\"|[^"])*)")/gi;
  let hm;
  while ((hm = headerRe.exec(normalized)) !== null) {
    const pair = hm[1] ?? hm[2] ?? hm[3] ?? "";
    const colon = pair.indexOf(":");
    if (colon <= 0) continue;
    const name = pair.slice(0, colon).trim();
    const val = pair.slice(colon + 1).trim();
    if (SENSITIVE_HEADER_RE.test(name)) {
      if (val && val !== "[REDACTED]") {
        extraRedactions += 1;
        if (/^(?:cookie|set-cookie)$/i.test(name)) cookieRedactions += 1;
        else authHeaderRedactions += 1;
      }
      redactedHeaders.push(`${name}: [REDACTED]`);
    } else {
      const vr = redactWithCount(val, options);
      extraRedactions += vr.count;
      const ln = name.toLowerCase();
      if (ln === "content-type" || ln === "accept" || ln === "x-requested-with") {
        headers[ln] = vr.text;
      }
      redactedHeaders.push(`${name}: ${vr.text}`);
    }
  }

  // Count Chrome DevTools `-b` / `--cookie` flags (never passed through to safe Playwright headers)
  const cookieFlagRe = /(?:^|\s)(?:-b|--cookie)\s+(?:\$'([^']*)'|'([^']*)'|"((?:\\"|[^"])*)"|(\S+))/gi;
  let cm;
  while ((cm = cookieFlagRe.exec(normalized)) !== null) {
    const cVal = cm[1] ?? cm[2] ?? cm[3] ?? cm[4] ?? "";
    if (cVal && cVal !== "[REDACTED]") {
      extraRedactions += 1;
      cookieRedactions += 1;
      redactedHeaders.push("Cookie: [REDACTED]");
    }
  }

  // Count `-u` / `--user` credentials
  const userFlagRe = /(?:^|\s)(?:-u|--user)\s+(?:\$'([^']*)'|'([^']*)'|"((?:\\"|[^"])*)"|(\S+))/gi;
  let um;
  while ((um = userFlagRe.exec(normalized)) !== null) {
    const uVal = um[1] ?? um[2] ?? um[3] ?? um[4] ?? "";
    if (uVal && uVal !== "[REDACTED]") {
      extraRedactions += 1;
      authHeaderRedactions += 1;
      redactedHeaders.push("Authorization: [REDACTED]");
    }
  }

  return {
    method,
    url: urlRes.text,
    headers,
    redactedHeaders,
    body: bodyRes.text,
    redactedCount: extraRedactions,
    redactionMeta: {
      authHeaders: authHeaderRedactions,
      cookies: cookieRedactions,
      querySecrets: 0,
    },
  };
}

function tryParseJsonBody(text) {
  if (!text || typeof text !== "string") return null;
  const t = text.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

function buildPlaywrightRequestSnippet({ url, method, headers, body, expectedStatus, redactedCount, label, graphqlError = null }) {
  const safeHeaders = { "x-repro-source": "reprosnap-local-utility", ...(headers || {}) };
  const parsedJson = tryParseJsonBody(body);
  const lines = [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test(${JSON.stringify(label)}, async ({ request }) => {`,
    `  // Auto-redacted ${redactedCount} secret(s) locally in browser ($0 AI tokens)`,
    `  const res = await request.fetch(${JSON.stringify(url)}, {`,
    `    method: ${JSON.stringify(method)},`,
    `    headers: ${JSON.stringify(safeHeaders, null, 4).replace(/\n/g, "\n    ")}${body ? "," : ""}`
  ];
  if (body) {
    if (parsedJson !== null) {
      lines.push(`    data: ${JSON.stringify(parsedJson, null, 4).replace(/\n/g, "\n    ")}`);
    } else {
      lines.push(`    data: ${JSON.stringify(body)}`);
    }
  }
  lines.push(`  });`, ``);
  if (graphqlError && expectedStatus < 400) {
    lines.push(
      `  // Observed HTTP ${expectedStatus} with ${graphqlError.kind} error: ${graphqlError.message}`,
      `  expect(res.status()).toBeLessThan(400);`,
      `  const payload = await res.json();`,
      `  expect(payload.errors ?? payload.error, '${graphqlError.kind} response should not contain errors').toBeFalsy();`,
      `});`
    );
  } else {
    lines.push(
      `  // Expected healthy response instead of observed HTTP ${expectedStatus}`,
      `  expect(res.status(), 'API should not return ${expectedStatus}').toBeLessThan(400);`,
      `});`
    );
  }
  return lines.join("\n");
}

function buildAiFixPrompt({ format, detectedMethod, detectedStatus, detectedUrl, redactedCount, errorLines, requestBody, responseBody, focusEntries }) {
  const lines = [
    `You are debugging a real browser/API failure captured and scrubbed locally by ReproSnap (zero secrets leaked; ${redactedCount} sensitive item(s) masked).`,
    ``,
    `## Failure Summary`,
    `- **Source format**: ${format.toUpperCase()}`,
    `- **Primary failing request**: \`${detectedMethod} ${detectedStatus}\` ${detectedUrl}`
  ];
  if (focusEntries && focusEntries.length > 1) {
    lines.push(`- **Additional failing HAR requests**: ${focusEntries.length - 1} more (listed below)`);
  }
  if (errorLines.length) {
    lines.push(``, `## Observed Errors`);
    errorLines.forEach((e, i) => lines.push(`${i + 1}. \`${e.slice(0, 220)}\``));
  }
  if (requestBody) {
    lines.push(``, `## Sanitized Request Payload`, "```json", requestBody.slice(0, 500), "```");
  }
  if (responseBody) {
    lines.push(``, `## Sanitized Error Response`, "```text", responseBody.slice(0, 500), "```");
  }
  lines.push(
    ``,
    `## Your Task`,
    `1. Identify the root cause of \`${detectedMethod} ${detectedStatus}\` on \`${detectedUrl}\` (check validation, null dereference, auth/CORS, or upstream timeout).`,
    `2. Propose the minimal code fix with exact file/handler changes.`,
    `3. Verify the fix against the generated Playwright regression test: \`npx playwright test reprosnap-repro.spec.ts\`.`,
    `4. Do NOT ask me to paste raw production tokens — all \`[REDACTED*]\` placeholders are intentional.`
  );
  return lines.join("\n");
}

export function convertRawInput(rawInput, { version = "0.3.7", focusIndex = 0, showAllEntries = false, presets = [], customTerms = [] } = {}) {
  const redactOpts = { presets, customTerms };
  const inputStr = String(rawInput || "");
  const trimmed = inputStr.trim();
  const rawTokens = Math.max(1, Math.ceil(inputStr.length / 4));

  // 1) Try Chrome DevTools .har JSON first
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.log && Array.isArray(parsed.log.entries)) {
        const harRes = sanitizeHarObject(parsed, redactOpts);
        const selectableEntries = showAllEntries && harRes.allEntries.length ? harRes.allEntries : harRes.focusEntries;
        const safeIdx =
          Number.isInteger(focusIndex) && focusIndex >= 0 && focusIndex < selectableEntries.length
            ? focusIndex
            : 0;
        const primary = selectableEntries[safeIdx] || {
          method: "GET",
          url: "https://app.example.com/",
          status: 500,
          statusText: "Error",
          timeMs: 0,
          headers: {},
          requestBody: "",
          responseBody: "",
          graphqlError: null,
        };
        const statusTag = primary.graphqlError
          ? `${primary.status} ${primary.graphqlError.kind} Error${primary.graphqlError.operationName ? ` (${primary.graphqlError.operationName})` : ""}`
          : String(primary.status);
        const errorLines = selectableEntries.map(
          (e) =>
            `[HAR] ${e.method} ${e.graphqlError ? `${e.status} ${e.graphqlError.kind} Error` : e.status} ${e.url} (${e.timeMs}ms)${e.responseBody ? ` -> ${e.responseBody.slice(0, 120)}` : ""}`
        );
        const sanitizedHarJson = JSON.stringify(harRes.sanitizedHar, null, 2);
        const redactionBreakdown = computeRedactionBreakdown(sanitizedHarJson, harRes.redactionMeta);
        const md = [
          `# Sanitized HAR Bug Bundle (ReproSnap v${version} · Local HAR Sanitizer)`,
          ``,
          `- **HAR Entries Scanned**: ${harRes.totalEntries} total · **${harRes.failedEntries.length} failed (4xx/5xx/0/GraphQL)**`,
          `- **Primary Endpoint**: \`${primary.method} ${statusTag}\` ${primary.url} (${primary.timeMs}ms)`,
          `- **Local Secrets Redacted**: ${harRes.redactedCount} sensitive token/header/cookie/email item(s) masked (0 network calls)`,
          ``,
          `## 1. ${showAllEntries ? "Selected HAR Network Entries" : "Failed Network Entries"} (${selectableEntries.length})`,
          ...selectableEntries.map(
            (e, i) =>
              `${i + 1}. \`${e.method} ${e.graphqlError ? `${e.status} ${e.graphqlError.kind} Error` : e.status}\` ${e.url} (${e.timeMs}ms)`
          ),
          ...(primary.requestBody ? [``, `## 2. Sanitized Request Body`, "```json", primary.requestBody, "```"] : []),
          ...(primary.responseBody ? [``, `## 3. Sanitized Response Excerpt`, "```text", primary.responseBody, "```"] : [])
        ].join("\n");

        const pw = buildPlaywrightRequestSnippet({
          url: primary.url,
          method: primary.method,
          headers: primary.headers,
          body: primary.requestBody,
          expectedStatus: primary.status || 500,
          redactedCount: harRes.redactedCount,
          graphqlError: primary.graphqlError || null,
          label: `sanitized HAR repro (${primary.method} ${statusTag})`
        });

        const safeCurl = buildSafeCurlSnippet({
          url: primary.url,
          method: primary.method,
          headers: primary.headers,
          body: primary.requestBody,
          redactedCount: harRes.redactedCount,
          options: redactOpts,
        });

        const safeFetch = buildSafeFetchSnippet({
          url: primary.url,
          method: primary.method,
          headers: primary.headers,
          body: primary.requestBody,
          redactedCount: harRes.redactedCount,
          options: redactOpts,
        });

        const httpSnippet = buildHttpClientSnippet({
          url: primary.url,
          method: primary.method,
          headers: primary.headers,
          body: primary.requestBody,
          expectedStatus: primary.status || 500,
          redactedCount: harRes.redactedCount,
          label: `HAR repro (${primary.method} ${statusTag})`,
          options: redactOpts,
        });

        const prompt = buildAiFixPrompt({
          format: "har",
          detectedMethod: primary.method,
          detectedStatus: statusTag,
          detectedUrl: primary.url,
          redactedCount: harRes.redactedCount,
          errorLines,
          requestBody: primary.requestBody,
          responseBody: primary.responseBody,
          focusEntries: selectableEntries
        });

        const outputTokens = Math.max(1, Math.ceil(md.length / 4));
        const compressionPct = Math.max(0, Math.min(99, Math.round((1 - outputTokens / Math.max(rawTokens, outputTokens)) * 100)));

        return {
          format: "har",
          md,
          pw,
          prompt,
          safeCurl,
          safeFetch,
          httpSnippet,
          sanitizedHarJson,
          redactedCount: harRes.redactedCount,
          redactionBreakdown,
          focusEntries: selectableEntries,
          allEntries: harRes.allEntries,
          focusIndex: safeIdx,
          rawLen: inputStr.length,
          rawTokens,
          outputTokens,
          compressionPct,
          detectedMethod: primary.method,
          detectedStatus: primary.status || 500,
          detectedUrl: primary.url,
          detectedHeaders: primary.headers || {},
          detectedBody: primary.requestBody || "",
          totalEntries: harRes.totalEntries,
          failedCount: harRes.failedEntries.length
        };
      }
    } catch {
      // Not valid JSON/HAR; fall through to cURL/fetch/log parser
    }
  }

  // 2) cURL, Chrome DevTools "Copy as fetch", or raw console log
  const isCurl = /^\s*curl\b/im.test(trimmed);
  const fetchParsed = !isCurl ? parseFetchSnippet(inputStr, redactOpts) : null;
  const headerScrubbed = scrubCurlAndHeaderText(inputStr);
  const cleaned = redactWithCount(headerScrubbed.text, redactOpts);
  const safe = cleaned.text.trim();
  const lines = safe.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const curlParsed = isCurl ? parseCurlCommand(inputStr, redactOpts) : null;
  const reqParsed = curlParsed || fetchParsed;
  const detectedFormat = isCurl ? "curl" : fetchParsed ? "fetch" : "log";

  const urlMatch = safe.match(/https?:\/\/[^\s'"`)]+/i);
  const methodMatch = safe.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i);
  const statusMatch = safe.match(/\b([45]\d{2})\b/);
  const errorLines = lines
    .filter((l) => /(?:Error|Exception|TypeError|ReferenceError|RangeError|SyntaxError|Failed|Uncaught|HTTP\/\d|status\s*[45]\d{2})/i.test(l))
    .slice(0, 6);

  const detectedUrl = reqParsed ? reqParsed.url : (urlMatch ? urlMatch[0] : "https://app.example.com/");
  const detectedMethod = reqParsed ? reqParsed.method : (methodMatch ? methodMatch[1].toUpperCase() : "POST");
  const detectedStatus = statusMatch ? Number(statusMatch[1]) : 500;
  const totalRedacted = Math.max(cleaned.count + headerScrubbed.count, reqParsed?.redactedCount || 0);
  const mergedMeta = {
    authHeaders: Math.max(headerScrubbed.authHeaders, reqParsed?.redactionMeta?.authHeaders || 0),
    cookies: Math.max(headerScrubbed.cookies, reqParsed?.redactionMeta?.cookies || 0),
    querySecrets: reqParsed?.redactionMeta?.querySecrets || 0,
  };
  const redactionBreakdown = computeRedactionBreakdown(safe, mergedMeta);
  const bodySnippet = lines.slice(0, 12).join("\n").slice(0, 1200);

  const formatLabel = isCurl ? "cURL" : fetchParsed ? "Copy-as-Fetch" : "Paste";
  const md = [
    `# Sanitized Bug Bundle (ReproSnap v${version} · Local ${formatLabel} Utility)`,
    ``,
    `- **Detected Endpoint**: \`${detectedMethod} ${detectedStatus}\` ${detectedUrl}`,
    `- **Local Secrets Redacted**: ${totalRedacted} sensitive pattern(s) masked before export (0 network calls)`,
    ``,
    `## 1. Extracted Errors (${Math.max(1, errorLines.length)})`,
    ...(errorLines.length
      ? errorLines.map((line, i) => `${i + 1}. \`${line.slice(0, 220)}\``)
      : [`1. \`${(lines[0] || "Paste any console/fetch/cURL/HAR log to inspect").slice(0, 220)}\``]),
    ``,
    `## 2. Redacted Log Excerpt`,
    "```text",
    bodySnippet || "(Empty input — paste raw console, cURL, Copy as fetch, or drop a .har file on the left)",
    "```"
  ].join("\n");

  const pw = buildPlaywrightRequestSnippet({
    url: detectedUrl,
    method: detectedMethod,
    headers: reqParsed?.headers || {},
    body: reqParsed?.body || "",
    expectedStatus: detectedStatus,
    redactedCount: totalRedacted,
    label: `sanitized repro from ${formatLabel} (ReproSnap Zero-Leak)`
  });

  const prompt = buildAiFixPrompt({
    format: detectedFormat,
    detectedMethod,
    detectedStatus,
    detectedUrl,
    redactedCount: totalRedacted,
    errorLines,
    requestBody: reqParsed?.body || "",
    responseBody: errorLines.join("\n"),
    focusEntries: []
  });

  const safeCurl = buildSafeCurlSnippet({
    url: detectedUrl,
    method: detectedMethod,
    headers: reqParsed?.headers || {},
    body: reqParsed?.body || "",
    redactedCount: totalRedacted,
    options: redactOpts,
  });

  const safeFetch = buildSafeFetchSnippet({
    url: detectedUrl,
    method: detectedMethod,
    headers: reqParsed?.headers || {},
    body: reqParsed?.body || "",
    redactedCount: totalRedacted,
    options: redactOpts,
  });

  const httpSnippet = buildHttpClientSnippet({
    url: detectedUrl,
    method: detectedMethod,
    headers: reqParsed?.headers || {},
    body: reqParsed?.body || "",
    expectedStatus: detectedStatus,
    redactedCount: totalRedacted,
    label: `${formatLabel} repro (${detectedMethod} ${detectedStatus})`,
    options: redactOpts,
  });

  const outputTokens = Math.max(1, Math.ceil(md.length / 4));
  const compressionPct = Math.max(0, Math.min(99, Math.round((1 - outputTokens / Math.max(rawTokens, outputTokens)) * 100)));

  return {
    format: detectedFormat,
    md,
    pw,
    prompt,
    safeCurl,
    safeFetch,
    httpSnippet,
    sanitizedHarJson: null,
    redactedCount: totalRedacted,
    redactionBreakdown,
    focusEntries: [],
    allEntries: [],
    focusIndex: 0,
    rawLen: inputStr.length,
    rawTokens,
    outputTokens,
    compressionPct,
    detectedMethod,
    detectedStatus,
    detectedUrl,
    detectedHeaders: reqParsed?.headers || {},
    detectedBody: reqParsed?.body || "",
    totalEntries: 1,
    failedCount: 1
  };
}
