import { sanitizeSnapshot, sanitizeText } from "../core/sanitizer.js";
import { generateAgentMarkdown, generatePlaywrightSpec, buildGitHubIssueUrl, buildLinearIssueUrl, generateHtmlReport } from "../core/bundle-generator.js";

let rawSnapshot = null;
let annotatedDataUrl = null;
let primaryAction = null;
let recordingTarget = null;

const $ = (id) => document.getElementById(id);
const setStatus = (msg, tone = "info") => {
  const el = $("status");
  el.textContent = msg;
  if (el.dataset) {
    if (msg && tone === "error") el.dataset.tone = "error";
    else delete el.dataset.tone;
  }
};

function setPopupState(state, pillLabel) {
  if (typeof document !== "undefined" && document.body?.dataset) {
    document.body.dataset.state = state;
  }
  const pill = $("statePill");
  if (pill) pill.textContent = pillLabel;
}

function flashButton(btn, feedbackLabel) {
  if (!btn) return;
  const original = btn.textContent;
  btn.textContent = feedbackLabel;
  btn.setAttribute?.("data-copied", "true");
  setTimeout(() => {
    if (btn.textContent === feedbackLabel) btn.textContent = original;
    btn.removeAttribute?.("data-copied");
  }, 1200);
}

function renderSummaryChips(steps, errors, requests) {
  const chipsEl = $("countChips");
  const bar = $("summaryBar");
  if (bar) bar.hidden = false;
  if (!chipsEl || typeof document.createElement !== "function") return;
  chipsEl.textContent = "";
  const items = [
    { n: steps, label: steps === 1 ? "1 step" : `${steps} steps`, alert: false },
    { n: errors, label: errors === 1 ? "! 1 error" : `! ${errors} errors`, alert: true },
    { n: requests, label: requests === 1 ? "! 1 failed API" : `! ${requests} failed APIs`, alert: true },
  ];
  for (const item of items) {
    if (item.n <= 0) continue;
    const chip = document.createElement("span");
    chip.className = item.alert ? "chip alert" : "chip";
    chip.textContent = item.label;
    chipsEl.appendChild(chip);
  }
}

