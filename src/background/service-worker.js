import { installMainWorldHook } from "../injected/main-world-hook.js";

async function updateRecordingBadge(tabId, recordingAvailable, eventCount = 0) {
  if (!chrome.action?.setBadgeText || !Number.isInteger(tabId)) return;
  try {
    if (!recordingAvailable) {
      await chrome.action.setBadgeText({ tabId, text: "" });
      return;
    }
    const text = eventCount > 0 ? String(Math.min(eventCount, 99)) : "REC";
    await chrome.action.setBadgeText({ tabId, text });
    if (chrome.action.setBadgeBackgroundColor) {
      await chrome.action.setBadgeBackgroundColor({
        tabId,
        color: eventCount > 0 ? "#dc2626" : "#2563eb",
      });
    }
  } catch {
    // Badge API is optional in restricted/mock environments.
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!["REPROSNAP_CAPTURE_TAB","REPROSNAP_NEW_REPORT"].includes(msg?.type)) return false;

  (async () => {
    try {
      const popupUrl = chrome.runtime.getURL?.("src/popup/popup.html");
      const wrongExt = Boolean(sender?.id && chrome.runtime.id && sender.id !== chrome.runtime.id);
      const wrongUrl = Boolean(popupUrl && sender?.url !== popupUrl);
      if (wrongExt || wrongUrl) {
        sendResponse({ ok: false, error: "Unauthorized sender." });
        return;
      }

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        sendResponse({ ok: false, error: "No active tab found." });
        return;
      }

      if (msg.type === "REPROSNAP_NEW_REPORT") {
        if (msg.tabId !== tab.id || typeof msg.documentId !== "string" || !msg.documentId) {
          sendResponse({ok:false});
          return;
        }
        const [frame] = await chrome.scripting.executeScript({
          target: {tabId:tab.id,documentIds:[msg.documentId]},
          world: "MAIN",
          func: () => window.__REPROSNAP_NEW_REPORT__?.() === true
        });
        if (frame?.result === true) await updateRecordingBadge(tab.id, true, 0);
        sendResponse({ok:frame?.result === true});
        return;
      }

      let screenshotDataUrl = null;
      try {
        screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      } catch {
        screenshotDataUrl = null;
      }

      let recordingAvailable = false;
      let documentId;
      let telemetry = {
        capturedAt: new Date().toISOString(),
        url: tab.url || "",
        title: tab.title || "",
        viewport: { width: tab.width || 1280, height: tab.height || 800 },
        userAgent: navigator.userAgent,
        consoleErrors: [],
        failedRequests: [],
        clickTrail: []
      };

      // Native MV3 MAIN-world scripting (no <all_urls>, no postMessage bridge, works on strict CSP)
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: installMainWorldHook
        });
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: () => (typeof window.__REPROSNAP_COLLECT__ === "function" ? window.__REPROSNAP_COLLECT__() : null)
        });
        if (frame?.result) {
          telemetry = frame.result;
          documentId = frame.documentId;
          recordingAvailable = true;
        }
      } catch {
        // Fallback for restricted chrome:// pages
      }

      const eventCount =
        (telemetry.consoleErrors?.length || 0) + (telemetry.failedRequests?.length || 0);
      await updateRecordingBadge(tab.id, recordingAvailable, eventCount);
      sendResponse({ ok: true, recordingAvailable, tabId:tab.id, documentId, snapshot: { ...telemetry, screenshotDataUrl } });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || "Capture failed" });
    }
  })();

  return true;
});
