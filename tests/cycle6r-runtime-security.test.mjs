import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("REPROSNAP_CAPTURE_TAB rejects unauthorized senders and allows popup sender only", async () => {
  const popup = "chrome-extension://fixture/src/popup/popup.html";
  let listener;
  let captured = 0;
  globalThis.chrome = {
    runtime: {
      id: "fixture",
      getURL: () => popup,
      onMessage: { addListener(fn) { listener = fn; } },
    },
    tabs: {
      query: async () => [{ id: 11, windowId: 1, url: "https://example.test", title: "Demo" }],
      captureVisibleTab: async () => {
        captured += 1;
        return "data:image/png;base64,AAA";
      },
    },
    scripting: {
      executeScript: async () => [{ result: null }],
    },
  };
  try {
    await import(`../src/background/service-worker.js?t=${Date.now()}`);
    const send = (sender) =>
      new Promise((resolve) => listener({ type: "REPROSNAP_CAPTURE_TAB" }, sender, resolve));

    const badUrl = await send({ id: "fixture", url: "https://evil.example/" });
    assert.equal(badUrl.ok, false);
    const badExt = await send({ id: "other-ext", url: popup });
    assert.equal(badExt.ok, false);
    assert.equal(captured, 0);

    const okRes = await send({ id: "fixture", url: popup });
    assert.equal(okRes.ok, true);
    assert.equal(captured, 1);
  } finally {
    delete globalThis.chrome;
  }
});

test("popup.js guards openTab to https:// and handles non-JSON bridge error, and widget.js redacts PEM keys & locks webhook", () => {
  const popupSrc = fs.readFileSync(path.resolve("src/popup/popup.js"), "utf8");
  assert.match(popupSrc, /!\s*\/\^https:\\\/\\\//i);
  assert.match(popupSrc, /res\.json\(\)\.catch\(\(\) => \(\{\}\)\)/);

  const widgetSrc = fs.readFileSync(path.resolve("landing/widget.js"), "utf8");
  assert.match(widgetSrc, /REDACTED_PRIVATE_KEY/);
  assert.match(widgetSrc, /webhookBusy/);
  assert.match(widgetSrc, /AbortSignal\.timeout\(10000\)/);
});
