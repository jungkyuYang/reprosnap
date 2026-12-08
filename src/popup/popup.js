import { sanitizeSnapshot } from "../core/sanitizer.js";
import { generateAgentMarkdown, generatePlaywrightSpec, buildGitHubIssueUrl, generateHtmlReport } from "../core/bundle-generator.js";

let rawSnapshot = null;
let annotatedDataUrl = null;
let primaryAction = null;

const $ = (id) => document.getElementById(id);
const setStatus = (msg) => { $("status").textContent = msg; };

function showAction(title, hint, label, action) {
  $("heading").textContent = title;
  $("hint").textContent = hint;
  $("primaryBtn").textContent = label;
  primaryAction = action;
  $("primaryBtn").disabled = false;
}

$("primaryBtn").addEventListener("click", () => primaryAction?.());

function renderAnnotatedPreview(snapshot) {
  if (!snapshot?.screenshotDataUrl) return;
  const img = new Image();
  img.onload = () => {
    const canvas = $("previewCanvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);

    const scaleX = img.naturalWidth / (snapshot.viewport?.width || img.naturalWidth);
    const scaleY = img.naturalHeight / (snapshot.viewport?.height || img.naturalHeight);
    const clicks = (snapshot.clickTrail || []).filter((c) => typeof c.x === "number" && typeof c.y === "number");

    clicks.forEach((c, idx) => {
      const cx = c.x * scaleX;
      const cy = c.y * scaleY;
      const r = Math.max(12, Math.round(img.naturalWidth * 0.014));
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = "#ef4444";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${Math.round(r * 1.1)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(idx + 1), cx, cy);
    });

    annotatedDataUrl = canvas.toDataURL("image/png");
    $("incShot").disabled = false;
  };
  img.src = snapshot.screenshotDataUrl;
}

async function init() {
  try {
    const saved = await chrome.storage.local.get(["ghRepo"]);
    if (saved.ghRepo) $("ghRepo").value = saved.ghRepo;
  } catch {}

  chrome.runtime.sendMessage({ type: "REPROSNAP_CAPTURE_TAB" }, (res) => {
    if (chrome.runtime.lastError || !res?.ok || !res.snapshot) {
      showAction("Couldn’t read this tab", "Switch to the web page you want to report, then try again.", "Try again", () => location.reload());
      return;
    }
    rawSnapshot = res.snapshot;
    const safe = sanitizeSnapshot(rawSnapshot);
    const errors = safe.consoleErrors.length, requests = safe.failedRequests.length, steps = safe.clickTrail.length;
    $("reportOptions").hidden = false;
    if (!res.recordingAvailable) {
      showAction("Page details only", "Chrome blocked recording on this tab. Open ReproSnap on a regular web page to record steps.", "Copy page details", copyReport);
    } else if (errors + requests + steps === 0) {
      showAction("Ready to record", "Return to this page, repeat the problem, then open ReproSnap again.", "Return to page", () => window.close());
      $("copyAgentBtn").before($("noteField"));
      $("copyAgentBtn").hidden = false;
    } else {
      $("counts").textContent = [[steps,"step"],[errors,"error"],[requests,"failed request"]]
        .map(([n,text]) => n+" "+text+(n===1?"":"s")).join(" · ");
      $("counts").hidden = false;
      showAction("Your bug report is ready", "Copy the report and paste it into a ticket or chat.", "Copy bug report", copyReport);
    }
    renderAnnotatedPreview(rawSnapshot);
  });
}

function downloadBlob(content, mime, filename) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("sendAgentBtn").addEventListener("click", async () => {
  if (!rawSnapshot) return;
  try {
    const res = await fetch("http://127.0.0.1:49210/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshot: sanitizeSnapshot(rawSnapshot), note: $("note").value })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "Bridge rejected payload");
    setStatus("Sent to .reprosnap/latest/ (bug-context.md + repro.spec.ts)!");
  } catch {
    setStatus("Local agent unavailable. Copy the report instead, or start the local bridge.");
  }
});

async function copyReport() {
  if (!rawSnapshot) return;
  try {
    await navigator.clipboard.writeText(generateAgentMarkdown(rawSnapshot, $("note").value));
    setStatus("Copied. Paste into your ticket or chat.");
  } catch (err) {
    $("more").open = true;
    setStatus("Clipboard unavailable. Download the HTML report below.");
  }
}
$("copyAgentBtn").addEventListener("click", copyReport);
$("incShot").addEventListener("change", () => { $("previewWrap").hidden = !$("incShot").checked; });

$("copyPwBtn").addEventListener("click", async () => {
  if (!rawSnapshot) return;
  try {
    await navigator.clipboard.writeText(generatePlaywrightSpec(rawSnapshot));
    setStatus("Copied Playwright .spec.ts repro!");
  } catch (err) {
    setStatus(`Clipboard failed: ${err?.message || "permission denied"}`);
  }
});

$("htmlBtn").addEventListener("click", () => {
  if (!rawSnapshot) return;
  const includeScreenshot = Boolean($("incShot")?.checked);
  const html = generateHtmlReport(rawSnapshot, {
    userNote: $("note").value,
    annotatedScreenshotDataUrl: includeScreenshot ? annotatedDataUrl : null
  });
  downloadBlob(html, "text/html;charset=utf-8", `reprosnap-report-${Date.now()}.html`);
  setStatus("Exported self-contained offline HTML report!");
});

$("downloadBtn").addEventListener("click", () => {
  if (!rawSnapshot) return;
  const includeScreenshot = Boolean($("incShot")?.checked);
  const payload = sanitizeSnapshot(rawSnapshot, { includeScreenshot });
  downloadBlob(JSON.stringify(payload, null, 2), "application/json", `reprosnap-${Date.now()}.json`);
  setStatus(includeScreenshot ? "Downloaded JSON (with unredacted screenshot)." : "Downloaded sanitized JSON bundle.");
});

$("openGhBtn").addEventListener("click", async () => {
  if (!rawSnapshot) return;
  const repo = $("ghRepo").value.trim();
  try {
    const issueUrl = buildGitHubIssueUrl(repo, rawSnapshot, $("note").value);
    try { await chrome.storage.local.set({ ghRepo: repo }); } catch {}
    chrome.tabs.create({ url: issueUrl });
  } catch (err) {
    setStatus(err?.message || "Invalid repo format (use owner/repo).");
  }
});

init();
