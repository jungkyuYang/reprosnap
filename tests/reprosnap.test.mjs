import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sanitizeText, sanitizeSnapshot } from "../src/core/sanitizer.js";
import { generateAgentMarkdown, generatePlaywrightSpec, buildGitHubIssueUrl, buildCausalChain, generateHtmlReport } from "../src/core/bundle-generator.js";
import { createBridgeServer } from "../bin/reprosnap-bridge.mjs";

test("page-details copy includes the note and omits empty activity sections", () => {
  const text = generateAgentMarkdown({title:"Account preferences"}, "Contact dev@example.com");
  assert.match(text,/^# Page details/);
  assert.match(text,/Account preferences/);
  assert.match(text,/Reporter Note/);
  assert.doesNotMatch(text,/dev@example\.com|Suggested Agent Task|None captured/);
});

test("sanitizeText redacts Bearer, Basic, URL creds, JWT, cloud/VCS keys, hash/query/JSON secrets, and emails", () => {
  const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
  const raw = [
    "Bearer secretToken123456",
    "Basic dXNlcjpwYXNzMTIzNA==",
    "https://admin:superpass@staging.app.com/login#access_token=oauth999&sid=sess888",
    `jwt=${jwt}`,
    "ghp_1234567890abcdefghijklmnop",
    "AKIAIOSFODNN7EXAMPLE",
    "{\"password\":\"hunter2\",\"token\":\"tok123\"}",
    "dev@example.com"
  ].join(" | ");
  const clean = sanitizeText(raw);

  for (const leaked of ["secretToken123456", "dXNlcjpwYXNzMTIzNA==", "superpass", "oauth999", "sess888", "eyJhbGciOiJIUzI1NiIs", "ghp_1234567890", "AKIAIOSFODNN7EXAMPLE", "hunter2", "tok123", "dev@example.com"]) {
    assert.ok(!clean.includes(leaked), `Expected secret to be redacted: ${leaked}`);
  }
});

test("sanitizeText redacts DB/cache/broker connection string credentials (postgres, mongodb+srv, redis empty-user, amqp)", () => {
  const raw = [
    "DATABASE_URL=postgres://app_admin:PgSecret99!@db.prod.internal:5432/checkout",
    "REPLICA_URL=postgresql://readonly:ReadPass42@10.0.1.9:5432/checkout",
    "MONGO_URI=mongodb+srv://svc:MongoPass77@cluster0.acme.mongodb.net/orders",
    "REDIS_URL=redis://:RedisOnlyPass88@cache.internal:6379/0",
    "BROKER_URL=amqps://rabbit:AmqpPass11@mq.internal:5671/vhost",
    "SAFE_URL=https://example.com:8080/health"
  ].join("\n");
  const clean = sanitizeText(raw);
  for (const leak of ["PgSecret99!", "ReadPass42", "MongoPass77", "RedisOnlyPass88", "AmqpPass11"]) {
    assert.ok(!clean.includes(leak), `Expected DB/broker secret to be redacted: ${leak}`);
  }
  assert.match(clean, /postgres:\/\/\[REDACTED_CREDS\]@db\.prod\.internal:5432\/checkout/);
  assert.match(clean, /mongodb\+srv:\/\/\[REDACTED_CREDS\]@cluster0\.acme\.mongodb\.net\/orders/);
  assert.match(clean, /redis:\/\/\[REDACTED_CREDS\]@cache\.internal:6379\/0/);
  assert.match(clean, /amqps:\/\/\[REDACTED_CREDS\]@mq\.internal:5671\/vhost/);
  assert.match(clean, /SAFE_URL=https:\/\/example\.com:8080\/health/);
});

test("sanitizeText internal_net preset redacts RFC1918 private IPv4 addresses while preserving public IPs and loopback", () => {
  const sample = "Upstream 10.0.1.42:5432 -> 172.16.5.9 -> 192.168.1.20 failed (public 8.8.8.8, 172.32.0.1, loopback 127.0.0.1)";
  const defaultOut = sanitizeText(sample);
  assert.match(defaultOut, /10\.0\.1\.42/, "internal_net must remain opt-in by default");

  const masked = sanitizeText(sample, { presets: ["internal_net"] });
  assert.ok(!masked.includes("10.0.1.42"));
  assert.ok(!masked.includes("172.16.5.9"));
  assert.ok(!masked.includes("192.168.1.20"));
  assert.equal((masked.match(/\[REDACTED_PRIVATE_IP\]/g) || []).length, 3);
  assert.match(masked, /8\.8\.8\.8/);
  assert.match(masked, /172\.32\.0\.1/);
  assert.match(masked, /127\.0\.0\.1/);
});

test("generateAgentMarkdown sanitizes userNote, includes XHR error responseBody, and builds causal trigger chain", () => {
  const now = Date.now();
  const md = generateAgentMarkdown({
    capturedAt: "2026-12-03T13:05:00Z",
    url: "https://app.example.com/checkout#id_token=leak777",
    title: "Checkout",
    viewport: { width: 1440, height: 900 },
    clickTrail: [{ ts: now - 500, action: "click", selector: "#pay", locator: { kind: "role", role: "button", value: "Pay Now" }, label: "Pay Now" }],
    failedRequests: [{ ts: now - 200, transport: "xhr", method: "post", url: "https://api.example.com/pay", status: 500, durationMs: 142, responseBody: "{\"error\":\"insufficient_balance\",\"token\":\"secret_tok\"}" }],
    consoleErrors: [{ ts: now, kind: "console.error", message: "TypeError: Cannot read 'orderId'" }]
  }, "Contact me at owner@test.io with Bearer mySecretToken999");

  assert.ok(!md.includes("leak777"));
  assert.ok(!md.includes("secret_tok"));
  assert.ok(!md.includes("owner@test.io"));
  assert.ok(!md.includes("mySecretToken999"));
  assert.match(md, /Trigger Chain \(Auto-Correlated\)/);
  assert.match(md, /\[xhr\] POST 500/);
  assert.match(md, /insufficient_balance/);
});

test("generatePlaywrightSpec prevents code injection and emits semantic Playwright locators", () => {
  const spec = generatePlaywrightSpec({
    url: "https://app.example.com/cart'\nprocess.exit(1);//",
    viewport: { width: "1280; process.exit(1)", height: 720 },
    clickTrail: [
      { action: "fill", selector: "input", locator: { kind: "placeholder", value: "Coupon code" }, label: "Coupon\nprocess.exit(1)", value: "SAVE20" },
      { action: "click", selector: "button", locator: { kind: "role", role: "button", value: "Checkout" }, label: "Checkout" }
    ]
  });

  // Malicious newline injection must never become an executable top-level statement
  assert.ok(!spec.includes("\nprocess.exit(1)"));
  assert.match(spec, /width: 1280, height: 720/);
  assert.match(spec, /page\.getByPlaceholder\("Coupon code"\)\.first\(\)\.fill\("SAVE20"\)/);
  assert.match(spec, /page\.getByRole\("button", \{ name: "Checkout" \}\)\.first\(\)\.click\(\)/);
});

test("buildGitHubIssueUrl rejects path traversal and accepts valid owner/repo", () => {
  assert.throws(() => buildGitHubIssueUrl("../../evil/path", {}), /Invalid GitHub repository slug/);
  const url = buildGitHubIssueUrl("jungkyuYang/reprosnap", {
    url: "https://example.com?api_key=leak123",
    consoleErrors: [{ kind: "window.onerror", message: "ReferenceError: foo is not defined" }]
  });
  assert.ok(url.startsWith("https://github.com/jungkyuYang/reprosnap/issues/new?title="));
  assert.ok(!url.includes("leak123"));
});

test("sanitizeSnapshot excludes screenshotDataUrl by default unless opted in", () => {
  const raw = { screenshotDataUrl: "data:image/png;base64,AAA" };
  assert.equal(sanitizeSnapshot(raw).screenshotDataUrl, null);
  assert.equal(sanitizeSnapshot(raw, { includeScreenshot: true }).screenshotDataUrl, "data:image/png;base64,AAA");
});

test("manifest.json is CWS-compliant MV3 without <all_urls> or web_accessible_resources, has valid _locales, and includes all icons", () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve("manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.default_locale, "en");
  for (const loc of ["en", "ko", "ja"]) {
    const msgs = JSON.parse(fs.readFileSync(path.resolve("_locales", loc, "messages.json"), "utf8"));
    const title = msgs.appName?.message || "";
    const shortName = msgs.shortName?.message || "";
    const desc = msgs.appDesc?.message || "";
    assert.ok(title.length > 0 && title.length <= 45, `${loc} title must be <=45 chars, got ${title.length}`);
    assert.ok(shortName.length > 0 && shortName.length <= 12, `${loc} shortName must be <=12 chars, got ${shortName.length}`);
    assert.ok(desc.length > 0 && desc.length <= 132, `${loc} description must be <=132 chars, got ${desc.length}`);
  }
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "storage"]);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  for (const sz of ["16", "48", "128"]) {
    assert.ok(fs.existsSync(path.resolve(manifest.icons[sz])), `Missing icon ${sz}`);
  }
});

