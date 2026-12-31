import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildHttpClientSnippet,
  buildSafeCurlSnippet,
  buildSafeFetchSnippet,
  convertRawInput,
  extractRedactionAuditRows,
  filterHarEntries,
  maskSecretPreview,
  parseCurlCommand,
  parseFetchSnippet,
  sanitizeHarObject
} from "../src/core/log-converter.js";

const SAMPLE_HAR = {
  log: {
    version: "1.2",
    entries: [
      {
        time: 38,
        request: {
          method: "GET",
          url: "https://app.example.com/api/me",
          headers: [{ name: "Cookie", value: "session_id=top_secret_cookie_123" }],
          cookies: [{ name: "session_id", value: "top_secret_cookie_123" }],
          queryString: []
        },
        response: { status: 200, statusText: "OK", headers: [], cookies: [], content: { text: "{\"email\":\"dev@example.com\"}" } }
      },
      {
        time: 295,
        request: {
          method: "POST",
          url: "https://api.example.com/v2/checkout?access_token=tok_live_987654321",
          headers: [
            { name: "Content-Type", value: "application/json" },
            { name: "Authorization", value: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.secretSig99999" },
            { name: "X-API-Key", value: "sk-proj-11223344556677889900aabbcc" }
          ],
          cookies: [{ name: "sid", value: "sid_secret_abc" }],
          queryString: [{ name: "access_token", value: "tok_live_987654321" }],
          postData: {
            mimeType: "application/json",
            text: "{\"email\":\"buyer@example.com\",\"coupon\":\"SAVE20\",\"aws\":\"AKIAIOSFODNN7EXAMPLE\"}"
          }
        },
        response: {
          status: 502,
          statusText: "Bad Gateway",
          headers: [{ name: "Set-Cookie", value: "refresh=super_secret_refresh; HttpOnly" }],
          cookies: [{ name: "refresh", value: "super_secret_refresh" }],
          content: { text: "{\"error\":\"UPSTREAM_TIMEOUT\"}" }
        }
      }
    ]
  }
};

test("sanitizeHarObject scrubs cookies, auth headers, query secrets, API keys, and emails without mutating input", () => {
  const original = JSON.stringify(SAMPLE_HAR);
  const res = sanitizeHarObject(SAMPLE_HAR);
  assert.ok(res);
  assert.equal(JSON.stringify(SAMPLE_HAR), original, "must not mutate original HAR object");
  assert.equal(res.totalEntries, 2);
  assert.equal(res.failedEntries.length, 1);
  assert.ok(res.redactedCount >= 8, `expected >=8 redactions, got ${res.redactedCount}`);

  const serialized = JSON.stringify(res.sanitizedHar);
  assert.ok(!serialized.includes("top_secret_cookie_123"));
  assert.ok(!serialized.includes("secretSig99999"));
  assert.ok(!serialized.includes("sk-proj-11223344556677889900aabbcc"));
  assert.ok(!serialized.includes("tok_live_987654321"));
  assert.ok(!serialized.includes("buyer@example.com"));
  assert.ok(!serialized.includes("super_secret_refresh"));
  assert.ok(!serialized.includes("AKIAIOSFODNN7EXAMPLE"));
  assert.ok(serialized.includes("[REDACTED]"));
});

test("convertRawInput detects HAR JSON and outputs sanitized .har, Playwright .spec.ts with JSON data, and AI Fix Prompt", () => {
  const out = convertRawInput(JSON.stringify(SAMPLE_HAR));
  assert.equal(out.format, "har");
  assert.equal(out.detectedMethod, "POST");
  assert.equal(out.detectedStatus, 502);
  assert.equal(out.failedCount, 1);
  assert.ok(out.sanitizedHarJson && out.sanitizedHarJson.includes("[REDACTED]"));
  assert.ok(!out.sanitizedHarJson.includes("super_secret_refresh"));
  assert.match(out.pw, /request\.fetch\("https:\/\/api\.example\.com\/v2\/checkout\?access_token=\[REDACTED\]"/);
  assert.match(out.pw, /"content-type": "application\/json"/);
  assert.match(out.pw, /"coupon": "SAVE20"/);
  assert.ok(!out.pw.includes("buyer@example.com"));
  assert.match(out.prompt, /npx playwright test reprosnap-repro\.spec\.ts/);
  assert.match(out.prompt, /POST 502/);
});

test("parseCurlCommand & convertRawInput extract safe headers and redacted JSON body from cURL", () => {
  const rawCurl = [
    `curl -X POST 'https://api.acme.dev/v1/pay?token=abc123456' \\`,
    `  -H 'Content-Type: application/json' \\`,
    `  -H 'Authorization: Bearer secret_bearer_token_999' \\`,
    `  -H 'Cookie: session=raw_cookie_val' \\`,
    `  -d '{"email":"ops@acme.dev","plan":"pro"}'`,
    `HTTP/1.1 500 Internal Server Error`
  ].join("\n");

  const parsed = parseCurlCommand(rawCurl);
  assert.equal(parsed.method, "POST");
  assert.equal(parsed.headers["content-type"], "application/json");
  assert.equal(parsed.headers.authorization, undefined);
  assert.equal(parsed.headers.cookie, undefined);
  assert.ok(!parsed.body.includes("ops@acme.dev"));

  const out = convertRawInput(rawCurl);
  assert.equal(out.format, "curl");
  assert.equal(out.sanitizedHarJson, null);
  assert.ok(!out.md.includes("secret_bearer_token_999"));
  assert.ok(!out.md.includes("raw_cookie_val"), "Markdown excerpt must scrub -H Cookie values");
  assert.ok(out.md.includes("https://api.acme.dev/v1/pay?token=[REDACTED]'"), "query secret redaction must preserve closing quote in cURL");
  assert.ok(!out.pw.includes("raw_cookie_val"));
  assert.match(out.pw, /"plan": "pro"/);
  assert.match(out.prompt, /POST 500/);
});

test("parseCurlCommand & convertRawInput scrub Chrome DevTools -b/--cookie, -u/--user, -H x-csrf-token/x-api-key, and Windows cmd ^\" cURL", () => {
  const chromeDevToolsCurl = [
    `curl 'https://staging.acme.internal/api/orders' \\`,
    `  -H 'accept: application/json' \\`,
    `  -H 'content-type: application/json' \\`,
    `  -H 'x-csrf-token: csrf_staging_secret_777' \\`,
    `  -H 'x-api-key: internal_custom_key_abc' \\`,
    `  -b 'session_id=SUPER_SECRET_COOKIE_XYZ; _sid=998877' \\`,
    `  -u 'staging_admin:TopSecretPass!' \\`,
    `  --data-raw '{"sku":"plan-pro","email":"qa@acme.internal"}'`
  ].join("\n");

  const out = convertRawInput(chromeDevToolsCurl);
  assert.equal(out.format, "curl");
  for (const leak of ["SUPER_SECRET_COOKIE_XYZ", "998877", "csrf_staging_secret_777", "internal_custom_key_abc", "TopSecretPass!", "qa@acme.internal"]) {
    assert.ok(!out.md.includes(leak), `out.md leaked ${leak}`);
    assert.ok(!out.pw.includes(leak), `out.pw leaked ${leak}`);
    assert.ok(!out.prompt.includes(leak), `out.prompt leaked ${leak}`);
  }
  assert.ok(out.redactionBreakdown.cookies >= 1, `expected cookies >= 1, got ${out.redactionBreakdown.cookies}`);
  assert.ok(out.redactionBreakdown.authHeaders >= 3, `expected authHeaders >= 3, got ${out.redactionBreakdown.authHeaders}`);
  assert.match(out.pw, /"sku": "plan-pro"/);

  // Windows Chrome DevTools "Copy as cURL (cmd)" format
  const winCmdCurl = [
    `curl ^"https://staging.acme.internal/api/me^" ^`,
    `  -H ^"Cookie: win_sid=WIN_COOKIE_LEAK_42^" ^`,
    `  -b ^"extra_cookie=WIN_B_LEAK_99^"`
  ].join("\n");
  const winOut = convertRawInput(winCmdCurl);
  assert.ok(!winOut.md.includes("WIN_COOKIE_LEAK_42"), "Windows cmd -H Cookie leaked");
  assert.ok(!winOut.md.includes("WIN_B_LEAK_99"), "Windows cmd -b cookie leaked");
  assert.ok(winOut.redactionBreakdown.cookies >= 2);
});

test("landing/index.html wires local HAR dropzone, sample button, AI Fix Prompt tab, and local file downloads", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "landing/index.html"), "utf8");
  assert.match(html, /id="harDropZone"/);
  assert.match(html, /id="harFileInput"[^>]*aria-label=/);
  assert.match(html, /id="pasteHarSampleBtn"/);
  assert.match(html, /id="tabPrompt"/);
  assert.match(html, /id="downloadSampleBtn"/);
  assert.match(html, /id="downloadCleanHarBtn"/);
  assert.match(html, /function sanitizeHarObject\(/);
  assert.match(html, /function parseCurlCommand\(/);
  assert.match(html, /function parseFetchSnippet\(/);
  assert.match(html, /scrubCurlAndHeaderText\s*\(\s*inputStr\s*\)/, "landing parsePastedLog must call scrubCurlAndHeaderText so web demo never leaks cURL -b/--cookie or sensitive -H headers");
  assert.match(html, /id="harEntrySelect"[^>]*aria-label=/);
});

test("sanitizeHarObject & convertRawInput detect HTTP 200 GraphQL errors, select focusIndex, and compute redaction breakdown", () => {
  const gqlHar = {
    log: {
      version: "1.2",
      entries: [
        ...SAMPLE_HAR.log.entries,
        {
          time: 118,
          request: {
            method: "POST",
            url: "https://api.example.com/graphql",
            headers: [
              { name: "Content-Type", value: "application/json" },
              { name: "Authorization", value: "Bearer secret_gql_tok_999" }
            ],
            cookies: [{ name: "gql_sid", value: "secret_gql_cookie" }],
            queryString: [],
            postData: {
              mimeType: "application/json",
              text: JSON.stringify({ operationName: "CheckoutMutation", query: "mutation CheckoutMutation { pay { id } }", variables: { email: "gql@example.com" } })
            }
          },
          response: {
            status: 200,
            statusText: "OK",
            headers: [],
            cookies: [],
            content: { text: JSON.stringify({ data: null, errors: [{ message: "INSUFFICIENT_FUNDS", path: ["pay"] }] }) }
          }
        }
      ]
    }
  };

  const out0 = convertRawInput(JSON.stringify(gqlHar), { focusIndex: 0 });
  assert.equal(out0.failedCount, 2, "must detect both HTTP 502 and HTTP 200 GraphQL error");
  assert.equal(out0.focusEntries.length, 2);
  assert.ok(out0.redactionBreakdown.authHeaders >= 2);
  assert.ok(out0.redactionBreakdown.cookies >= 3);
  assert.ok(out0.redactionBreakdown.emails >= 2);

  const out1 = convertRawInput(JSON.stringify(gqlHar), { focusIndex: 1 });
  assert.equal(out1.focusIndex, 1);
  assert.equal(out1.detectedUrl, "https://api.example.com/graphql");
  assert.match(out1.md, /200 GraphQL Error \(CheckoutMutation\)/);
  assert.match(out1.pw, /payload\.errors \?\? payload\.error/);
  assert.ok(!out1.pw.includes("gql@example.com"));
  assert.ok(!out1.sanitizedHarJson.includes("secret_gql_cookie"));
});

test("parseFetchSnippet & convertRawInput support Chrome DevTools Copy as fetch with header/cookie/body redaction", () => {
  const rawFetch = `fetch("https://api.acme.dev/v1/orders?api_key=sk_live_secret999", {
  "headers": {
    "accept": "application/json",
    "authorization": "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.fetchSig12345",
    "content-type": "application/json",
    "cookie": "sid=fetch_cookie_secret"
  },
  "body": "{\\"email\\":\\"fetchdev@acme.dev\\",\\"item\\":\\"pro_plan\\"}",
  "method": "POST"
});`;

  const parsed = parseFetchSnippet(rawFetch);
  assert.ok(parsed);
  assert.equal(parsed.method, "POST");
  assert.equal(parsed.headers["content-type"], "application/json");
  assert.equal(parsed.headers.authorization, undefined);
  assert.equal(parsed.headers.cookie, undefined);
  assert.ok(!parsed.body.includes("fetchdev@acme.dev"));
  assert.ok(parsed.redactionMeta.authHeaders >= 1);
  assert.ok(parsed.redactionMeta.cookies >= 1);

  const out = convertRawInput(rawFetch);
  assert.equal(out.format, "fetch");
  assert.match(out.md, /Local Copy-as-Fetch Utility/);
  assert.match(out.pw, /"item": "pro_plan"/);
  assert.ok(!out.pw.includes("fetch_cookie_secret"));
  assert.ok(!out.pw.includes("fetchSig12345"));
});

test("buildSafeCurlSnippet preserves method, safe headers, and shell-escaped --data-raw while stripping sensitive headers", () => {
  const curl = buildSafeCurlSnippet({
    url: "https://api.example.com/v2/orders?token=secret_tok_123",
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept": "application/json",
      "authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.rawSig",
      "cookie": "sid=raw_cookie_val",
      "x-api-key": "sk-proj-secret1234567890"
    },
    body: '{"email":"alice@example.com","note":"it\'s broken"}',
    redactedCount: 5
  });
  assert.match(curl, /^# ReproSnap Zero-Leak cURL \(5 secret\(s\) scrubbed locally/);
  assert.match(curl, /curl -i -X POST 'https:\/\/api\.example\.com\/v2\/orders\?token=\[REDACTED\]'/);
  assert.match(curl, /-H 'content-type: application\/json'/);
  assert.match(curl, /-H 'accept: application\/json'/);
  assert.match(curl, /--data-raw '.*"note":"it'\\''s broken".*'/);
  assert.ok(!curl.includes("rawSig"), "must strip Authorization header");
  assert.ok(!curl.includes("raw_cookie_val"), "must strip Cookie header");
  assert.ok(!curl.includes("sk-proj-secret1234567890"), "must strip X-API-Key header");
  assert.ok(!curl.includes("alice@example.com"), "must redact email in body");
});

test("buildHttpClientSnippet generates VS Code / JetBrains .http request with pretty JSON and zero secrets", () => {
  const http = buildHttpClientSnippet({
    url: "https://api.example.com/v2/checkout?api_key=super_secret_key",
    method: "POST",
    headers: {
      "content-type": "application/json",
      "authorization": "Bearer secret_bearer_token",
      "cookie": "session=secret_cookie"
    },
    body: '{"email":"buyer@example.com","coupon":"SAVE20"}',
    expectedStatus: 502,
    redactedCount: 4,
    label: "Checkout 502"
  });
  assert.match(http, /^### Checkout 502 \(observed HTTP 502 · 4 secret\(s\) scrubbed locally\)/);
  assert.match(http, /\nPOST https:\/\/api\.example\.com\/v2\/checkout\?api_key=\[REDACTED\]\n/);
  assert.match(http, /content-type: application\/json/i);
  assert.match(http, /"coupon": "SAVE20"/);
  assert.ok(!http.includes("secret_bearer_token"));
  assert.ok(!http.includes("secret_cookie"));
  assert.ok(!http.includes("buyer@example.com"));
});

test("convertRawInput exposes safeCurl, httpSnippet, detectedHeaders, and detectedBody for cURL and fetch inputs", () => {
  const rawCurl = `curl 'https://api.acme.dev/v1/pay' -H 'content-type: application/json' -H 'authorization: Bearer sk-live-9999999999999999' -b 'sid=secret_sid' --data-raw '{"email":"dev@acme.dev","amount":4900}'`;
  const out = convertRawInput(rawCurl);
  assert.equal(out.format, "curl");
  assert.equal(out.detectedHeaders["content-type"], "application/json");
  assert.match(out.detectedBody, /"amount":4900/);
  assert.ok(!out.detectedBody.includes("dev@acme.dev"));
  assert.match(out.safeCurl, /--data-raw/);
  assert.ok(!out.safeCurl.includes("secret_sid"));
  assert.ok(!out.safeCurl.includes("sk-live-9999999999999999"));
  assert.match(out.httpSnippet, /POST https:\/\/api\.acme\.dev\/v1\/pay/);
  assert.match(out.httpSnippet, /"amount": 4900/);
});

test("sanitizeHarObject & convertRawInput support showAllEntries to inspect 200 OK HAR requests safely", () => {
  const harRes = sanitizeHarObject(SAMPLE_HAR);
  assert.equal(harRes.allEntries.length, 2, "must expose all sanitized HAR entries including 200 OK");
  assert.equal(harRes.failedEntries.length, 1);

  const outAll = convertRawInput(JSON.stringify(SAMPLE_HAR), { showAllEntries: true, focusIndex: 0 });
  assert.equal(outAll.focusEntries.length, 2);
  assert.equal(outAll.detectedMethod, "GET");
  assert.equal(outAll.detectedStatus, 200);
  assert.equal(outAll.detectedUrl, "https://app.example.com/api/me");
  assert.match(outAll.safeCurl, /curl -i -X GET 'https:\/\/app\.example\.com\/api\/me'/);
  assert.ok(!outAll.safeCurl.includes("top_secret_cookie_123"));
  assert.ok(!outAll.httpSnippet.includes("top_secret_cookie_123"));
});

test("buildSafeCurlSnippet applies custom domain/tenant redaction options consistently", () => {
  const curl = buildSafeCurlSnippet({
    url: "https://staging.acme-internal.dev/v1/tenants/tenant_42/run",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"tenant":"tenant_42","host":"staging.acme-internal.dev"}',
    redactedCount: 3,
    options: { customTerms: ["staging.acme-internal.dev", "tenant_42"] }
  });
  assert.ok(!curl.includes("staging.acme-internal.dev"));
  assert.ok(!curl.includes("tenant_42"));
  assert.match(curl, /\[REDACTED_CUSTOM\]/);
});

test("landing and docs index.html ship Safe cURL tab, .http REST Client export, and HAR All-entries toggle in sync", () => {
  const root = process.cwd();
  const landing = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");
  const docs = fs.readFileSync(path.join(root, "docs/index.html"), "utf8");
  assert.equal(docs, landing, "docs/index.html must match landing/index.html");
  assert.match(landing, /id="tabCurl"/);
  assert.match(landing, /id="copyHttpBtn"/);
  assert.match(landing, /id="downloadHttpBtn"/);
  assert.match(landing, /id="harShowAllToggle"/);
  assert.match(landing, /buildSafeCurlSnippet/);
  assert.match(landing, /buildHttpClientSnippet/);
});

test("buildSafeFetchSnippet emits zero-leak fetch() with JSON.stringify body and strips sensitive headers", () => {
  const snippet = buildSafeFetchSnippet({
    url: "https://api.example.com/v2/orders?token=secret_tok_999",
    method: "POST",
    headers: {
      "content-type": "application/json",
      "authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.rawSig",
      "cookie": "sid=raw_cookie_val"
    },
    body: '{"email":"alice@example.com","sku":"pro_plan","db":"postgres://admin:pw123@10.0.1.5:5432/app"}',
    redactedCount: 4,
    options: { presets: ["internal_net"] }
  });
  assert.match(snippet, /const res = await fetch\("https:\/\/api\.example\.com\/v2\/orders\?token=\[REDACTED\]"/);
  assert.match(snippet, /body: JSON\.stringify\(/);
  assert.match(snippet, /"sku": "pro_plan"/);
  assert.match(snippet, /postgres:\/\/\[REDACTED_CREDS\]@\[REDACTED_PRIVATE_IP\]:5432\/app/);
  assert.ok(!snippet.includes("rawSig"));
  assert.ok(!snippet.includes("raw_cookie_val"));
  assert.ok(!snippet.includes("alice@example.com"));
  assert.ok(!snippet.includes("pw123"));
  assert.ok(!snippet.includes("10.0.1.5"));
});

test("convertRawInput exposes safeFetch across HAR, cURL, and fetch inputs with internal_net preset support", () => {
  const rawCurl = `curl 'http://192.168.10.25:8080/v1/jobs' -H 'content-type: application/json' -H 'authorization: Bearer tok_secret_123456' --data-raw '{"redis":"redis://:rpass99@10.2.3.4:6379/0","job":"sync"}'`;
  const out = convertRawInput(rawCurl, { presets: ["internal_net"] });
  assert.equal(out.format, "curl");
  assert.match(out.safeFetch, /await fetch\("http:\/\/\[REDACTED_PRIVATE_IP\]:8080\/v1\/jobs"/);
  assert.match(out.safeFetch, /redis:\/\/\[REDACTED_CREDS\]@\[REDACTED_PRIVATE_IP\]:6379\/0/);
  assert.ok(!out.safeFetch.includes("192.168.10.25"));
  assert.ok(!out.safeFetch.includes("10.2.3.4"));
  assert.ok(!out.safeFetch.includes("rpass99"));
  assert.ok(!out.safeFetch.includes("tok_secret_123456"));

  const harOut = convertRawInput(JSON.stringify(SAMPLE_HAR));
  assert.match(harOut.safeFetch, /await fetch\("https:\/\/api\.example\.com\/v2\/checkout\?access_token=\[REDACTED\]"/);
  assert.ok(!harOut.safeFetch.includes("buyer@example.com"));
});

test("landing and docs index.html ship RFC1918 internal_net preset and Safe fetch() export in sync", () => {
  const root = process.cwd();
  const landing = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");
  const docs = fs.readFileSync(path.join(root, "docs/index.html"), "utf8");
  assert.equal(docs, landing, "docs/index.html must match landing/index.html");
  assert.match(landing, /data-redact-preset="internal_net"/);
  assert.match(landing, /id="copyFetchBtn"/);
  assert.match(landing, /buildSafeFetchSnippet/);
});

test("maskSecretPreview hides secret cores so audit previews are safe in screenshots", () => {
  assert.equal(maskSecretPreview("short"), "•••");
  assert.equal(maskSecretPreview("PassWord99"), "Pa•••99");
  const jwtPreview = maskSecretPreview("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.secretSig99999");
  assert.equal(jwtPreview, "eyJh•••999");
  assert.ok(!jwtPreview.includes("secretSig"));
});

test("extractRedactionAuditRows audits cURL and HAR inputs without echoing raw secret values", () => {
  const dirtyCurl = [
    `curl 'https://api.acme.dev/v1/orders' \\`,
    `  -H 'x-csrf-token: csrf_staging_secret_777' \\`,
    `  -b 'session_id=cookie_secret_xyz' \\`,
    `  --data-raw '{"db":"postgres://admin:PgSecret99!@10.0.4.12:5432/prod","email":"ops@acme.dev"}'`
  ].join("\n");
  const curlAudit = extractRedactionAuditRows(dirtyCurl, { presets: ["internal_net"] });
  assert.ok(curlAudit.totalMatches >= 5, `expected >=5 audit rows, got ${curlAudit.totalMatches}`);
  assert.ok(curlAudit.rows.some((r) => r.location.includes("-H x-csrf-token") && r.afterToken === "[REDACTED]"));
  assert.ok(curlAudit.rows.some((r) => r.location.includes("-b/--cookie")));
  assert.ok(curlAudit.rows.some((r) => r.afterToken.includes("[REDACTED_CREDS]")));
  assert.ok(curlAudit.rows.some((r) => r.afterToken === "[REDACTED_PRIVATE_IP]"));
  for (const row of curlAudit.rows) {
    for (const secret of ["csrf_staging_secret_777", "cookie_secret_xyz", "PgSecret99!", "ops@acme.dev"]) {
      assert.ok(!row.beforePreview.includes(secret), `audit row leaked raw secret ${secret}`);
    }
  }

  const harAudit = extractRedactionAuditRows(JSON.stringify(SAMPLE_HAR));
  assert.ok(harAudit.totalMatches >= 8, `expected >=8 HAR audit rows, got ${harAudit.totalMatches}`);
  assert.ok(harAudit.rows.some((r) => r.location.includes("header Authorization")));
  for (const row of harAudit.rows) {
    assert.ok(!row.beforePreview.includes("top_secret_cookie_123"));
    assert.ok(!row.beforePreview.includes("secretSig99999"));
  }
});

test("filterHarEntries supports multi-token case-insensitive method, status, URL, and GraphQL filtering", () => {
  const entries = [
    { method: "GET", status: 200, url: "https://app.example.com/api/me", graphqlError: null },
    { method: "POST", status: 502, url: "https://api.example.com/v2/checkout", graphqlError: null },
    { method: "POST", status: 200, url: "https://api.example.com/graphql", graphqlError: { kind: "GraphQL", operationName: "PayOrder", message: "INSUFFICIENT_FUNDS" } }
  ];
  assert.equal(filterHarEntries(entries, "").length, 3);
  assert.equal(filterHarEntries(entries, "post 502").length, 1);
  assert.equal(filterHarEntries(entries, "post 502")[0].url, "https://api.example.com/v2/checkout");
  assert.equal(filterHarEntries(entries, "graphql payorder").length, 1);
  assert.equal(filterHarEntries(entries, "nonexistent_endpoint").length, 0);
});

test("landing and docs index.html ship Before->After Audit Diff and HAR filter input in sync", () => {
  const root = process.cwd();
  const landing = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");
  const docs = fs.readFileSync(path.join(root, "docs/index.html"), "utf8");
  assert.equal(docs, landing, "docs/index.html must match landing/index.html");
  assert.match(landing, /id="simAuditDiffWrap"/);
  assert.match(landing, /id="simAuditDiffList"/);
  assert.match(landing, /id="harFilterInput"[^>]*aria-label=/);
  assert.match(landing, /extractRedactionAuditRows/);
  assert.match(landing, /filterHarEntries/);
});
