/**
 * Reusable popup UI helpers: safe button flasher, busy guard, clipboard fallback, and blob download.
 */

export function createButtonFlasher() {
  const state = new WeakMap();
  return function flashButton(btn, feedbackLabel, durationMs = 1200) {
    if (!btn) return;
    const prev = state.get(btn);
    const baseLabel = prev ? prev.baseLabel : btn.textContent;
    if (prev?.timer) clearTimeout(prev.timer);
    btn.textContent = feedbackLabel;
    btn.setAttribute?.("data-copied", "true");
    const timer = setTimeout(() => {
      if (btn.textContent === feedbackLabel) btn.textContent = baseLabel;
      btn.removeAttribute?.("data-copied");
      state.delete(btn);
    }, durationMs);
    timer.unref?.();
    state.set(btn, { timer, baseLabel });
  };
}

export async function withButtonBusy(btn, busyLabel, task) {
  if (!btn || btn.disabled) return;
  const original = btn.textContent;
  btn.disabled = true;
  btn.setAttribute?.("aria-busy", "true");
  if (busyLabel) btn.textContent = busyLabel;
  try {
    return await task(original);
  } finally {
    if (busyLabel && btn.textContent === busyLabel) btn.textContent = original;
    btn.disabled = false;
    btn.removeAttribute?.("aria-busy");
  }
}

export async function copyTextWithFallback({
  text,
  clipboard = globalThis.navigator?.clipboard,
  manualCopyEl,
  reportTextEl,
  setStatus,
  fallbackMessage,
  fallbackTone = "info",
  onCopied,
}) {
  try {
    await clipboard.writeText(text);
    if (manualCopyEl) manualCopyEl.hidden = true;
    onCopied?.();
    return true;
  } catch {
    if (manualCopyEl) manualCopyEl.hidden = false;
    if (reportTextEl) {
      reportTextEl.value = text;
      reportTextEl.focus?.();
      reportTextEl.select?.();
    }
    setStatus?.(fallbackMessage, fallbackTone);
    return false;
  }
}

export function downloadBlob(content, mime, filename) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  const timer = setTimeout(() => URL.revokeObjectURL(url), 1000);
  timer.unref?.();
}