test("generateHtmlReport escapes XSS payloads and embeds sanitized causal chain & Playwright spec", () => {
  const html = generateHtmlReport({
    url: "https://app.example.com/pay",
    title: "<script>alert(1)</script>",
    consoleErrors: [{ ts: 2000, kind: "console.error", message: "<img src=x onerror=alert(2)> Bearer leak999" }]
  }, { userNote: "<b>note</b>", annotatedScreenshotDataUrl: "javascript:alert(3)" });

  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(!html.includes("<img src=x onerror=alert(2)>"));
  assert.ok(!html.includes("leak999"));
  assert.ok(!html.includes("javascript:alert(3)"));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Playwright Reproduction Spec/);
});

test("reprosnap-bridge /ingest writes sanitized bug-context.md, repro.spec.ts, and snapshot.json", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "reprosnap-bridge-"));
  const server = createBridgeServer({ outDir: tmpDir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        note: "Failed with Bearer secret12345",
        snapshot: {
          url: "https://staging.example.com/pay",
          consoleErrors: [{ ts: 1000, kind: "console.error", message: "Payment timeout" }]
        }
      })
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    const md = fs.readFileSync(path.join(tmpDir, "bug-context.md"), "utf8");
    assert.ok(!md.includes("secret12345"));
    assert.match(md, /Payment timeout/);
    assert.ok(fs.existsSync(path.join(tmpDir, "repro.spec.ts")));
    assert.ok(fs.existsSync(path.join(tmpDir, "snapshot.json")));
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("opt-in domain redaction presets (kr_pii, fintech, saas_webhook) and Playwright CI workflow builder work cleanly", async () => {
  const { DOMAIN_REDACTION_PRESETS, buildPlaywrightCiWorkflow } = await import("../src/core/sanitizer.js");
  assert.ok(DOMAIN_REDACTION_PRESETS.kr_pii.length >= 2);
  assert.ok(DOMAIN_REDACTION_PRESETS.fintech.length >= 2);
  assert.ok(DOMAIN_REDACTION_PRESETS.saas_webhook.length >= 3);

  const sample = [
    "rrn=900101-1234567 phone=010-9876-5432",
    "card=4111-1111-1111-1234 iban=DE89370400440532013000",
    "whsec_1234567890abcdef123456 https://hooks.slack.com/services/T000/B000/XXXX https://discord.com/api/webhooks/123456/abcdef_123"
  ].join(" ");

  // Backwards-compatible default sanitizeText leaves opt-in domain tokens untouched
  const defaultOut = sanitizeText(sample);
  assert.ok(defaultOut.includes("010-9876-5432"));

  const fullOut = sanitizeText(sample, { presets: ["kr_pii", "fintech", "saas_webhook"] });
  assert.ok(!fullOut.includes("900101-1234567"));
  assert.ok(!fullOut.includes("010-9876-5432"));
  assert.ok(!fullOut.includes("4111-1111-1111-1234"));
  assert.ok(!fullOut.includes("DE89370400440532013000"));
  assert.ok(!fullOut.includes("whsec_1234567890abcdef123456"));
  assert.ok(!fullOut.includes("hooks.slack.com/services/T000"));
  assert.ok(!fullOut.includes("discord.com/api/webhooks/123456"));
  assert.match(fullOut, /\[REDACTED_KR_RRN\]/);
  assert.match(fullOut, /\[REDACTED_CARD\]/);
  assert.match(fullOut, /\[REDACTED_WEBHOOK_SECRET\]/);

  const ci = buildPlaywrightCiWorkflow("tests/checkout-repro.spec.ts");
  assert.match(ci, /name: ReproSnap Regression Check/);
  assert.match(ci, /npx playwright install --with-deps chromium/);
  assert.match(ci, /npx playwright test tests\/checkout-repro\.spec\.ts/);
});

