import { sanitizeSnapshot, sanitizeText } from "./sanitizer.js";

const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * Deterministic causal trigger chain (0 AI tokens):
 * Correlates the latest interaction -> failed HTTP request -> console error within a 2.5s window.
 */
export function buildCausalChain(s) {
  const chain = [];
  const lastErr = s.consoleErrors[s.consoleErrors.length - 1];
  const lastNet = s.failedRequests[s.failedRequests.length - 1];
  const anchorTs = lastErr?.ts || lastNet?.ts || 0;

  if (anchorTs > 0) {
    const triggerStep = [...s.clickTrail].reverse().find((c) => c.ts > 0 && anchorTs - c.ts >= 0 && anchorTs - c.ts <= 2500);
    if (triggerStep) {
      chain.push(`${triggerStep.action === "fill" ? "Fill" : "Click"} "${triggerStep.label || triggerStep.selector}"`);
    }
    if (lastNet && (!lastErr || Math.abs(lastErr.ts - lastNet.ts) <= 2500)) {
      chain.push(`${lastNet.method} ${lastNet.url} -> ${lastNet.status} (${lastNet.durationMs}ms)`);
    }
    if (lastErr) {
      chain.push(`${lastErr.kind}: ${lastErr.message.slice(0, 120)}`);
    }
  }
  return chain;
}

/**
 * Generates an AI-Coding-Agent-ready Markdown bug bundle (Claude Code / Cursor / Codex).
 * Zero AI token cost — deterministic, causal, and privacy-sanitized.
 */
export function generateAgentMarkdown(rawSnapshot, userNote = "") {
  const s = sanitizeSnapshot(rawSnapshot);
  const safeNote = sanitizeText(userNote).trim();
  const chain = buildCausalChain(s);

  const details = [
    `- **URL**: ${s.url || "(unknown)"}`,
    `- **Title**: ${s.title || "(untitled)"}`,
    `- **Viewport**: ${s.viewport.width}x${s.viewport.height}`,
    `- **Captured At**: ${s.capturedAt}`,
    safeNote ? `- **Reporter Note**: ${safeNote}` : null
  ].filter(Boolean);
  if (!s.consoleErrors.length && !s.failedRequests.length && !s.clickTrail.length) {
    return ["# Page details (ReproSnap)", "", ...details].join("\n");
  }
  const lines = [
    "# Bug report (ReproSnap)", "", ...details,
    chain.length >= 2 ? `- **Trigger Chain (Auto-Correlated)**: ${chain.join(" -> ")}` : null,
    ``,
    `## 1. Console & Runtime Errors (${s.consoleErrors.length})`,
    s.consoleErrors.length === 0
      ? `- None captured`
      : s.consoleErrors.map((e, i) => `${i + 1}. \`[${e.kind}]\` ${e.message}`).join("\n"),
    ``,
    `## 2. Failed Network Requests (${s.failedRequests.length})`,
    s.failedRequests.length === 0
      ? `- None captured`
      : s.failedRequests
          .map((r, i) => {
            const bodyPart = r.responseBody ? `\n   - Response: \`${r.responseBody.slice(0, 260)}\`` : "";
            return `${i + 1}. \`[${r.transport}] ${r.method} ${r.status}\` ${r.url} (${r.durationMs}ms)${r.error ? ` — ${r.error}` : ""}${bodyPart}`;
          })
          .join("\n"),
    ``,
    `## 3. Interaction Trail (${s.clickTrail.length} steps)`,
    s.clickTrail.length === 0
      ? `- None captured`
      : s.clickTrail
          .map((c, i) => {
            const verb = c.action === "fill" ? `Fill \`${c.selector}\` with \`${c.value || "[REDACTED]"}\`` : `Click \`${c.selector}\``;
            return `${i + 1}. ${verb}${c.label ? ` ("${c.label}")` : ""}`;
          })
          .join("\n"),
    ``,
    `## 4. Suggested Agent Task`,
    `1. Reproduce the failure using the Playwright spec or interaction trail above.`,
    `2. Inspect the root cause of the console/network errors listed in Sections 1–2.`,
    `3. Keep the regression test passing before finalizing the fix.`
  ].filter((x) => x !== null);

  return lines.join("\n");
}

function buildPlaywrightLocatorExpr(step) {
  const loc = step.locator;
  if (loc && loc.value) {
    if (loc.kind === "testid") return `page.getByTestId(${JSON.stringify(loc.value)})`;
    if (loc.kind === "role" && loc.role) return `page.getByRole(${JSON.stringify(loc.role)}, { name: ${JSON.stringify(loc.value)} })`;
    if (loc.kind === "label") return `page.getByLabel(${JSON.stringify(loc.value)})`;
    if (loc.kind === "placeholder") return `page.getByPlaceholder(${JSON.stringify(loc.value)})`;
    if (loc.kind === "text") return `page.getByText(${JSON.stringify(loc.value)})`;
  }
  return `page.locator(${JSON.stringify(step.selector || "body")})`;
}

/**
 * Generates an injection-safe, executable Playwright (.spec.ts) reproduction test.
 * All dynamic strings use JSON.stringify and comments strip line terminators.
 */
