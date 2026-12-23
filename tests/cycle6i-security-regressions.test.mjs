import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { generateHtmlReport } from "../src/core/bundle-generator.js";
import { sanitizeHarObject } from "../src/core/log-converter.js";
import { createBridgeServer } from "../bin/reprosnap-bridge.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

test("generateHtmlReport blocks XSS attribute breakout in annotatedScreenshotDataUrl and allows valid base64 PNG", () => {
  const snapshot = {
    url: "https://app.example.com/checkout",
    title: "Checkout",
    viewport: { width: 1280, height: 720 },
    consoleErrors: [],
    failedRequests: [],
    clickTrail: [],
  };

  const malicious = 'data:image/png;base64," onerror="alert(1)';
  const blockedHtml = generateHtmlReport(snapshot, { annotatedScreenshotDataUrl: malicious });
  assert.doesNotMatch(blockedHtml, /onerror=/i);
  assert.doesNotMatch(blockedHtml, /<img\s/i);

  const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const okHtml = generateHtmlReport(snapshot, { annotatedScreenshotDataUrl: validPng });
  assert.match(okHtml, /<img src="data:image\/png;base64,iVBORw0KGgo/);
});

test("sanitizeHarObject redacts sensitive form-urlencoded postData.params by parameter name", () => {
  const har = {
    log: {
      entries: [
        {
          time: 42,
          request: {
            method: "POST",
            url: "https://api.example.com/login",
            headers: [],
            cookies: [],
            queryString: [],
            postData: {
              mimeType: "application/x-www-form-urlencoded",
              params: [
                { name: "username", value: "demo" },
                { name: "password", value: "hunter2-plain" },
                { name: "client_secret", value: "top-secret-val" },
              ],
            },
          },
          response: { status: 401, statusText: "Unauthorized", headers: [], cookies: [] },
        },
      ],
    },
  };

  const res = sanitizeHarObject(har);
  assert.ok(res);
  const params = res.sanitizedHar.log.entries[0].request.postData.params;
  assert.equal(params[0].value, "demo");
  assert.equal(params[1].value, "[REDACTED]");
  assert.equal(params[2].value, "[REDACTED]");
  assert.ok(res.redactedCount >= 2);
});

test("reprosnap-bridge rejects non-object JSON, normalizes URL query strings, and sets strict security headers", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "reprosnap-bridge-6i-"));
  const server = createBridgeServer({ outDir: tmpDir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/health?ping=1`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
    assert.equal(healthRes.headers.get("referrer-policy"), "no-referrer");

    for (const badBody of ["null", "[]", '"hello"', '{"snapshot":null}']) {
      const badRes = await fetch(`http://127.0.0.1:${port}/ingest?v=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: badBody,
      });
      assert.equal(badRes.status, 400, `expected 400 for body ${badBody}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("reprosnap-mcp parses multi-header LSP/MCP stdio frames (Content-Type + Content-Length in any order)", async () => {
  const child = spawn(process.execPath, [path.join(ROOT, "bin/reprosnap-mcp.mjs")], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  try {
    const req1 = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const req2 = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const frame1 =
      `Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n` +
      `Content-Length: ${Buffer.byteLength(req1, "utf8")}\r\n\r\n` +
      req1;
    const frame2 =
      `Content-Length: ${Buffer.byteLength(req2, "utf8")}\r\n` +
      `Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n\r\n` +
      req2;

    let stdout = "";
    const responses = [];
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("MCP stdio timeout")), 5000);
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
        while (true) {
          const idx = stdout.indexOf("\r\n\r\n");
          if (idx === -1) break;
          const m = stdout.slice(0, idx).match(/Content-Length:\s*(\d+)/i);
          if (!m) break;
          const len = Number(m[1]);
          const bodyStart = idx + 4;
          if (Buffer.byteLength(stdout.slice(bodyStart), "utf8") < len) break;
          const bodyBuf = Buffer.from(stdout.slice(bodyStart), "utf8");
          responses.push(JSON.parse(bodyBuf.subarray(0, len).toString("utf8")));
          stdout = bodyBuf.subarray(len).toString("utf8");
          if (responses.length >= 2) {
            clearTimeout(timer);
            resolve();
            break;
          }
        }
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    child.stdin.write(frame1 + frame2);
    await done;

    assert.equal(responses[0].id, 1);
    assert.ok(responses[0].result?.serverInfo?.name);
    assert.equal(responses[1].id, 2);
    assert.ok(Array.isArray(responses[1].result?.tools));
  } finally {
    child.kill();
  }
});

test("main-world-hook checks placeholder attribute for sensitive field redaction and widget escapes HTML", () => {
  const hookSrc = fs.readFileSync(path.join(ROOT, "src/injected/main-world-hook.js"), "utf8");
  assert.match(hookSrc, /getAttribute\?\.\("placeholder"\)/);

  const widgetSrc = fs.readFileSync(path.join(ROOT, "landing/widget.js"), "utf8");
  assert.match(widgetSrc, /escapeHtml\(T\.trigger\)/);
  assert.match(widgetSrc, /escapeHtml\(state\.pickedElement\.selector\)/);
});