test("landing page wires domain redaction preset checkboxes and 1-click GitHub Actions CI copy button with KO/EN i18n", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "landing", "index.html"), "utf8");
  assert.match(html, /data-redact-preset="kr_pii"/);
  assert.match(html, /data-redact-preset="fintech"/);
  assert.match(html, /data-redact-preset="saas_webhook"/);
  assert.match(html, /id="copyCiBtn"/);
  assert.match(html, /copyCiBtn:\s*"CI Workflow \(\.yml\)"/);
  assert.match(html, /copyCiBtn:\s*"CI 워크플로 \(\.yml\)"/);
});

test("buildCypressRequestSnippet and buildPostmanCollectionJson export sanitized Cypress & Postman v2.1 payloads", async () => {
  const { buildCypressRequestSnippet, buildPostmanCollectionJson } = await import("../src/core/log-converter.js");
  const cy = buildCypressRequestSnippet({
    url: "https://api.example.com/pay?token=secret999",
    method: "POST",
    headers: { Authorization: "Bearer tok_live_123456", "Content-Type": "application/json" },
    body: '{"email":"alice@example.com"}',
    expectedStatus: 502,
    redactedCount: 3
  });
  assert.match(cy, /cy\.request\(/);
  assert.ok(!cy.includes("secret999"));
  assert.ok(!cy.includes("tok_live_123456"));
  assert.ok(!cy.includes("alice@example.com"));

  const pmRaw = buildPostmanCollectionJson({
    url: "https://api.example.com/pay?api_key=abc123",
    method: "POST",
    headers: { Authorization: "Bearer hidden_jwt" },
    body: '{"user":"bob@example.com"}'
  });
  const pm = JSON.parse(pmRaw);
  assert.match(pm.info.schema, /v2\.1\.0\/collection\.json/);
  assert.equal(pm.item[0].request.method, "POST");
  assert.equal(pm.item[0].request.header[0].value, "[REDACTED]");
  assert.ok(!pmRaw.includes("abc123"));
  assert.ok(!pmRaw.includes("hidden_jwt"));
  assert.ok(!pmRaw.includes("bob@example.com"));
});

test("landing page wires Cypress (.cy.ts) and Postman (.json) multi-framework exports with KO/EN i18n", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "landing", "index.html"), "utf8");
  assert.match(html, /id="copyCypressBtn"/);
  assert.match(html, /id="copyPostmanBtn"/);
  assert.match(html, /id="downloadPostmanBtn"/);
  assert.match(html, /copyCypressBtn:\s*"Cypress \(\.cy\.ts\)"/);
  assert.match(html, /copyPostmanBtn:\s*"Postman \(\.json\)"/);
  assert.match(html, /downloadPostmanBtn:\s*"Save Postman \.json"/);
  assert.match(html, /downloadPostmanBtn:\s*"Postman \.json 저장"/);
});

