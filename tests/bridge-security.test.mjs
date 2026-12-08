import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createBridgeServer, isAllowedOrigin } from "../bin/reprosnap-bridge.mjs";

function startServer(options) {
  return new Promise((resolve) => {
    const server = createBridgeServer(options);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test("isAllowedOrigin permits only chrome-extension, loopback, or empty origin", () => {
  assert.equal(isAllowedOrigin(""), true);
  assert.equal(isAllowedOrigin("chrome-extension://elponamamiancmkbkmbaobllfbhmjccp"), true);
  assert.equal(isAllowedOrigin("http://127.0.0.1:49210"), true);
  assert.equal(isAllowedOrigin("http://localhost:3000"), true);
  assert.equal(isAllowedOrigin("https://evil.example.com"), false);
  assert.equal(isAllowedOrigin("chrome-extension://invalid"), false);
});

test("bridge rejects untrusted web origins with 403 and sets security headers", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "reprosnap-sec-"));
  const { server, baseUrl } = await startServer({ outDir });
  try {
    const res = await fetch(`${baseUrl}/ingest`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ snapshot: { url: "https://example.com" } }),
    });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  } finally {
    server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("bridge echoes allowed chrome-extension origin and enforces payload cap with 413", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "reprosnap-cap-"));
  const { server, baseUrl } = await startServer({ outDir, maxBodyBytes: 512 });
  const extOrigin = "chrome-extension://elponamamiancmkbkmbaobllfbhmjccp";
  try {
    const health = await fetch(`${baseUrl}/health`, {
      headers: { Origin: extOrigin },
    });
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("access-control-allow-origin"), extOrigin);

    const oversized = await fetch(`${baseUrl}/ingest`, {
      method: "POST",
      headers: { Origin: extOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "x".repeat(1024) }),
    });
    assert.equal(oversized.status, 413);
    const json = await oversized.json();
    assert.equal(json.ok, false);
  } finally {
    server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("bridge returns 400 on malformed JSON and 404 on unknown paths", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "reprosnap-err-"));
  const { server, baseUrl } = await startServer({ outDir });
  try {
    const badJson = await fetch(`${baseUrl}/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{broken-json",
    });
    assert.equal(badJson.status, 400);

    const notFound = await fetch(`${baseUrl}/unknown`);
    assert.equal(notFound.status, 404);
  } finally {
    server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