export function generatePlaywrightSpec(rawSnapshot) {
  const s = sanitizeSnapshot(rawSnapshot);
  const targetUrl = JSON.stringify(s.url || "http://localhost:3000");

  const stepsCode = s.clickTrail.length
    ? s.clickTrail
        .map((c, i) => {
          const safeComment = c.label ? `: ${c.label.replace(/[\r\n\u2028\u2029]+/g, " ")}` : "";
          const locatorExpr = buildPlaywrightLocatorExpr(c);
          if (c.action === "fill") {
            const fillVal = c.value === "[ENV_SECRET]" ? `process.env.REPRO_INPUT_${i + 1} ?? ''` : JSON.stringify(c.value || "");
            return `  // Step ${i + 1}${safeComment}\n  await ${locatorExpr}.first().fill(${fillVal});`;
          }
          return `  // Step ${i + 1}${safeComment}\n  await ${locatorExpr}.first().click();`;
        })
        .join("\n")
    : `  // No interaction steps recorded — add steps here`;

  return `import { test, expect } from '@playwright/test';

test('repro captured by ReproSnap', async ({ page }) => {
  const consoleErrors: string[] = [];
  const failedResponses: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400) failedResponses.push(\`\${res.status()} \${res.url()}\`);
  });

  await page.setViewportSize({ width: ${s.viewport.width}, height: ${s.viewport.height} });
  await page.goto(${targetUrl}, { waitUntil: 'domcontentloaded' });

${stepsCode}

  // Assert zero console errors and zero 4xx/5xx responses after fix
  expect(consoleErrors, 'Expected no console/runtime errors').toEqual([]);
  expect(failedResponses, 'Expected no failed HTTP requests').toEqual([]);
});
`;
}

export function buildGitHubIssueUrl(repoSlug, rawSnapshot, userNote = "") {
  const cleanRepo = String(repoSlug || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\/$/, "");
  if (!REPO_SLUG_RE.test(cleanRepo)) {
    throw new Error("Invalid GitHub repository slug. Expected format: owner/repo");
  }
  const s = sanitizeSnapshot(rawSnapshot);
  const firstErr = s.consoleErrors[0]?.message || s.failedRequests[0]?.url || "UI / Runtime Bug";
  const title = `[Bug] ${firstErr.slice(0, 72)}`;
  const body = generateAgentMarkdown(s, userNote).slice(0, 3500);
  return `https://github.com/${cleanRepo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates a self-contained, XSS-safe offline HTML bug report for Slack/Jira/Linear sharing.
 */
export function generateHtmlReport(rawSnapshot, { userNote = "", annotatedScreenshotDataUrl = null } = {}) {
  const s = sanitizeSnapshot(rawSnapshot, { includeScreenshot: false });
  const safeNote = sanitizeText(userNote).trim();
  const chain = buildCausalChain(s);
  const spec = generatePlaywrightSpec(s);
  const safeImg = annotatedScreenshotDataUrl && String(annotatedScreenshotDataUrl).startsWith("data:image/png;base64,")
    ? annotatedScreenshotDataUrl
    : null;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ReproSnap Report — ${escapeHtml(s.title || s.url || "Bug")}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0b1120;color:#e2e8f0;max-width:960px;margin:0 auto;padding:24px;line-height:1.5}
  h1{font-size:22px;margin:0 0 6px;color:#f8fafc} .meta{color:#94a3b8;font-size:13px;margin-bottom:18px}
  .card{background:#111827;border:1px solid #1f2937;border-radius:10px;padding:16px;margin-bottom:16px}
  .chain{background:#172554;border:1px solid #1d4ed8;color:#bfdbfe;padding:10px 14px;border-radius:8px;font-size:13px;margin-bottom:16px}
  pre{background:#020617;border:1px solid #1e293b;padding:12px;border-radius:8px;overflow-x:auto;font-size:12px;color:#e2e8f0}
  img{max-width:100%;border-radius:8px;border:1px solid #334155}
  ul{padding-left:18px;margin:6px 0 0} li{margin-bottom:6px;font-size:13px}
  .tag{display:inline-block;background:#1e293b;color:#38bdf8;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:600;margin-right:6px}
</style>
</head>
<body>
  <h1>ReproSnap Bug Report</h1>
  <div class="meta">${escapeHtml(s.url)} · ${s.viewport.width}x${s.viewport.height} · ${escapeHtml(s.capturedAt)}</div>
  ${safeNote ? `<div class="card"><strong>Reporter Note:</strong> ${escapeHtml(safeNote)}</div>` : ""}
  ${chain.length >= 2 ? `<div class="chain"><strong>Trigger Chain:</strong> ${escapeHtml(chain.join(" -> "))}</div>` : ""}
  ${safeImg ? `<div class="card"><h2>Annotated Screenshot</h2><img src="${safeImg}" alt="Annotated bug screenshot" /></div>` : ""}
  <div class="card"><h2>Console &amp; Runtime Errors (${s.consoleErrors.length})</h2><ul>${s.consoleErrors.length ? s.consoleErrors.map((e) => `<li><span class="tag">${escapeHtml(e.kind)}</span>${escapeHtml(e.message)}</li>`).join("") : "<li>None</li>"}</ul></div>
  <div class="card"><h2>Failed Network Requests (${s.failedRequests.length})</h2><ul>${s.failedRequests.length ? s.failedRequests.map((r) => `<li><span class="tag">${escapeHtml(r.transport)} ${escapeHtml(r.method)} ${r.status}</span>${escapeHtml(r.url)} (${r.durationMs}ms)${r.responseBody ? `<pre>${escapeHtml(r.responseBody.slice(0, 300))}</pre>` : ""}</li>`).join("") : "<li>None</li>"}</ul></div>
  <div class="card"><h2>Playwright Reproduction Spec (.spec.ts)</h2><pre>${escapeHtml(spec)}</pre></div>
</body>
</html>`;
}