test("buildPostmanCollectionJson exports all sanitized failing HAR entries into multi-item collection", async () => {
  const { buildPostmanCollectionJson } = await import("../src/core/log-converter.js");
  const raw = buildPostmanCollectionJson({
    entries: [
      {
        method: "POST",
        url: "https://api.example.com/checkout?token=secretA",
        headers: { Authorization: "Bearer secret_jwt_1", "content-type": "application/json" },
        requestBody: '{"email":"one@example.com"}'
      },
      {
        method: "POST",
        url: "https://api.example.com/graphql",
        headers: { "content-type": "application/json" },
        requestBody: '{"operationName":"GetOrder"}'
      }
    ]
  });
  const parsed = JSON.parse(raw);
  assert.equal(parsed.item.length, 2);
  assert.match(parsed.item[0].name, /^1\. POST /);
  assert.match(parsed.item[1].name, /^2\. POST /);
  assert.ok(!raw.includes("secretA"));
  assert.ok(!raw.includes("secret_jwt_1"));
  assert.ok(!raw.includes("one@example.com"));
});

test("landing buildOutputs returns detectedUrl, detectedHeaders, and detectedBody across HAR, paste, and simulator branches", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "landing", "index.html"), "utf8");
  const urlMatches = html.match(/detectedUrl:\s*/g) || [];
  const headerMatches = html.match(/detectedHeaders:\s*/g) || [];
  const bodyMatches = html.match(/detectedBody:\s*/g) || [];
  assert.ok(urlMatches.length >= 2, `Expected detectedUrl in HAR + simulator branches (and shorthand in paste), got ${urlMatches.length}`);
  assert.ok(html.includes("detectedUrl,"), "paste branch must return detectedUrl");
  assert.equal(headerMatches.length, 3, `Expected detectedHeaders in all 3 buildOutputs branches, got ${headerMatches.length}`);
  assert.equal(bodyMatches.length, 3, `Expected detectedBody in all 3 buildOutputs branches, got ${bodyMatches.length}`);
});

