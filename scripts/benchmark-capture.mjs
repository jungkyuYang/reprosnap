/**
 * Zero-dependency benchmark for ReproSnap's local sanitization + report/spec generation pipeline.
 * Measures real p50/p95 latency (ms) across 200 iterations on a realistic bug snapshot.
 */
import { performance } from "node:perf_hooks";
import { sanitizeSnapshot } from "../src/core/sanitizer.js";
import {
  generateAgentMarkdown,
  generatePlaywrightSpec,
  generateHtmlReport,
} from "../src/core/bundle-generator.js";

const SAMPLE_SNAPSHOT = {
  url: "https://app.example.com/checkout?token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NSJ9.signature1234567890",
  title: "Checkout — Demo Store",
  capturedAt: "2026-12-08T07:45:00.000Z",
  clicks: [
    { ts: 1000, tag: "input", testId: "email-input", label: "Email", text: "user@example.com" },
    { ts: 2100, tag: "button", role: "button", testId: "pay-submit", text: "Pay Now" },
  ],
  consoleErrors: [
    { ts: 2400, level: "error", message: "TypeError: Cannot read properties of undefined (reading 'orderId') Bearer sk-proj-99887766554433221100aabb" },
  ],
  networkErrors: [
    {
      ts: 2350,
      method: "POST",
      url: "https://api.example.com/v1/payments?api_key=AKIAIOSFODNN7EXAMPLE",
      status: 500,
      responseBody: '{"error":"Internal Server Error","contact":"ops@example.com"}',
    },
  ],
};

const ITERATIONS = 200;
const durations = [];
let lastMd = "";
let lastSpec = "";
let lastHtml = "";

for (let i = 0; i < ITERATIONS; i++) {
  const t0 = performance.now();
  const sanitized = sanitizeSnapshot(SAMPLE_SNAPSHOT, { includeScreenshot: false });
  lastMd = generateAgentMarkdown(sanitized, "Clicked Pay Now and got 500");
  lastSpec = generatePlaywrightSpec(sanitized);
  lastHtml = generateHtmlReport(sanitized, "Clicked Pay Now and got 500");
  durations.push(performance.now() - t0);
}

durations.sort((a, b) => a - b);
const p50 = durations[Math.floor(ITERATIONS * 0.5)].toFixed(3);
const p95 = durations[Math.floor(ITERATIONS * 0.95)].toFixed(3);
const leaked = /eyJhbGci|sk-proj-|AKIAIOSFODNN7EXAMPLE|user@example\.com|ops@example\.com/.test(
  `${lastMd}\n${lastSpec}\n${lastHtml}`
);

console.log(
  JSON.stringify(
    {
      iterations: ITERATIONS,
      p50Ms: Number(p50),
      p95Ms: Number(p95),
      secretLeaked: leaked,
      markdownBytes: Buffer.byteLength(lastMd, "utf8"),
      playwrightSpecBytes: Buffer.byteLength(lastSpec, "utf8"),
      htmlReportBytes: Buffer.byteLength(lastHtml, "utf8"),
    },
    null,
    2
  )
);
if (leaked) process.exit(1);
