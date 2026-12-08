import { installMainWorldHook } from "../injected/main-world-hook.js";

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!["REPROSNAP_CAPTURE_TAB","REPROSNAP_NEW_REPORT"].includes(msg?.type)) return false;

  (async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        sendResponse({ ok: false, error: "No active tab found." });
        return;
      }

      if (msg.type === "REPROSNAP_NEW_REPORT") {
        if (sender.url !== chrome.runtime.getURL("src/popup/popup.html") ||
            msg.tabId !== tab.id || typeof msg.documentId !== "string" || !msg.documentId) {
          sendResponse({ok:false});
          return;
        }
        const [frame] = await chrome.scripting.executeScript({
          target: {tabId:tab.id,documentIds:[msg.documentId]},
          world: "MAIN",
          func: () => window.__REPROSNAP_NEW_REPORT__?.() === true
        });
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

      sendResponse({ ok: true, recordingAvailable, tabId:tab.id, documentId, snapshot: { ...telemetry, screenshotDataUrl } });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || "Capture failed" });
    }
  })();

  return true;
});