function showAction(title, hint, label, action) {
  $("heading").textContent = title;
  $("hint").textContent = hint;
  $("hint").hidden = !hint;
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
  const feedbackLink = $("feedbackLink");
  const draft = new URL(feedbackLink.href);
  draft.searchParams.set("title", "[Product feedback] ");
  draft.searchParams.set("body", "What were you trying to do with ReproSnap?\n\nWhat worked well or got in the way?\n\nReproSnap " + chrome.runtime.getManifest().version);
  feedbackLink.href = draft.href;
  try {
    const saved = await chrome.storage.local.get(["ghRepo"]);
    if (saved.ghRepo) $("ghRepo").value = saved.ghRepo;
  } catch {}
  try {
    const draftSaved = await chrome.storage?.session?.get?.(["draftNote"]);
    if (draftSaved?.draftNote && !$("note").value) $("note").value = draftSaved.draftNote;
  } catch {}

  let captureSettled = false;
  const captureTimer = setTimeout(() => {
    if (captureSettled) return;
    captureSettled = true;
    setPopupState("error", "! Timed out");
    showAction("Tab didn’t respond in time", "The page may be frozen or restricted. Switch tabs or try again.", "Try again", () => location.reload());
  }, 6000);
  captureTimer.unref?.();

  chrome.runtime.sendMessage({ type: "REPROSNAP_CAPTURE_TAB" }, (res) => {
    if (captureSettled) return;
    captureSettled = true;
    clearTimeout(captureTimer);
    if (chrome.runtime.lastError || !res?.ok || !res.snapshot) {
      setPopupState("error", "! Capture error");
      showAction("Couldn’t read this tab", "Switch to the web page you want to report, then try again.", "Try again", () => location.reload());
      return;
    }
    rawSnapshot = res.snapshot;
    const safe = sanitizeSnapshot(rawSnapshot);
    $("pageTitle").textContent = safe.title;
    $("pageTitle").title = safe.title;
    $("pageTitle").hidden = !safe.title;
    $("noteField").hidden = false;
    const errors = safe.consoleErrors.length, requests = safe.failedRequests.length, steps = safe.clickTrail.length;
    $("reportOptions").hidden = false;
    if (!res.recordingAvailable) {
      setPopupState("restricted", "! Restricted tab");
      showAction("Page details only", "Chrome blocked recording on this tab. Open ReproSnap on a regular web page to record steps.", "Copy page details", copyReport);
    } else if (errors + requests + steps === 0) {
      setPopupState("empty", "● Armed · 0 events");
      showAction("Ready to record", "Return to this page, repeat the problem, then open ReproSnap again.", "Return to page", () => window.close());
      $("copyAgentBtn").before($("noteField"));
      $("copyAgentBtn").hidden = false;
    } else {
      setPopupState("ready", "✓ Ready");
      $("counts").textContent = [[steps,"step"],[errors,"error"],[requests,"failed request"]]
        .filter(([n]) => n>0).map(([n,text]) => n+" "+text+(n===1?"":"s")).join(" · ");
      $("counts").hidden = false;
      renderSummaryChips(steps, errors, requests);
      if ($("coreExports")) $("coreExports").hidden = false;
      $("copyPwBtn").hidden = false;
      $("sendAgentBtn").hidden = false;
      showAction("Your bug report is ready", "", "Copy bug report", copyReport);
      if (res.documentId && Number.isInteger(res.tabId)) {
        recordingTarget = {documentId:res.documentId, tabId:res.tabId};
        $("newReportBtn").hidden = false;
      }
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
  const btn = $("sendAgentBtn");
  if (btn.disabled) return;
  const original = btn.textContent;
  btn.disabled = true;
  btn.setAttribute?.("aria-busy", "true");
  btn.textContent = "Sending…";
  try {
    const res = await fetch("http://127.0.0.1:49210/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshot: sanitizeSnapshot(rawSnapshot), note: $("note").value })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "Bridge rejected payload");
    btn.textContent = original;
    flashButton(btn, "Sent ✓");
    setStatus("Sent to .reprosnap/latest/ (bug-context.md + repro.spec.ts)!");
  } catch {
    btn.textContent = original;
    setStatus("Local agent unavailable. Copy the report instead, or start the local bridge.", "error");
  } finally {
    btn.disabled = false;
    btn.removeAttribute?.("aria-busy");
  }
});

async function copyReport() {
  if (!rawSnapshot) return;
  const note = $("note").value;
  const report = generateAgentMarkdown(rawSnapshot, note);
  try {
    await navigator.clipboard.writeText(report);
    $("manualCopy").hidden = true;
    if ($("note").value !== note) {
      setStatus("Copied the previous note. Copy again to include your edits.");
      return;
    }
    setStatus("Copied. Paste into your ticket or chat.");
    if (primaryAction === copyReport) {
      $("primaryBtn").textContent = "Copy again";
      flashButton($("primaryBtn"), "Copied ✓");
    }
    if (recordingTarget) {
      $("newReportBtn").textContent = "Start next report";
      $("status").after($("newReportBtn"));
    }
  } catch {
    $("manualCopy").hidden = false;
    $("reportText").value = $("note").value === note ? report : generateAgentMarkdown(rawSnapshot, $("note").value);
    setStatus("Press Ctrl+C (⌘C on Mac) to copy the selected report.");
    $("reportText").focus();
    $("reportText").select();
  }
}
$("note").addEventListener("input", () => {
  try { void chrome.storage?.session?.set?.({ draftNote: $("note").value }); } catch {}
  if (!$("manualCopy").hidden) $("reportText").value = generateAgentMarkdown(rawSnapshot, $("note").value);
  if (primaryAction === copyReport) $("primaryBtn").textContent = $("counts").hidden ? "Copy page details" : "Copy bug report";
  if (recordingTarget) {
    $("newReportBtn").textContent = "Clear recording and start again";
    const slot = $("resetSlot");
    if (slot?.append) slot.append($("newReportBtn"));
    else $("issueRow")?.after?.($("newReportBtn"));
  }
  setStatus("");
});
$("newReportBtn").addEventListener("click", async () => {
  if (!recordingTarget) return;
  $("newReportBtn").disabled = true;
  $("newReportBtn").setAttribute?.("aria-busy", "true");
  try {
    const reply = await chrome.runtime.sendMessage({type:"REPROSNAP_NEW_REPORT", ...recordingTarget});
    if (!reply?.ok) throw Error();
    try { await chrome.storage?.session?.remove?.("draftNote"); } catch {}
    window.close();
  } catch {
    setStatus("Couldn’t start a new report. Your current report is still here. Reopen ReproSnap on the page to try again.", "error");
    $("newReportBtn").disabled = false;
    $("newReportBtn").removeAttribute?.("aria-busy");
  }
});
$("copyAgentBtn").addEventListener("click", copyReport);
$("incShot").addEventListener("change", () => { $("previewWrap").hidden = !$("incShot").checked; });

$("copyPwBtn").addEventListener("click", async () => {
  if (!rawSnapshot) return;
  const spec = generatePlaywrightSpec(rawSnapshot);
  try {
    await navigator.clipboard.writeText(spec);
    $("manualCopy").hidden = true;
    flashButton($("copyPwBtn"), "Copied ✓");
    setStatus("Copied Playwright .spec.ts repro!");
    if (recordingTarget) {
      $("newReportBtn").textContent = "Start next report";
      $("status").after($("newReportBtn"));
    }
  } catch {
    $("manualCopy").hidden = false;
    $("reportText").value = spec;
    setStatus("Press Ctrl+C (⌘C on Mac) to copy the selected Playwright spec.");
    $("reportText").focus();
    $("reportText").select();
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
  const note = sanitizeText($("note").value).trim();
  if (note) payload.userNote = note;
  downloadBlob(JSON.stringify(payload, null, 2), "application/json", `reprosnap-${Date.now()}.json`);
  setStatus(includeScreenshot ? "Downloaded JSON (with unredacted screenshot)." : "Downloaded sanitized JSON bundle.");
});

$("pwDownloadBtn")?.addEventListener("click", () => {
  if (!rawSnapshot) return;
  const spec = generatePlaywrightSpec(rawSnapshot);
  downloadBlob(spec, "text/typescript;charset=utf-8", `reprosnap-${Date.now()}.spec.ts`);
  setStatus("Downloaded Playwright .spec.ts repro file!");
});

$("ghRepo")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    $("openGhBtn")?.click();
  }
});

$("openGhBtn").addEventListener("click", async () => {
  if (!rawSnapshot) return;
  const repo = $("ghRepo").value.trim();
  try {
    const issueUrl = buildGitHubIssueUrl(repo, rawSnapshot, $("note").value);
    try { await chrome.storage.local.set({ ghRepo: repo }); } catch {}
    chrome.tabs.create({ url: issueUrl });
  } catch (err) {
    setStatus(err?.message || "Invalid repo format (use owner/repo).", "error");
  }
});

$("openLinearBtn")?.addEventListener("click", () => {
  if (!rawSnapshot) return;
  const linearUrl = buildLinearIssueUrl(rawSnapshot, $("note").value);
  chrome.tabs.create({ url: linearUrl });
  setStatus("Opened pre-filled Linear issue draft!");
});

$("openReproWebBtn")?.addEventListener("click", async () => {
  if (!rawSnapshot) return;
  const report = generateAgentMarkdown(rawSnapshot, $("note").value);
  try {
    await navigator.clipboard.writeText(report);
    $("manualCopy").hidden = true;
    flashButton($("openReproWebBtn"), "Copied ✓");
    setStatus("Copied redacted report & opening ReproWeb Agent…");
    chrome.tabs.create({ url: "https://reproweb-agent.vercel.app/" });
  } catch {
    $("manualCopy").hidden = false;
    $("reportText").value = report;
    setStatus("Clipboard blocked — press Ctrl+C (⌘C on Mac), then paste into ReproWeb Agent.", "error");
    $("reportText").focus();
    $("reportText").select();
  }
});

init();
