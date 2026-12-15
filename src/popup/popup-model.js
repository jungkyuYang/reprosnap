/**
 * Pure headless popup view-model & canvas annotation geometry (0 DOM / 0 chrome.* deps).
 */
import { sanitizeSnapshot } from "../core/sanitizer.js";

export function deriveCaptureViewModel({ ok, recordingAvailable, snapshot, tabId, documentId, timedOut = false }) {
  if (timedOut) {
    return {
      state: "error",
      pillLabel: "! Timed out",
      heading: "Tab didn’t respond in time",
      hint: "The page may be frozen or restricted. Switch tabs or try again.",
      primaryLabel: "Try again",
      primaryKind: "reload",
      pageTitle: "",
      countsText: "",
      chips: [],
      showCoreExports: false,
      showCopyAgentBtn: false,
      showReportOptions: false,
      recordingTarget: null,
    };
  }
  if (!ok || !snapshot) {
    return {
      state: "error",
      pillLabel: "! Capture error",
      heading: "Couldn’t read this tab",
      hint: "Switch to the web page you want to report, then try again.",
      primaryLabel: "Try again",
      primaryKind: "reload",
      pageTitle: "",
      countsText: "",
      chips: [],
      showCoreExports: false,
      showCopyAgentBtn: false,
      showReportOptions: false,
      recordingTarget: null,
    };
  }

  const safe = sanitizeSnapshot(snapshot);
  const errors = safe.consoleErrors.length;
  const requests = safe.failedRequests.length;
  const steps = safe.clickTrail.length;

  if (!recordingAvailable) {
    return {
      state: "restricted",
      pillLabel: "! Restricted tab",
      heading: "Page details only",
      hint: "Chrome blocked recording on this tab. Open ReproSnap on a regular web page to record steps.",
      primaryLabel: "Copy page details",
      primaryKind: "copy",
      pageTitle: safe.title,
      countsText: "",
      chips: [],
      showCoreExports: false,
      showCopyAgentBtn: false,
      showReportOptions: true,
      recordingTarget: null,
    };
  }

  if (errors + requests + steps === 0) {
    return {
      state: "empty",
      pillLabel: "● Armed · 0 events",
      heading: "Ready to record",
      hint: "Return to this page, repeat the problem, then open ReproSnap again.",
      primaryLabel: "Return to page",
      primaryKind: "close",
      pageTitle: safe.title,
      countsText: "",
      chips: [],
      showCoreExports: false,
      showCopyAgentBtn: true,
      showReportOptions: true,
      recordingTarget: null,
    };
  }

  const countsText = [
    [steps, "step"],
    [errors, "error"],
    [requests, "failed request"],
  ]
    .filter(([n]) => n > 0)
    .map(([n, text]) => `${n} ${text}${n === 1 ? "" : "s"}`)
    .join(" · ");

  const chips = [
    { n: steps, label: steps === 1 ? "1 step" : `${steps} steps`, alert: false },
    { n: errors, label: errors === 1 ? "! 1 error" : `! ${errors} errors`, alert: true },
    { n: requests, label: requests === 1 ? "! 1 failed API" : `! ${requests} failed APIs`, alert: true },
  ].filter((item) => item.n > 0);

  return {
    state: "ready",
    pillLabel: "✓ Ready",
    heading: "Your bug report is ready",
    hint: "",
    primaryLabel: "Copy bug report",
    primaryKind: "copy",
    pageTitle: safe.title,
    countsText,
    chips,
    showCoreExports: true,
    showCopyAgentBtn: false,
    showReportOptions: true,
    recordingTarget: documentId && Number.isInteger(tabId) ? { documentId, tabId } : null,
  };
}

export function computeClickAnnotations(snapshot, naturalWidth, naturalHeight) {
  const scaleX = naturalWidth / (snapshot?.viewport?.width || naturalWidth || 1);
  const scaleY = naturalHeight / (snapshot?.viewport?.height || naturalHeight || 1);
  const r = Math.max(12, Math.round(naturalWidth * 0.014));
  return (snapshot?.clickTrail || [])
    .filter((c) => typeof c.x === "number" && typeof c.y === "number")
    .map((c, idx) => ({
      index: idx + 1,
      cx: c.x * scaleX,
      cy: c.y * scaleY,
      radius: r,
    }));
}
