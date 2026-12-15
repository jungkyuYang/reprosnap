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
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { sanitizeSnapshot } from "../src/core/sanitizer.js";
import { generateAgentMarkdown, generatePlaywrightSpec } from "../src/core/bundle-generator.js";

function writeFileAtomic(filePath, content) {
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB

export function isAllowedOrigin(origin) {
  if (!origin) return true; // Local CLI / non-browser requests
  return (
    /^chrome-extension:\/\/[a-z]{32}$/i.test(origin) ||
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)
  );
}

export function createBridgeServer({
  outDir = path.resolve(process.cwd(), ".reprosnap", "latest"),
  maxBodyBytes = DEFAULT_MAX_BODY_BYTES,
} = {}) {
  return http.createServer((req, res) => {
    const origin = req.headers?.origin ? String(req.headers.origin) : "";
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");

    if (!isAllowedOrigin(origin)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Forbidden origin" }));
      return;
    }

    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
    }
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
      const chunks = [];
      let totalBytes = 0;
      let tooLarge = false;

      req.on("data", (chunk) => {
        if (tooLarge) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBodyBytes) {
          tooLarge = true;
          res.writeHead(413, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Payload too large" }));
          req.resume();
          return;
        }
        chunks.push(chunk);
      });

      req.on("error", () => {
        if (!res.writableEnded) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Request stream error" }));
        }
      });

      req.on("end", () => {
        if (tooLarge || res.writableEnded) return;
        try {
          const body = Buffer.concat(chunks).toString("utf8");
          const parsed = JSON.parse(body || "{}");
          const snapshot = sanitizeSnapshot(parsed.snapshot || parsed, { includeScreenshot: false });
          const note = String(parsed.note || "");
          fs.mkdirSync(outDir, { recursive: true });
          const mdPath = path.join(outDir, "bug-context.md");
          const specPath = path.join(outDir, "repro.spec.ts");
          const jsonPath = path.join(outDir, "snapshot.json");
          writeFileAtomic(mdPath, generateAgentMarkdown(snapshot, note));
          writeFileAtomic(specPath, generatePlaywrightSpec(snapshot));
          writeFileAtomic(jsonPath, JSON.stringify(snapshot, null, 2));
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

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.REPROSNAP_PORT || 49210);
  const server = createBridgeServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`ReproSnap Local Agent Bridge listening on http://127.0.0.1:${port}`);
  });
}
