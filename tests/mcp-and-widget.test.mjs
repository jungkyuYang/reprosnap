import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawn } from "node:child_process";
import { handleMcpMessage, MCP_PROTOCOL_VERSION } from "../bin/reprosnap-mcp.mjs";

const root = process.cwd();

test("MCP server handles initialize, ping, tools/list (4 tools), resources/list (2 resources), and unknown methods", () => {
  const init = handleMcpMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26" },
  });
  assert.equal(init.result.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.equal(init.result.serverInfo.name, "reprosnap-mcp");

  assert.equal(
    handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }),
    null
  );

  const ping = handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "ping" });
  assert.deepEqual(ping.result, {});

  const tools = handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" });
  const names = tools.result.tools.map((t) => t.name);
  assert.deepEqual(names, [
    "get_latest_bug_report",
    "get_playwright_repro",
    "get_bug_snapshot",
    "sanitize_raw_log",
  ]);

  const resources = handleMcpMessage({ jsonrpc: "2.0", id: 4, method: "resources/list" });
  assert.equal(resources.result.resources.length, 2);

  const unknown = handleMcpMessage({ jsonrpc: "2.0", id: 5, method: "nonexistent/method" });
  assert.equal(unknown.error.code, -32601);
});

test("MCP sanitize_raw_log tool redacts all 8 secret patterns locally at $0 tokens", () => {
  const dirty = [
    "Authorization: Bearer tok_super_secret_123456",
    "Authorization: Basic dXNlcjpwYXNzMTIzNDU=",
    "https://admin:hunter2@staging.acme.dev/api?access_token=abc987",
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigValue123456",
    "sk-proj-1234567890abcdefghijklmnop AKIAIOSFODNN7EXAMPLE ghp_1234567890abcdefghij123456",
    '{"apiKey":"secretValue999","email":"dev.lead@acme.dev"}',
  ].join("\n");

  const res = handleMcpMessage({
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: { name: "sanitize_raw_log", arguments: { text: dirty } },
  });
  assert.equal(res.result.isError, false);
  const payload = JSON.parse(res.result.content[0].text);
  assert.ok(payload.redactedCount >= 7, `expected >= 7 redactions, got ${payload.redactedCount}`);
  assert.equal(payload.sanitized.includes("tok_super_secret"), false);
  assert.equal(payload.sanitized.includes("hunter2"), false);
  assert.equal(payload.sanitized.includes("sk-proj-"), false);
  assert.equal(payload.sanitized.includes("AKIAIOSFODNN7EXAMPLE"), false);
  assert.equal(payload.sanitized.includes("ghp_123456"), false);
  assert.equal(payload.sanitized.includes("dev.lead@acme.dev"), false);
  assert.match(payload.sanitized, /\[REDACTED_API_KEY\]/);
  assert.match(payload.sanitized, /\[REDACTED_EMAIL\]/);
});

test("MCP sanitize_raw_log scrubs cURL -b/-u/-H auth headers, DB/Redis creds, and applies optional presets and customTerms", () => {
  const dirtyCurl = [
    `curl 'https://staging.acme.internal/api/orders' \\`,
    `  -H 'x-csrf-token: csrf_secret_777' \\`,
    `  -b 'session_id=cookie_leak_abc' \\`,
    `  -u 'ops:BasicPass99!' \\`,
    `  --data-raw '{"db":"postgres://root:PgPass42@10.0.4.12:5432/prod","redis":"redis://:RedPass9@192.168.1.50:6379/0","tenant":"tenant_99"}'`
  ].join("\n");

  const res = handleMcpMessage({
    jsonrpc: "2.0",
    id: 11,
    method: "tools/call",
    params: {
      name: "sanitize_raw_log",
      arguments: {
        text: dirtyCurl,
        presets: ["internal_net"],
        customTerms: ["staging.acme.internal", "tenant_99"],
      },
    },
  });
  assert.equal(res.result.isError, false);
  const payload = JSON.parse(res.result.content[0].text);
  assert.ok(payload.redactedCount >= 9, `expected >= 9 redactions, got ${payload.redactedCount}`);
  for (const leak of ["csrf_secret_777", "cookie_leak_abc", "BasicPass99!", "PgPass42", "RedPass9", "10.0.4.12", "192.168.1.50", "staging.acme.internal", "tenant_99"]) {
    assert.ok(!payload.sanitized.includes(leak), `MCP sanitize_raw_log leaked ${leak}`);
  }
  assert.match(payload.sanitized, /\[REDACTED_CREDS\]/);
  assert.match(payload.sanitized, /\[REDACTED_PRIVATE_IP\]/);
  assert.match(payload.sanitized, /\[REDACTED_CUSTOM\]/);
});

