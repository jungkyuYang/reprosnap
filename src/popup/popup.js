import { sanitizeSnapshot, countRedactions } from "../core/sanitizer.js";
import {
  generateAgentMarkdown,
  estimateBundleStats,
  generatePlaywrightSpec,
  buildGitHubIssueUrl,
  buildLinearIssueUrl,
  buildReproWebAgentUrl,
  buildFeedbackIssueUrl,
  generateJsonBundle,
  generateHtmlReport,
} from "../core/bundle-generator.js";
import { deriveCaptureViewModel, computeClickAnnotations } from "./popup-model.js";
import { createButtonFlasher, withButtonBusy, copyTextWithFallback, downloadBlob } from "./popup-helpers.js";
import { bindDisclosure } from "../shared/ui/primitives.js";

function createChromeAdapter(chrome) {
  return {
    getVersion: () => chrome.runtime.getManifest().version,
    getGhRepo: async () => {
      try {
        const saved = await chrome.storage.local.get(["ghRepo"]);
        return saved.ghRepo || "";
      } catch {
        return "";
      }
    },
    setGhRepo: async (ghRepo) => {
      try {
        await chrome.storage.local.set({ ghRepo });
      } catch {}
    },
    getImpactStats: async () => {
      try {
        const saved = await chrome.storage?.local?.get?.(["reprosnapStats"]);
        const s = saved?.reprosnapStats;
        return {
          exportsCount: Math.max(0, Math.trunc(Number(s?.exportsCount) || 0)),
          secretsShielded: Math.max(0, Math.trunc(Number(s?.secretsShielded) || 0)),
        };
      } catch {
        return { exportsCount: 0, secretsShielded: 0 };
      }
    },
    setImpactStats: async (reprosnapStats) => {
      try {
        await chrome.storage?.local?.set?.({ reprosnapStats });
      } catch {}
    },
    getDraftNote: async () => {
      try {
        const saved = await chrome.storage?.session?.get?.(["draftNote"]);
        return saved?.draftNote || "";
      } catch {
        return "";
      }
    },
    setDraftNote: (draftNote) => {
      try {
        void chrome.storage?.session?.set?.({ draftNote });
      } catch {}
    },
    clearDraftNote: async () => {
      try {
        await chrome.storage?.session?.remove?.("draftNote");
      } catch {}
    },
    captureTab: (onReply) => {
      chrome.runtime.sendMessage({ type: "REPROSNAP_CAPTURE_TAB" }, (res) => {
        onReply(chrome.runtime.lastError ? { ok: false } : res);
      });
    },
    newReport: (target) => chrome.runtime.sendMessage({ type: "REPROSNAP_NEW_REPORT", ...target }),
    openTab: (url) => {
      if (!/^https:\/\//i.test(String(url || ""))) return;
      return chrome.tabs.create({ url });
    },
  };
}

export function mountPopup({
  doc = globalThis.document,
  win = globalThis.window,
  chromeApi = globalThis.chrome,
  clipboard = globalThis.navigator?.clipboard,
  fetchImpl = globalThis.fetch,
} = {}) {
  const api = createChromeAdapter(chromeApi);
  const flashButton = createButtonFlasher();
  const $ = (id) => doc.getElementById(id);

  let rawSnapshot = null;
  let annotatedDataUrl = null;
  let previewPromise = null;
  let impactStats = { exportsCount: 0, secretsShielded: 0 };
  let primaryAction = null;
  let recordingTarget = null;
  let manualCopyKind = null; // "markdown" | "playwright" | null

  function renderImpactBadge() {
    const tag = $("privacyTag");
    if (!tag || impactStats.exportsCount <= 0) return;
    tag.textContent = `${impactStats.exportsCount} repro${impactStats.exportsCount === 1 ? "" : "s"} · ${impactStats.secretsShielded} shielded`;
  }

  function recordExportImpact() {
    if (!rawSnapshot) return;
    impactStats = {
      exportsCount: impactStats.exportsCount + 1,
      secretsShielded: impactStats.secretsShielded + countRedactions(rawSnapshot),
    };
    renderImpactBadge();
    void api.setImpactStats(impactStats);
  }

  let retryStatusAction = null;

  const setStatus = (msg, tone = "info", { onRetry = null } = {}) => {
    const el = $("status");
    el.textContent = msg;
    if (el.setAttribute) el.setAttribute("role", msg && tone === "error" ? "alert" : "status");
    if (el.dataset) {
      if (msg && tone === "error") el.dataset.tone = "error";
      else delete el.dataset.tone;
    }
    retryStatusAction = typeof onRetry === "function" ? onRetry : null;
    const retryBtn = $("retryStatusBtn");
    if (retryBtn) retryBtn.hidden = !retryStatusAction;
  };

  $("retryStatusBtn")?.addEventListener("click", () => {
    const fn = retryStatusAction;
    if (fn) fn();
  });

  function setPopupState(state, pillLabel) {
    if (doc.body?.dataset) doc.body.dataset.state = state;
    const pill = $("statePill");
    if (pill) pill.textContent = pillLabel;
  }

  function renderSummaryChips(chips) {
    const chipsEl = $("countChips");
    const bar = $("summaryBar");
    if (bar) bar.hidden = chips.length === 0;
    if (!chipsEl || typeof doc.createElement !== "function") return;
    chipsEl.textContent = "";
    for (const item of chips) {
      const chip = doc.createElement("span");
      chip.className = item.alert ? "chip alert" : "chip";
      chip.textContent = item.label;
      chipsEl.appendChild(chip);
    }
  }

  function promoteResetButton() {
    if (!recordingTarget) return;
    $("newReportBtn").textContent = "Start next report";
    $("status").after($("newReportBtn"));
  }

  function dockResetButton() {
    if (!recordingTarget) return;
    $("newReportBtn").textContent = "Clear recording and start again";
    const slot = $("resetSlot");
    if (slot?.append) slot.append($("newReportBtn"));
    else $("issueRow")?.after?.($("newReportBtn"));
  }

  function applyViewModel(vm) {
    setPopupState(vm.state, vm.pillLabel);
    $("heading").textContent = vm.heading;
    $("hint").textContent = vm.hint;
    $("hint").hidden = !vm.hint;
    $("primaryBtn").textContent = vm.primaryLabel;
    $("primaryBtn").disabled = false;

    if (vm.primaryKind === "reload") primaryAction = () => win?.location?.reload();
    else if (vm.primaryKind === "close") primaryAction = () => win?.close();
    else primaryAction = copyReport;

    if (!vm.showReportOptions) return;

    $("pageTitle").textContent = vm.pageTitle;
    $("pageTitle").title = vm.pageTitle;
    $("pageTitle").hidden = !vm.pageTitle;
    $("noteField").hidden = false;
    $("reportOptions").hidden = false;

    if (vm.showCopyAgentBtn) {
      $("copyAgentBtn").before($("noteField"));
      $("copyAgentBtn").hidden = false;
    }
    if (vm.showCoreExports) {
      $("counts").textContent = vm.countsText;
      $("counts").hidden = false;
      renderSummaryChips(vm.chips);
      if ($("coreExports")) $("coreExports").hidden = false;
      $("copyPwBtn").hidden = false;
      $("sendAgentBtn").hidden = false;
      if (vm.recordingTarget) {
        recordingTarget = vm.recordingTarget;
        $("newReportBtn").hidden = false;
      }
    }
  }

  function ensureAnnotatedPreview() {
    if (annotatedDataUrl) return Promise.resolve(annotatedDataUrl);
    if (!rawSnapshot?.screenshotDataUrl || typeof Image !== "function") return Promise.resolve(null);
    if (previewPromise) return previewPromise;
    previewPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = $("previewCanvas");
        if (!canvas?.getContext) {
          resolve(null);
          return;
        }
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        for (const dot of computeClickAnnotations(rawSnapshot, img.naturalWidth, img.naturalHeight)) {
          ctx.beginPath();
          ctx.arc(dot.cx, dot.cy, dot.radius, 0, Math.PI * 2);
          ctx.fillStyle = "#ef4444";
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();
          ctx.fillStyle = "#ffffff";
          ctx.font = `bold ${Math.round(dot.radius * 1.1)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(dot.index), dot.cx, dot.cy);
        }
        annotatedDataUrl = canvas.toDataURL("image/png");
        resolve(annotatedDataUrl);
      };
      img.onerror = () => resolve(null);
      img.src = rawSnapshot.screenshotDataUrl;
    });
    return previewPromise;
  }

  async function copyReport() {
    if (!rawSnapshot) return;
    const note = $("note").value;
    const report = generateAgentMarkdown(rawSnapshot, note);
    manualCopyKind = "markdown";
    const ok = await copyTextWithFallback({
      text: report,
      clipboard,
      manualCopyEl: $("manualCopy"),
      reportTextEl: $("reportText"),
      setStatus,
      fallbackMessage: "Press Ctrl+C (⌘C on Mac) to copy the selected report.",
      onCopied: () => {
        manualCopyKind = null;
        if ($("note").value !== note) {
          setStatus("Copied the previous note. Copy again to include your edits.");
          return;
        }
        const { tokens, redacted } = estimateBundleStats(report);
        setStatus(
          redacted > 0
            ? `Copied (~${tokens} tokens · ${redacted} redacted). Paste into Cursor / Claude Code.`
            : `Copied (~${tokens} tokens vs ~70K raw DOM). Paste into Cursor / Claude Code.`
        );
        if (primaryAction === copyReport) {
          $("primaryBtn").textContent = "Copy again";
          flashButton($("primaryBtn"), "Copied ✓");
        }
        recordExportImpact();
        promoteResetButton();
      },
    });
    if (!ok && $("note").value !== note) {
      $("reportText").value = generateAgentMarkdown(rawSnapshot, $("note").value);
    }
  }

  $("primaryBtn").addEventListener("click", () => primaryAction?.());

  $("sendAgentBtn").addEventListener("click", () =>
    withButtonBusy($("sendAgentBtn"), "Sending…", async (original) => {
      if (!rawSnapshot) return;
      try {
        const res = await fetchImpl("http://127.0.0.1:49210/ingest", {
          method: "POST",
          ...(typeof AbortSignal?.timeout === "function" ? { signal: AbortSignal.timeout(6000) } : {}),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ snapshot: sanitizeSnapshot(rawSnapshot), note: $("note").value }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) throw new Error(data?.error || "Bridge rejected payload");
        $("sendAgentBtn").textContent = original;
        flashButton($("sendAgentBtn"), "Sent ✓");
        recordExportImpact();
        setStatus("Sent to .reprosnap/latest/ (bug-context.md + repro.spec.ts)!");
      } catch {
        setStatus("Local agent unavailable. Copy the report instead, or start the local bridge.", "error", {
          onRetry: () => $("sendAgentBtn")?.click(),
        });
      }
    })
  );

  $("note").addEventListener("input", () => {
    api.setDraftNote($("note").value);
    if (!$("manualCopy").hidden && manualCopyKind === "markdown" && rawSnapshot) {
      $("reportText").value = generateAgentMarkdown(rawSnapshot, $("note").value);
    }
    if (primaryAction === copyReport) {
      $("primaryBtn").textContent = $("counts").hidden ? "Copy page details" : "Copy bug report";
    }
    dockResetButton();
    setStatus("");
  });

  $("newReportBtn").addEventListener("click", () =>
    withButtonBusy($("newReportBtn"), null, async () => {
      if (!recordingTarget) return;
      try {
        const reply = await api.newReport(recordingTarget);
        if (!reply?.ok) throw new Error("reset failed");
        await api.clearDraftNote();
        win?.close();
      } catch {
        setStatus(
          "Couldn’t start a new report. Your current report is still here. Reopen ReproSnap on the page to try again.",
          "error"
        );
      }
    })
  );

  $("copyAgentBtn").addEventListener("click", copyReport);
  $("incShot").addEventListener("change", () => {
    const checked = Boolean($("incShot").checked);
    $("previewWrap").hidden = !checked;
    if (checked) void ensureAnnotatedPreview();
  });

  $("copyPwBtn").addEventListener("click", async () => {
    if (!rawSnapshot) return;
    const spec = generatePlaywrightSpec(rawSnapshot);
    manualCopyKind = "playwright";
    await copyTextWithFallback({
      text: spec,
      clipboard,
      manualCopyEl: $("manualCopy"),
      reportTextEl: $("reportText"),
      setStatus,
      fallbackMessage: "Press Ctrl+C (⌘C on Mac) to copy the selected Playwright spec.",
      onCopied: () => {
        manualCopyKind = null;
        flashButton($("copyPwBtn"), "Copied ✓");
        setStatus("Copied Playwright .spec.ts repro!");
        recordExportImpact();
        promoteResetButton();
      },
    });
  });

  $("htmlBtn").addEventListener("click", async () => {
    if (!rawSnapshot) return;
    const includeScreenshot = Boolean($("incShot")?.checked);
    const shot = includeScreenshot ? await ensureAnnotatedPreview() : null;
    const html = generateHtmlReport(rawSnapshot, {
      userNote: $("note").value,
      annotatedScreenshotDataUrl: shot,
    });
    downloadBlob(html, "text/html;charset=utf-8", `reprosnap-report-${Date.now()}.html`);
    recordExportImpact();
    setStatus("Exported self-contained offline HTML report!");
  });

  $("downloadBtn").addEventListener("click", () => {
    if (!rawSnapshot) return;
    const includeScreenshot = Boolean($("incShot")?.checked);
    const json = generateJsonBundle(rawSnapshot, { includeScreenshot, userNote: $("note").value });
    downloadBlob(json, "application/json", `reprosnap-${Date.now()}.json`);
    recordExportImpact();
    setStatus(includeScreenshot ? "Downloaded JSON (with unredacted screenshot)." : "Downloaded sanitized JSON bundle.");
  });

  $("pwDownloadBtn")?.addEventListener("click", () => {
    if (!rawSnapshot) return;
    downloadBlob(generatePlaywrightSpec(rawSnapshot), "text/typescript;charset=utf-8", `reprosnap-${Date.now()}.spec.ts`);
    recordExportImpact();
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
      await api.setGhRepo(repo);
      recordExportImpact();
      api.openTab(issueUrl);
    } catch (err) {
      setStatus(err?.message || "Invalid repo format (use owner/repo).", "error");
    }
  });

  $("openLinearBtn")?.addEventListener("click", () => {
    if (!rawSnapshot) return;
    recordExportImpact();
    api.openTab(buildLinearIssueUrl(rawSnapshot, $("note").value));
    setStatus("Opened pre-filled Linear issue draft!");
  });

  $("openReproWebBtn")?.addEventListener("click", async () => {
    if (!rawSnapshot) return;
    const report = generateAgentMarkdown(rawSnapshot, $("note").value);
    const agentUrl = buildReproWebAgentUrl({ tab: "log", source: "reprosnap" });
    manualCopyKind = "markdown";
    await copyTextWithFallback({
      text: report,
      clipboard,
      manualCopyEl: $("manualCopy"),
      reportTextEl: $("reportText"),
      setStatus,
      fallbackMessage: "Clipboard blocked — press Ctrl+C (⌘C on Mac), then paste into ReproWeb Agent.",
      fallbackTone: "error",
      onCopied: () => {
        manualCopyKind = null;
        flashButton($("openReproWebBtn"), "Copied ✓");
        setStatus("Copied redacted report & opening ReproWeb Agent…");
        recordExportImpact();
        promoteResetButton();
        api.openTab(agentUrl);
      },
    });
  });

  async function init() {
    bindDisclosure($("more"));
    const syncOfflineBanner = () => {
      const banner = $("offlineBanner");
      if (banner) banner.hidden = globalThis.navigator?.onLine !== false;
    };
    syncOfflineBanner();
    win?.addEventListener?.("offline", syncOfflineBanner);
    win?.addEventListener?.("online", syncOfflineBanner);
    const feedbackLink = $("feedbackLink");
    feedbackLink.href = buildFeedbackIssueUrl(feedbackLink.href, api.getVersion());
    const [savedRepo, draftNote, savedStats] = await Promise.all([
      api.getGhRepo(),
      api.getDraftNote(),
      api.getImpactStats(),
    ]);
    if (savedRepo) $("ghRepo").value = savedRepo;
    if (draftNote && !$("note").value) $("note").value = draftNote;
    impactStats = savedStats;
    renderImpactBadge();

    let captureSettled = false;
    const captureTimer = setTimeout(() => {
      if (captureSettled) return;
      captureSettled = true;
      applyViewModel(deriveCaptureViewModel({ ok: false, timedOut: true }));
    }, 6000);
    captureTimer.unref?.();

    api.captureTab((res) => {
      if (captureSettled) return;
      captureSettled = true;
      clearTimeout(captureTimer);
      rawSnapshot = res?.ok ? res.snapshot : null;
      annotatedDataUrl = null;
      previewPromise = null;
      applyViewModel(deriveCaptureViewModel(res || { ok: false }));
      if (rawSnapshot?.screenshotDataUrl && $("incShot")) {
        $("incShot").disabled = false;
        if ($("incShotHint")) $("incShotHint").hidden = true;
      } else if ($("incShotHint")) {
        $("incShotHint").textContent = "Screenshot unavailable for this page — JSON/HTML report still works without it.";
      }
    });
  }

  void init();
}

if (typeof document !== "undefined" && typeof chrome !== "undefined") {
  mountPopup();
}
