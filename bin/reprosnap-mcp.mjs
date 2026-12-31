#!/usr/bin/env node
/**
 * ReproSnap Standard MCP Server (stdio JSON-RPC 2.0 · Zero Runtime Dependencies)
 * Exposes locally captured bug reports, Playwright .spec.ts repros, structured snapshots,
 * and ReproSnap's 8-pattern zero-leak log redactor directly to Claude Code, Cursor,
 * Windsurf, Cline, and Codex — 100% local, $0 cloud/token overhead.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DOMAIN_REDACTION_PRESETS } from "../src/core/sanitizer.js";
import { redactWithCount, scrubCurlAndHeaderText } from "../src/core/log-converter.js";

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const SERVER_INFO = Object.freeze({
  name: "reprosnap-mcp",
  version: "0.3.7",
});

export const MCP_TOOLS = Object.freeze([
  {
    name: "get_latest_bug_report",
    description:
      "Read the latest locally captured, secret-redacted AI bug reproduction Markdown bundle (.reprosnap/latest/bug-context.md) with causal click -> API -> console chain.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_playwright_repro",
    description:
      "Read the latest deterministic semantic Playwright reproduction spec (.reprosnap/latest/repro.spec.ts) generated locally at $0 AI token cost.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_bug_snapshot",
    description:
      "Read the structured sanitized snapshot JSON (.reprosnap/latest/snapshot.json) including consoleErrors, failedRequests, clickTrail, url, and viewport.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "sanitize_raw_log",
    description:
      "Deterministically redact Bearer/Basic auth, Cookies, cURL -b/-u/-H auth headers, JWTs, HTTP/DB/Redis/Mongo/AMQP credentials, cloud/VCS API keys, query/JSON secrets, emails, plus optional domain presets and custom terms locally ($0 tokens).",
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "Raw console log, cURL command, HAR excerpt, or error payload to sanitize.",
        },
        presets: {
          type: "array",
          description: "Optional domain redaction presets to apply locally.",
          items: {
            type: "string",
            enum: Object.keys(DOMAIN_REDACTION_PRESETS),
          },
        },
        customTerms: {
          type: "array",
          description: "Optional custom internal domains, tenant IDs, or project secrets to mask (min 2 chars each).",
          items: {
            type: "string",
          },
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
]);

export const MCP_RESOURCES = Object.freeze([
  {
    uri: "reprosnap://latest/report",
    name: "Latest ReproSnap Bug Report",
    description: "Sanitized Markdown bug bundle from .reprosnap/latest/bug-context.md",
    mimeType: "text/markdown",
  },
  {
    uri: "reprosnap://latest/playwright",
    name: "Latest ReproSnap Playwright Spec",
    description: "Executable Playwright .spec.ts from .reprosnap/latest/repro.spec.ts",
    mimeType: "text/plain",
  },
]);

function readCaptureFile(outDir, filename) {
  const fullPath = path.join(outDir, filename);
  if (!fs.existsSync(fullPath)) {
    return {
      exists: false,
      fullPath,
      content: null,
    };
  }
  return {
    exists: true,
    fullPath,
    content: fs.readFileSync(fullPath, "utf8"),
  };
}

function missingCaptureNotice(outDir, filename) {
  return [
    `No ReproSnap capture found at ${path.join(outDir, filename)}.`,
    `To capture a browser bug locally:`,
    `1. Start the loopback bridge: node bin/reprosnap-bridge.mjs`,
    `2. Click "Send to Local Agent" in the ReproSnap Chrome extension (or POST sanitized JSON to http://127.0.0.1:49210/ingest).`,
  ].join("\n");
}

function sanitizeRawLogPayload(raw, options = {}) {
  const presets = Array.isArray(options?.presets)
    ? options.presets.filter((key) => typeof key === "string" && Object.prototype.hasOwnProperty.call(DOMAIN_REDACTION_PRESETS, key))
    : [];
  const customTerms = Array.isArray(options?.customTerms)
    ? options.customTerms.filter((t) => typeof t === "string").map((t) => t.trim()).filter((t) => t.length >= 2).slice(0, 20)
    : [];
  const headerScrubbed = scrubCurlAndHeaderText(raw);
  const cleaned = redactWithCount(headerScrubbed.text, { presets, customTerms });
  return {
    sanitized: cleaned.text,
    redactedCount: headerScrubbed.count + cleaned.count,
  };
}

export function handleMcpMessage(msg, { outDir = resolveOutDir() } = {}) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid Request" },
    };
  }

  // Notifications have no id and must not receive a response.
  const isNotification = !Object.prototype.hasOwnProperty.call(msg, "id") || msg.id === undefined;
  const { id, method, params = {} } = msg;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }

  if (method === "initialize") {
    const clientVersion = typeof params?.protocolVersion === "string" ? params.protocolVersion : MCP_PROTOCOL_VERSION;
    const negotiated = ["2025-03-26", "2024-11-05"].includes(clientVersion) ? clientVersion : MCP_PROTOCOL_VERSION;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: negotiated,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }

  if (method === "resources/list") {
    return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };
  }

  if (method === "resources/read") {
    const uri = String(params?.uri || "");
    if (uri === "reprosnap://latest/report") {
      const f = readCaptureFile(outDir, "bug-context.md");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: "text/markdown",
              text: f.exists ? f.content : missingCaptureNotice(outDir, "bug-context.md"),
            },
          ],
        },
      };
    }
    if (uri === "reprosnap://latest/playwright") {
      const f = readCaptureFile(outDir, "repro.spec.ts");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: "text/plain",
              text: f.exists ? f.content : missingCaptureNotice(outDir, "repro.spec.ts"),
            },
          ],
        },
      };
    }
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32602, message: `Unknown resource URI: ${uri}` },
    };
  }

  if (method === "tools/call") {
    const name = String(params?.name || "");
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};

    if (name === "get_latest_bug_report") {
      const f = readCaptureFile(outDir, "bug-context.md");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: f.exists ? f.content : missingCaptureNotice(outDir, "bug-context.md") }],
          isError: !f.exists,
        },
      };
    }

    if (name === "get_playwright_repro") {
      const f = readCaptureFile(outDir, "repro.spec.ts");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: f.exists ? f.content : missingCaptureNotice(outDir, "repro.spec.ts") }],
          isError: !f.exists,
        },
      };
    }

    if (name === "get_bug_snapshot") {
      const f = readCaptureFile(outDir, "snapshot.json");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: f.exists ? f.content : missingCaptureNotice(outDir, "snapshot.json") }],
          isError: !f.exists,
        },
      };
    }

    if (name === "sanitize_raw_log") {
      if (typeof args.text !== "string") {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "sanitize_raw_log requires a string 'text' argument" },
        };
      }
      const { sanitized, redactedCount } = sanitizeRawLogPayload(args.text, {
        presets: args.presets,
        customTerms: args.customTerms,
      });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  redactedCount,
                  tokensEstimate: Math.max(1, Math.ceil(sanitized.length / 4)),
                  sanitized,
                },
                null,
                2
              ),
            },
          ],
          isError: false,
        },
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32602, message: `Unknown tool: ${name}` },
    };
  }

  if (isNotification) return null;
  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export function resolveOutDir(argv = process.argv.slice(2), env = process.env) {
  const dirIdx = argv.indexOf("--dir");
  if (dirIdx >= 0 && argv[dirIdx + 1]) {
    return path.resolve(argv[dirIdx + 1]);
  }
  if (env.REPROSNAP_DIR) {
    return path.resolve(env.REPROSNAP_DIR);
  }
  return path.resolve(process.cwd(), ".reprosnap", "latest");
}

function runStdioServer() {
  const outDir = resolveOutDir();
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  const send = (payload) => {
    const json = JSON.stringify(payload);
    if (useContentLength) {
      const len = Buffer.byteLength(json, "utf8");
      process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  const dispatchRaw = (rawJson) => {
    const trimmed = rawJson.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const reply = handleMcpMessage(msg, { outDir });
      if (reply) send(reply);
    } catch {
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
    }
  };

  const MAX_STDIO_BYTES = 10 * 1024 * 1024;
  const MAX_HEADER_BYTES = 16 * 1024;

  const findHeaderSeparator = (buf) => {
    const crlfIdx = buf.indexOf("\r\n\r\n");
    const lfIdx = buf.indexOf("\n\n");
    if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
      return { index: crlfIdx, sepLen: 4 };
    }
    if (lfIdx !== -1) {
      return { index: lfIdx, sepLen: 2 };
    }
    return null;
  };

  const drainBuffer = () => {
    while (buffer.length > 0) {
      const headPreview = buffer.subarray(0, Math.min(buffer.length, 64)).toString("utf8");
      const looksLikeHeaders = /^(?:Content-Length|Content-Type)\s*:/i.test(headPreview);

      if (looksLikeHeaders) {
        useContentLength = true;
        const sep = findHeaderSeparator(buffer);
        if (!sep) {
          if (buffer.length > MAX_HEADER_BYTES) {
            buffer = Buffer.alloc(0);
            send({
              jsonrpc: "2.0",
              id: null,
              error: { code: -32600, message: "MCP header block exceeds maximum size" },
            });
          }
          return;
        }
        const headerBlock = buffer.subarray(0, sep.index).toString("utf8");
        const lengthMatch = headerBlock.match(/(?:^|\r?\n)Content-Length:\s*(\d+)\s*(?:\r?\n|$)/i);
        const headerBytes = sep.index + sep.sepLen;
        if (!lengthMatch) {
          buffer = buffer.subarray(headerBytes);
          send({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32600, message: "Missing or invalid Content-Length header" },
          });
          continue;
        }
        const bodyLen = Number(lengthMatch[1]);
        if (!Number.isSafeInteger(bodyLen) || bodyLen < 0 || bodyLen > MAX_STDIO_BYTES) {
          buffer = Buffer.alloc(0);
          send({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32600, message: "Content-Length exceeds allowed limit" },
          });
          return;
        }
        if (buffer.length < headerBytes + bodyLen) return;
        const bodyStr = buffer.subarray(headerBytes, headerBytes + bodyLen).toString("utf8");
        buffer = buffer.subarray(headerBytes + bodyLen);
        dispatchRaw(bodyStr);
        continue;
      }

      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) {
        if (buffer.length > MAX_STDIO_BYTES) {
          buffer = Buffer.alloc(0);
          send({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32600, message: "Message exceeds maximum buffer size" },
          });
        }
        return;
      }
      const line = buffer.subarray(0, nlIdx).toString("utf8");
      buffer = buffer.subarray(nlIdx + 1);
      dispatchRaw(line);
    }
  };

  process.stdin.on("data", (chunk) => {
    const nextChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
    if (buffer.length + nextChunk.length > MAX_STDIO_BYTES + MAX_HEADER_BYTES) {
      buffer = Buffer.alloc(0);
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Incoming MCP payload exceeds maximum buffer size" },
      });
      return;
    }
    buffer = Buffer.concat([buffer, nextChunk]);
    drainBuffer();
  });
  process.stdin.resume();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runStdioServer();
}
