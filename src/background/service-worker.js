import { installMainWorldHook } from "../injected/main-world-hook.js";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "REPROSNAP_CAPTURE_TAB") return false;

  (async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        sendResponse({ ok: false, error: "No active tab found." });
        return;
      }

      let screenshotDataUrl = null;
      try {
        screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      } catch {
        screenshotDataUrl = null;
      }

      let recordingAvailable = false;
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
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: () => (typeof window.__REPROSNAP_COLLECT__ === "function" ? window.__REPROSNAP_COLLECT__() : null)
        });
        if (result) {
          telemetry = result;
          recordingAvailable = true;
        }
      } catch {
        // Fallback for restricted chrome:// pages
      }

      sendResponse({ ok: true, recordingAvailable, snapshot: { ...telemetry, screenshotDataUrl } });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || "Capture failed" });
    }
  })();

  return true;
});