test("landing page imports canonical core ES modules instead of duplicating export serializers", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "landing", "index.html"), "utf8");
  assert.match(html, /<script\s+type="module">/);
  assert.match(html, /REDACTION_PATTERNS[\s\S]*from\s*"\.\/core\/sanitizer\.js"/);
  assert.match(html, /DOMAIN_REDACTION_PRESETS[\s\S]*from\s*"\.\/core\/sanitizer\.js"/);
  assert.match(html, /buildPlaywrightCiWorkflow[\s\S]*from\s*"\.\/core\/sanitizer\.js"/);
  assert.match(html, /buildCypressRequestSnippet[\s\S]*from\s*"\.\/core\/log-converter\.js"/);
  assert.match(html, /buildPostmanCollectionJson[\s\S]*from\s*"\.\/core\/log-converter\.js"/);
  assert.match(html, /computeRedactionBreakdown[\s\S]*from\s*"\.\/core\/log-converter\.js"/);
  assert.ok(!html.includes("const REDACT_PATTERNS = ["), "landing must not duplicate REDACTION_PATTERNS");
  assert.ok(!html.includes("const DOMAIN_PRESET_PATTERNS = {"), "landing must not duplicate DOMAIN_REDACTION_PRESETS");
  assert.ok(!html.includes("function computeRedactionBreakdown("), "landing must not duplicate computeRedactionBreakdown");
  assert.ok(!html.includes("function sanitizeHeaderList("), "landing must not duplicate sanitizeHeaderList");
  assert.ok(!html.includes("function detectGraphqlOrRpcError("), "landing must not duplicate detectGraphqlOrRpcError");
  assert.match(html, /coreSanitizeHarObject/);
  assert.match(html, /coreParseFetchSnippet/);
  assert.match(html, /coreParseCurlCommand/);
  assert.equal(
    fs.readFileSync(path.join(process.cwd(), "src", "core", "log-converter.js"), "utf8"),
    fs.readFileSync(path.join(process.cwd(), "docs", "core", "log-converter.js"), "utf8")
  );
  assert.equal(
    fs.readFileSync(path.join(process.cwd(), "src", "core", "sanitizer.js"), "utf8"),
    fs.readFileSync(path.join(process.cwd(), "docs", "core", "sanitizer.js"), "utf8")
  );
});

