/**
 * Deterministic zero-install HAR / cURL / Console Log sanitizer & repro converter (0 AI tokens, 100% local).
 * Reuses ReproSnap's 8-pattern secret redactor + sensitive HTTP header/cookie scrubbing.
 */
import { REDACTION_PATTERNS } from "./sanitizer.js";

const SENSITIVE_HEADER_RE = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|x-session-token|x-amz-security-token)$/i;

export function redactWithCount(text) {
  let out = String(text ?? "");
  let count = 0;
  for (const p of REDACTION_PATTERNS) {
    const m = out.match(p.regex);
    if (m) {
      count += m.length;
      out = out.replace(p.regex, p.replacement);
    }
  }
  return { text: out, count };
}

function sanitizeHeaderList(headers) {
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
      const r = redactWithCount(rawVal);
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

export function sanitizeHarObject(harObj) {
  if (!harObj || typeof harObj !== "object" || !harObj.log || !Array.isArray(harObj.log.entries)) {
    return null;
  }
  let redactedCount = 0;
  const sanitizedEntries = [];
  const failedSummaries = [];
  const allSummaries = [];

  for (const entry of harObj.log.entries) {
    const req = entry?.request || {};
    const res = entry?.response || {};

    const urlRes = redactWithCount(req.url || "");
    redactedCount += urlRes.count;

    const reqHeaders = sanitizeHeaderList(req.headers);
    redactedCount += reqHeaders.count;

    const reqCookies = sanitizeCookieList(req.cookies);
    redactedCount += reqCookies.count;

    const queryString = (Array.isArray(req.queryString) ? req.queryString : []).map((q) => {
      const qName = String(q?.name || "");
      const qVal = String(q?.value ?? "");
      if (/(?:token|secret|key|auth|password|passwd|session|sid|jwt|csrf|sig|code)/i.test(qName)) {
        if (qVal && qVal !== "[REDACTED]") redactedCount += 1;
        return { ...q, value: "[REDACTED]" };
      }
      const r = redactWithCount(qVal);
      redactedCount += r.count;
      return { ...q, value: r.text };
    });

    let postData = req.postData ? { ...req.postData } : undefined;
    if (postData) {
      if (typeof postData.text === "string") {
        const pr = redactWithCount(postData.text);
        redactedCount += pr.count;
        postData.text = pr.text;
      }
      if (Array.isArray(postData.params)) {
        postData.params = postData.params.map((p) => {
          const pr = redactWithCount(p?.value ?? "");
          redactedCount += pr.count;
          return { ...p, value: pr.text };
        });
      }
    }

    const resHeaders = sanitizeHeaderList(res.headers);
    redactedCount += resHeaders.count;

    const resCookies = sanitizeCookieList(res.cookies);
    redactedCount += resCookies.count;

    let content = res.content ? { ...res.content } : undefined;
    if (content && typeof content.text === "string") {
      const cr = redactWithCount(content.text);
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

    const summary = {
      method: cleanEntry.request.method,
      url: cleanEntry.request.url,
      status: cleanEntry.response.status,
      statusText: cleanEntry.response.statusText,
      timeMs: Math.max(0, Math.round(Number(entry?.time) || 0)),
      headers: safeReqHeaders,
      requestBody: postData?.text ? postData.text.slice(0, 600) : "",
      responseBody: content?.text ? content.text.slice(0, 600) : ""
    };
    allSummaries.push(summary);
    if (summary.status >= 400 || summary.status === 0) {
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
    totalEntries: sanitizedEntries.length,
    failedEntries: failedSummaries,
    focusEntries: failedSummaries.length ? failedSummaries.slice(0, 5) : allSummaries.slice(0, 3)
  };
}

export function parseCurlCommand(rawInput) {
  const src = String(rawInput || "");
  const normalized = src.replace(/\\\r?\n/g, " ");
  let extraRedactions = 0;

  const urlMatch = normalized.match(/['"]?(https?:\/\/[^\s'"]+)['"]?/i);
  const rawUrl = urlMatch ? urlMatch[1] : "https://app.example.com/";
  const urlRes = redactWithCount(rawUrl);
  extraRedactions += urlRes.count;

  const explicitMethod = normalized.match(/(?:-X|--request)\s+['"]?([A-Z]+)['"]?/i);
  const dataMatch = normalized.match(/(?:-d|--data|--data-raw|--data-binary)\s+(?:'([^']*)'|"((?:\\"|[^"])*)"|(\S+))/);
  const rawBody = dataMatch ? (dataMatch[1] ?? dataMatch[2]?.replace(/\\"/g, '"') ?? dataMatch[3] ?? "") : "";
  const bodyRes = redactWithCount(rawBody);
  extraRedactions += bodyRes.count;

  const method = explicitMethod
    ? explicitMethod[1].toUpperCase()
    : rawBody
      ? "POST"
      : "GET";

  const headers = {};
  const redactedHeaders = [];
  const headerRe = /(?:-H|--header)\s+(?:'([^']*)'|"((?:\\"|[^"])*)")/gi;
  let hm;
  while ((hm = headerRe.exec(normalized)) !== null) {
    const pair = hm[1] ?? hm[2] ?? "";
    const colon = pair.indexOf(":");
    if (colon <= 0) continue;
    const name = pair.slice(0, colon).trim();
    const val = pair.slice(colon + 1).trim();
    if (SENSITIVE_HEADER_RE.test(name)) {
      if (val && val !== "[REDACTED]") extraRedactions += 1;
      redactedHeaders.push(`${name}: [REDACTED]`);
    } else {
      const vr = redactWithCount(val);
      extraRedactions += vr.count;
      const ln = name.toLowerCase();
      if (ln === "content-type" || ln === "accept" || ln === "x-requested-with") {
        headers[ln] = vr.text;
      }
      redactedHeaders.push(`${name}: ${vr.text}`);
    }
  }

  return {
    method,
    url: urlRes.text,
    headers,
    redactedHeaders,
    body: bodyRes.text,
    redactedCount: extraRedactions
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

function buildPlaywrightRequestSnippet({ url, method, headers, body, expectedStatus, redactedCount, label }) {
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
  lines.push(
    `  });`,
    ``,
    `  // Expected healthy response instead of observed HTTP ${expectedStatus}`,
    `  expect(res.status(), 'API should not return ${expectedStatus}').toBeLessThan(400);`,
    `});`
  );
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

export function convertRawInput(rawInput, { version = "0.3.6" } = {}) {
  const inputStr = String(rawInput || "");
  const trimmed = inputStr.trim();
  const rawTokens = Math.max(1, Math.ceil(inputStr.length / 4));

  // 1) Try Chrome DevTools .har JSON first
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.log && Array.isArray(parsed.log.entries)) {
        const harRes = sanitizeHarObject(parsed);
        const primary = harRes.focusEntries[0] || {
          method: "GET",
          url: "https://app.example.com/",
          status: 500,
          statusText: "Error",
          timeMs: 0,
          headers: {},
          requestBody: "",
          responseBody: ""
        };
        const errorLines = harRes.focusEntries.map(
          (e) => `[HAR] ${e.method} ${e.status} ${e.url} (${e.timeMs}ms)${e.responseBody ? ` -> ${e.responseBody.slice(0, 120)}` : ""}`
        );
        const md = [
          `# Sanitized HAR Bug Bundle (ReproSnap v${version} · Local HAR Sanitizer)`,
          ``,
          `- **HAR Entries Scanned**: ${harRes.totalEntries} total · **${harRes.failedEntries.length} failed (4xx/5xx/0)**`,
          `- **Primary Endpoint**: \`${primary.method} ${primary.status}\` ${primary.url} (${primary.timeMs}ms)`,
          `- **Local Secrets Redacted**: ${harRes.redactedCount} sensitive token/header/cookie/email item(s) masked (0 network calls)`,
          ``,
          `## 1. Failed Network Entries (${harRes.focusEntries.length})`,
          ...harRes.focusEntries.map((e, i) => `${i + 1}. \`${e.method} ${e.status}\` ${e.url} (${e.timeMs}ms)`),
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
          label: `sanitized HAR repro (${primary.method} ${primary.status})`
        });

        const prompt = buildAiFixPrompt({
          format: "har",
          detectedMethod: primary.method,
          detectedStatus: primary.status || 500,
          detectedUrl: primary.url,
          redactedCount: harRes.redactedCount,
          errorLines,
          requestBody: primary.requestBody,
          responseBody: primary.responseBody,
          focusEntries: harRes.focusEntries
        });

        const outputTokens = Math.max(1, Math.ceil(md.length / 4));
        const compressionPct = Math.max(0, Math.min(99, Math.round((1 - outputTokens / Math.max(rawTokens, outputTokens)) * 100)));

        return {
          format: "har",
          md,
          pw,
          prompt,
          sanitizedHarJson: JSON.stringify(harRes.sanitizedHar, null, 2),
          redactedCount: harRes.redactedCount,
          rawLen: inputStr.length,
          rawTokens,
          outputTokens,
          compressionPct,
          detectedMethod: primary.method,
          detectedStatus: primary.status || 500,
          detectedUrl: primary.url,
          totalEntries: harRes.totalEntries,
          failedCount: harRes.failedEntries.length
        };
      }
    } catch {
      // Not valid JSON/HAR; fall through to cURL/log parser
    }
  }

  // 2) cURL or Console/Fetch raw log
  const isCurl = /^\s*curl\b/im.test(trimmed);
  const cleaned = redactWithCount(inputStr);
  const safe = cleaned.text.trim();
  const lines = safe.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const curlParsed = isCurl ? parseCurlCommand(inputStr) : null;

  const urlMatch = safe.match(/https?:\/\/[^\s'"`)]+/i);
  const methodMatch = safe.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i);
  const statusMatch = safe.match(/\b([45]\d{2})\b/);
  const errorLines = lines
    .filter((l) => /(?:Error|Exception|TypeError|ReferenceError|RangeError|SyntaxError|Failed|Uncaught|HTTP\/\d|status\s*[45]\d{2})/i.test(l))
    .slice(0, 6);

  const detectedUrl = curlParsed ? curlParsed.url : (urlMatch ? urlMatch[0] : "https://app.example.com/");
  const detectedMethod = curlParsed ? curlParsed.method : (methodMatch ? methodMatch[1].toUpperCase() : "POST");
  const detectedStatus = statusMatch ? Number(statusMatch[1]) : 500;
  const totalRedacted = Math.max(cleaned.count, curlParsed?.redactedCount || 0);
  const bodySnippet = lines.slice(0, 12).join("\n").slice(0, 1200);

  const md = [
    `# Sanitized Bug Bundle (ReproSnap v${version} · Local ${isCurl ? "cURL" : "Paste"} Utility)`,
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
    bodySnippet || "(Empty input — paste raw console, cURL, or drop a .har file on the left)",
    "```"
  ].join("\n");

  const pw = buildPlaywrightRequestSnippet({
    url: detectedUrl,
    method: detectedMethod,
    headers: curlParsed?.headers || {},
    body: curlParsed?.body || "",
    expectedStatus: detectedStatus,
    redactedCount: totalRedacted,
    label: "sanitized repro from pasted log (ReproSnap Zero-Leak)"
  });

  const prompt = buildAiFixPrompt({
    format: isCurl ? "curl" : "log",
    detectedMethod,
    detectedStatus,
    detectedUrl,
    redactedCount: totalRedacted,
    errorLines,
    requestBody: curlParsed?.body || "",
    responseBody: errorLines.join("\n"),
    focusEntries: []
  });

  const outputTokens = Math.max(1, Math.ceil(md.length / 4));
  const compressionPct = Math.max(0, Math.min(99, Math.round((1 - outputTokens / Math.max(rawTokens, outputTokens)) * 100)));

  return {
    format: isCurl ? "curl" : "log",
    md,
    pw,
    prompt,
    sanitizedHarJson: null,
    redactedCount: totalRedacted,
    rawLen: inputStr.length,
    rawTokens,
    outputTokens,
    compressionPct,
    detectedMethod,
    detectedStatus,
    detectedUrl,
    totalEntries: 1,
    failedCount: 1
  };
}
