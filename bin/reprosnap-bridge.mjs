#!/usr/bin/env node
/**
 * ReproSnap Zero-Copy Local Agent Bridge (127.0.0.1:49210)
 * Receives sanitized snapshots from the Chrome extension and writes:
 *   .reprosnap/latest/bug-context.md
 *   .reprosnap/latest/repro.spec.ts
 *   .reprosnap/latest/snapshot.json
 * so Claude Code / Cursor / Codex can immediately reproduce, fix, and verify.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { sanitizeSnapshot } from "../src/core/sanitizer.js";
import { generateAgentMarkdown, generatePlaywrightSpec } from "../src/core/bundle-generator.js";

export function createBridgeServer({ outDir = path.resolve(process.cwd(), ".reprosnap", "latest") } = {}) {
  return http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "reprosnap-bridge", outDir }));
      return;
    }

    if (req.method === "POST" && req.url === "/ingest") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > 5 * 1024 * 1024) req.destroy();
      });
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body || "{}");
          const snapshot = sanitizeSnapshot(parsed.snapshot || parsed, { includeScreenshot: false });
          const note = String(parsed.note || "");
          fs.mkdirSync(outDir, { recursive: true });
          const mdPath = path.join(outDir, "bug-context.md");
          const specPath = path.join(outDir, "repro.spec.ts");
          const jsonPath = path.join(outDir, "snapshot.json");
          fs.writeFileSync(mdPath, generateAgentMarkdown(snapshot, note), "utf8");
          fs.writeFileSync(specPath, generatePlaywrightSpec(snapshot), "utf8");
          fs.writeFileSync(jsonPath, JSON.stringify(snapshot, null, 2), "utf8");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, files: { mdPath, specPath, jsonPath } }));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: err?.message || "Invalid payload" }));
        }
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "Not found" }));
  });
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, "/")}`) {
  const port = Number(process.env.REPROSNAP_PORT || 49210);
  const server = createBridgeServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`ReproSnap Local Agent Bridge listening on http://127.0.0.1:${port}`);
  });
}