test("MCP server reads .reprosnap/latest/ files and returns actionable notice when empty", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "reprosnap-mcp-"));
  try {
    const emptyRes = handleMcpMessage(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_latest_bug_report" } },
      { outDir: tmpDir }
    );
    assert.equal(emptyRes.result.isError, true);
    assert.match(emptyRes.result.content[0].text, /No ReproSnap capture found/);

    fs.writeFileSync(path.join(tmpDir, "bug-context.md"), "# Bug Bundle\n- URL: https://app.example.com", "utf8");
    fs.writeFileSync(path.join(tmpDir, "repro.spec.ts"), "import { test } from '@playwright/test';", "utf8");
    fs.writeFileSync(path.join(tmpDir, "snapshot.json"), JSON.stringify({ url: "https://app.example.com" }), "utf8");

    const mdRes = handleMcpMessage(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_latest_bug_report" } },
      { outDir: tmpDir }
    );
    assert.equal(mdRes.result.isError, false);
    assert.match(mdRes.result.content[0].text, /# Bug Bundle/);

    const pwRes = handleMcpMessage(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_playwright_repro" } },
      { outDir: tmpDir }
    );
    assert.equal(pwRes.result.isError, false);
    assert.match(pwRes.result.content[0].text, /@playwright\/test/);

    const snapRes = handleMcpMessage(
      { jsonrpc: "2.0", id: 4, method: "resources/read", params: { uri: "reprosnap://latest/report" } },
      { outDir: tmpDir }
    );
    assert.match(snapRes.result.contents[0].text, /# Bug Bundle/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("MCP server CLI responds to real stdio JSON-RPC over spawned child process", async () => {
  const child = spawn(process.execPath, [path.join(root, "bin/reprosnap-mcp.mjs")], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  const lines = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("MCP child process timed out"));
    }, 5000);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      while (stdout.includes("\n")) {
        const idx = stdout.indexOf("\n");
        const line = stdout.slice(0, idx).trim();
        stdout = stdout.slice(idx + 1);
        if (line) lines.push(JSON.parse(line));
        if (lines.length >= 2) {
          clearTimeout(timer);
          child.kill();
          resolve();
        }
      }
    });
    child.on("error", reject);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }) + "\n");
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
  });

  assert.equal(lines[0].id, 1);
  assert.equal(lines[0].result.serverInfo.name, "reprosnap-mcp");
  assert.equal(lines[1].id, 2);
  assert.equal(lines[1].result.tools.length, 4);
});

test("widget.js stays byte-for-byte synced in docs/, validates repo/webhook safely, and redacts secrets", () => {
  const landingWidget = fs.readFileSync(path.join(root, "landing/widget.js"), "utf8");
  const docsWidget = fs.readFileSync(path.join(root, "docs/widget.js"), "utf8");
  assert.equal(docsWidget, landingWidget, "docs/widget.js must match landing/widget.js");

  // Syntax & isolated VM verification of helper API
  new vm.Script(landingWidget, { filename: "widget.js" });
  assert.match(landingWidget, /attachShadow\(\{\s*mode:\s*"open"\s*\}\)/);
  assert.match(landingWidget, /\[REDACTED_API_KEY\]/);
  assert.match(landingWidget, /\[REDACTED_JWT\]/);
  assert.match(landingWidget, /\[REDACTED_EMAIL\]/);
  assert.match(landingWidget, /\[REDACTED_CREDS\]/);
  assert.match(landingWidget, /PerformanceResourceTiming|getEntriesByType\("resource"\)/);

  // Extract validateRepo & validateWebhook logic check via minimal DOM stub
  const stubEl = () => ({
    id: "",
    style: {},
    dataset: {},
    innerHTML: "",
    value: "",
    textContent: "",
    classList: { add() {}, remove() {} },
    setAttribute() {},
    getAttribute() { return ""; },
    addEventListener() {},
    appendChild() {},
    contains() { return false; },
    attachShadow() {
      return {
        innerHTML: "",
        getElementById: () => stubEl(),
      };
    },
  });
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
  };
  const ctx = vm.createContext({
    window: win,
    globalThis: win,
    console: { error() {} },
    location: { href: "https://app.example.com/checkout", pathname: "/checkout" },
    URL,
    document: {
      title: "Checkout",
      currentScript: null,
      documentElement: { lang: "en" },
      body: stubEl(),
      querySelector: () => null,
      createElement: () => stubEl(),
      addEventListener() {},
      removeEventListener() {},
    },
  });
  vm.runInContext(landingWidget, ctx);
  const api = win.ReproSnapWidget;
  assert.ok(api, "window.ReproSnapWidget must mount");
  assert.equal(api.validateRepo("jungkyuYang/reprosnap"), "jungkyuYang/reprosnap");
  assert.equal(api.validateRepo("../evil/repo"), "");
  assert.equal(api.validateRepo("owner/repo?x=1"), "");
  assert.equal(api.validateWebhook("https://hooks.acme.dev/repro"), "https://hooks.acme.dev/repro");
  assert.equal(api.validateWebhook("http://127.0.0.1:49210/ingest"), "http://127.0.0.1:49210/ingest");
  assert.equal(api.validateWebhook("http://evil.example.com/steal"), "");
  assert.equal(api.validateWebhook("javascript:alert(1)"), "");

  const cleaned = api.sanitize("Bearer abcdef1234567890 sk-proj-1234567890abcdefghij alice@acme.dev");
  assert.equal(cleaned.includes("abcdef1234567890"), false);
  assert.equal(cleaned.includes("sk-proj-"), false);
  assert.equal(cleaned.includes("alice@acme.dev"), false);
});