test("core log-converter parsers support opt-in domain presets and customTerms across HAR, cURL, fetch, and raw logs", async () => {
  const { parseCurlCommand, parseFetchSnippet, sanitizeHarObject, convertRawInput } = await import("../src/core/log-converter.js");
  const opts = { presets: ["kr_pii", "fintech"], customTerms: ["staging.acme.dev", "tenant_42"] };

  const curl = parseCurlCommand(
    `curl -X POST "https://staging.acme.dev/pay" -d '{"phone":"010-1234-5678","tenant":"tenant_42"}'`,
    opts
  );
  assert.ok(curl.url.includes("[REDACTED_CUSTOM]"));
  assert.ok(curl.body.includes("[REDACTED_KR_PHONE]"));
  assert.ok(curl.body.includes("[REDACTED_CUSTOM]"));
  assert.ok(!curl.body.includes("010-1234-5678"));
  assert.ok(!curl.url.includes("staging.acme.dev"));

  const fetched = parseFetchSnippet(
    `fetch("https://staging.acme.dev/v2/card", { method: "POST", body: "{\\"card\\":\\"4111-2222-3333-4444\\"}" })`,
    opts
  );
  assert.ok(fetched.url.includes("[REDACTED_CUSTOM]"));
  assert.ok(fetched.body.includes("[REDACTED_CARD]"));
  assert.ok(!fetched.body.includes("4111-2222-3333-4444"));

  const har = sanitizeHarObject(
    {
      log: {
        entries: [
          {
            request: {
              method: "POST",
              url: "https://staging.acme.dev/users",
              headers: [],
              cookies: [],
              queryString: [],
              postData: { text: '{"rrn":"900101-1234567","tenant":"tenant_42"}' }
            },
            response: { status: 500, statusText: "Error", headers: [], cookies: [], content: { text: "fail tenant_42" } }
          }
        ]
      }
    },
    opts
  );
  assert.ok(har.focusEntries[0].url.includes("[REDACTED_CUSTOM]"));
  assert.ok(har.focusEntries[0].requestBody.includes("[REDACTED_KR_RRN]"));
  assert.ok(!har.focusEntries[0].requestBody.includes("900101-1234567"));

  const converted = convertRawInput(`POST https://staging.acme.dev/api 500 phone=010-9876-5432 tenant_42`, opts);
  assert.ok(!converted.md.includes("staging.acme.dev"));
  assert.ok(!converted.md.includes("010-9876-5432"));
  assert.ok(!converted.md.includes("tenant_42"));
});

test("sanitizeText redacts PEM private keys and modern 2026 AI/SaaS provider keys", () => {
  const raw = [
    "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAzFAKEKEYDATA1234567890\n-----END RSA PRIVATE KEY-----",
    "pplx-1234567890abcdefghijklmnop",
    "xai-9876543210zyxwvutsrqponmlk",
    "lin_api_AbCdEfGhIjKlMnOpQrStUvWxYz",
    "sbp_1234567890abcdef1234567890",
    "sb_secret_AbCdEfGhIjKlMnOpQrStUvWx",
    "re_1234567890AbCdEfGhIjKlMnOp"
  ].join(" | ");
  const clean = sanitizeText(raw);

  assert.match(clean, /\[REDACTED_PRIVATE_KEY\]/);
  for (const leaked of [
    "MIIEpAIBAAKCAQEAzFAKEKEYDATA1234567890",
    "pplx-1234567890",
    "xai-9876543210",
    "lin_api_AbCdEfGh",
    "sbp_1234567890",
    "sb_secret_AbCdEfGh",
    "re_1234567890"
  ]) {
    assert.ok(!clean.includes(leaked), `Expected modern secret to be redacted: ${leaked}`);
  }
});