test("landing page exposes B2B Deployment Kit with live widget.js preview and .mcp.json config", () => {
  const landingHtml = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");
  assert.match(landingHtml, /id="b2b-kit"/);
  assert.match(landingHtml, /id="jumpNav"/);
  assert.match(landingHtml, /screenshots\/architecture-diagram\.png/);
  assert.match(landingHtml, /id="widgetEmbedCode"/);
  assert.match(landingHtml, /id="previewWidgetBtn"/);
  assert.match(landingHtml, /id="mcpConfigCode"/);
  assert.match(landingHtml, /id="copyMcpBtn"/);
  assert.match(landingHtml, /jungkyuyang\.github\.io\/reprosnap\/widget\.js/);
  assert.match(landingHtml, /bin\/reprosnap-mcp\.mjs/);
  const widgetJs = fs.readFileSync(path.join(root, "landing/widget.js"), "utf8");
  assert.match(widgetJs, /id="rsDrawBtn"/);
  assert.match(widgetJs, /id="rsCategory"/);
  assert.match(widgetJs, /id="rsSeverity"/);
  assert.match(widgetJs, /onGlobalShortcut/);
});

test("SEO/AEO JSON-LD stays synced with visible FAQ (7 Q&As), featureList, and sitemap lastmod", () => {
  const landingHtml = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");
  const ldMatch = landingHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, "JSON-LD script must exist");
  const ld = JSON.parse(ldMatch[1]);
  const appNode = ld["@graph"].find((n) => n["@type"] === "SoftwareApplication");
  const faqNode = ld["@graph"].find((n) => n["@type"] === "FAQPage");
  assert.ok(appNode && Array.isArray(appNode.featureList) && appNode.featureList.length >= 5);
  assert.ok(appNode.dateModified >= "2026-12-17");
  assert.equal(faqNode.mainEntity.length, 7, "FAQPage JSON-LD must match all 7 visible FAQ entries");
  assert.match(landingHtml, /data-i18n="q6"/);
  assert.match(landingHtml, /data-i18n="q7"/);
  const sitemap = fs.readFileSync(path.join(root, "docs/sitemap.xml"), "utf8");
  assert.match(sitemap, new RegExp(`<lastmod>${appNode.dateModified}<\\/lastmod>`));
  const privacyHtml = fs.readFileSync(path.join(root, "docs/privacy.html"), "utf8");
  assert.match(privacyHtml, /<meta name="description"/);
  assert.match(privacyHtml, /<link rel="canonical" href="https:\/\/jungkyuyang\.github\.io\/reprosnap\/privacy\.html"/);
});

test("package.json is npm/npx publish-ready with zero-clone bin entries and MIT LICENSE", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.notEqual(pkg.private, true, "package.json must not be private for npx/npm distribution");
  assert.equal(pkg.license, "MIT");
  assert.ok(fs.existsSync(path.join(root, "LICENSE")), "LICENSE file must exist");
  assert.ok(pkg.bin?.["reprosnap-mcp"], "bin.reprosnap-mcp must be declared");
  assert.ok(pkg.bin?.["reprosnap-bridge"], "bin.reprosnap-bridge must be declared");
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes("bin/") && pkg.files.includes("src/core/"));
  for (const binRel of Object.values(pkg.bin)) {
    const abs = path.join(root, binRel);
    assert.ok(fs.existsSync(abs), `bin file missing: ${binRel}`);
    assert.ok(fs.readFileSync(abs, "utf8").startsWith("#!/usr/bin/env node"), `${binRel} must start with node shebang`);
  }
  const landingHtml = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");
  assert.match(landingHtml, /--package=github:jungkyuYang\/reprosnap/);
});
