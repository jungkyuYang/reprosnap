/**
 * ReproSnap Shared Headless UI Primitives (Radix / shadcn/ui / WAI-ARIA APG parity).
 * Pure behavior & semantic ARIA/data-slot state — zero visual skin or theme coupling.
 */

export function bindRovingTabs(container, selector = '[role="tab"], button') {
  if (!container || container.dataset?.rsTabsBound === "1") return;
  if (container.dataset) {
    container.dataset.rsTabsBound = "1";
    container.dataset.slot = "tabs-list";
  }
  const getTabs = () =>
    [...container.querySelectorAll(selector)].filter((el) => !el.hidden && !el.disabled);

  const sync = () => {
    const tabs = getTabs();
    if (!tabs.length) return;
    const active =
      tabs.find(
        (t) =>
          t.getAttribute?.("aria-selected") === "true" ||
          t.getAttribute?.("aria-pressed") === "true" ||
          t.classList?.contains("active"),
      ) || tabs[0];
    for (const tab of tabs) {
      if (tab.dataset) tab.dataset.slot = "tabs-trigger";
      tab.tabIndex = tab === active ? 0 : -1;
    }
  };

  sync();
  container.addEventListener?.("click", () => queueMicrotask(sync));
  container.addEventListener?.("keydown", (event) => {
    const tabs = getTabs();
    if (tabs.length < 2) return;
    const activeEl = container.ownerDocument?.activeElement ?? globalThis.document?.activeElement;
    const idx = tabs.indexOf(activeEl);
    if (idx < 0) return;
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx < 0) return;
    event.preventDefault();
    const next = tabs[nextIdx];
    for (const tab of tabs) tab.tabIndex = tab === next ? 0 : -1;
    next.focus?.();
    next.click?.();
  });
}

export function bindDisclosure(details) {
  if (!details || details.dataset?.rsDisclosureBound === "1") return;
  const summary = details.querySelector?.(":scope > summary") ?? details.querySelector?.("summary");
  if (!summary) return;
  if (details.dataset) {
    details.dataset.rsDisclosureBound = "1";
    details.dataset.slot = "disclosure";
    details.dataset.state = details.open ? "open" : "closed";
  }
  if (summary.dataset) summary.dataset.slot = "disclosure-trigger";
  summary.setAttribute?.("aria-expanded", String(Boolean(details.open)));

  details.addEventListener?.("toggle", () => {
    const isOpen = Boolean(details.open);
    summary.setAttribute?.("aria-expanded", String(isOpen));
    if (details.dataset) details.dataset.state = isOpen ? "open" : "closed";
  });

  details.addEventListener?.("keydown", (event) => {
    if (event.key === "Escape" && details.open) {
      event.preventDefault();
      event.stopPropagation?.();
      details.open = false;
      details.removeAttribute?.("open");
      summary.setAttribute?.("aria-expanded", "false");
      if (details.dataset) details.dataset.state = "closed";
      summary.focus?.({ preventScroll: true });
    }
  });
}

export function bindDropdownMenu(details, doc = globalThis.document) {
  if (!details || details.dataset?.rsMenuBound === "1") return;
  const summary = details.querySelector?.(":scope > summary") ?? details.querySelector?.("summary");
  const panel = details.querySelector?.(":scope > [role='menu'], :scope > :not(summary)");
  if (!summary || !panel) return;

  if (details.dataset) {
    details.dataset.rsMenuBound = "1";
    details.dataset.slot = "menu";
    details.dataset.state = details.open ? "open" : "closed";
  }
  if (summary.dataset) summary.dataset.slot = "menu-trigger";
  summary.setAttribute?.("aria-haspopup", "menu");
  summary.setAttribute?.("aria-expanded", String(Boolean(details.open)));
  if (panel.dataset) panel.dataset.slot = "menu-content";
  panel.setAttribute?.("role", "menu");

  const getItems = () =>
    [...(panel.querySelectorAll?.("button, a[href]") || [])].filter((el) => !el.hidden && !el.disabled);

  for (const item of panel.querySelectorAll?.("button, a[href]") || []) {
    item.setAttribute?.("role", "menuitem");
    if (item.dataset) item.dataset.slot = "menu-item";
  }

  const closeMenu = (restoreFocus) => {
    if (!details.open) return;
    details.open = false;
    details.removeAttribute?.("open");
    summary.setAttribute?.("aria-expanded", "false");
    if (details.dataset) details.dataset.state = "closed";
    if (restoreFocus && summary.isConnected !== false) {
      summary.focus?.({ preventScroll: true });
    }
  };

  details.addEventListener?.("toggle", () => {
    const isOpen = Boolean(details.open);
    summary.setAttribute?.("aria-expanded", String(isOpen));
    if (details.dataset) details.dataset.state = isOpen ? "open" : "closed";
    if (isOpen) getItems()[0]?.focus?.({ preventScroll: true });
  });

  details.addEventListener?.("click", (e) => {
    if (e.target?.closest?.("button, a[href]")) closeMenu(true);
  });

  details.addEventListener?.("keydown", (event) => {
    if (!details.open) {
      if (event.key === "ArrowDown" && event.target === summary) {
        event.preventDefault();
        details.open = true;
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation?.();
      closeMenu(true);
      return;
    }
    const items = getItems();
    if (!items.length) return;
    const activeEl = doc?.activeElement;
    const idx = items.indexOf(activeEl);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(idx + 1 + items.length) % items.length].focus?.();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus?.();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0].focus?.();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1].focus?.();
    }
  });

  doc?.addEventListener?.("pointerdown", (e) => {
    if (details.open && !details.contains?.(e.target)) closeMenu(false);
  });
}

export function showTopLayerToast(el, message, durationOrOptions = 2600) {
  if (!el) return;
  const opts =
    typeof durationOrOptions === "number"
      ? { durationMs: durationOrOptions }
      : durationOrOptions || {};
  const hasUndo = typeof opts.onUndo === "function";
  const durationMs = Math.max(1200, opts.durationMs ?? (hasUndo ? 5000 : 2600));
  if (!el.getAttribute?.("popover")) el.setAttribute?.("popover", "manual");
  el.setAttribute?.("role", "status");
  el.setAttribute?.("aria-live", "polite");
  if (el.dataset) {
    el.dataset.slot = "toast";
    el.dataset.open = "true";
    el.dataset.state = "open";
  }
  const closeToast = () => {
    if (el._rsToastTimer) {
      clearTimeout(el._rsToastTimer);
      el._rsToastTimer = null;
    }
    if (el.dataset) {
      el.dataset.open = "false";
      el.dataset.state = "closed";
    }
    try {
      el.hidePopover?.();
    } catch {}
  };
  const scheduleClose = (ms) => {
    if (el._rsToastTimer) clearTimeout(el._rsToastTimer);
    el._rsToastTimer = setTimeout(closeToast, ms);
  };
  if (!el._rsToastPauseBound && typeof el.addEventListener === "function") {
    el._rsToastPauseBound = true;
    el.addEventListener("mouseenter", () => {
      if (el._rsToastTimer) {
        clearTimeout(el._rsToastTimer);
        el._rsToastTimer = null;
      }
    });
    el.addEventListener("focusin", () => {
      if (el._rsToastTimer) {
        clearTimeout(el._rsToastTimer);
        el._rsToastTimer = null;
      }
    });
    el.addEventListener("mouseleave", () => {
      if (el.dataset?.open === "true") scheduleClose(Math.min(2000, durationMs));
    });
    el.addEventListener("focusout", () => {
      if (el.dataset?.open === "true") scheduleClose(Math.min(2000, durationMs));
    });
  }
  if (hasUndo && typeof el.ownerDocument?.createElement === "function") {
    el.textContent = "";
    const msgSpan = el.ownerDocument.createElement("span");
    msgSpan.textContent = String(message);
    const undoBtn = el.ownerDocument.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "rs-toast-undo";
    undoBtn.textContent = opts.undoLabel || "Undo";
    undoBtn.addEventListener("click", (ev) => {
      ev.stopPropagation?.();
      closeToast();
      opts.onUndo();
    });
    el.append?.(msgSpan, undoBtn);
  } else {
    el.textContent = String(message);
  }
  try {
    if (!el.matches?.(":popover-open")) el.showPopover?.();
  } catch {
    /* Fall back gracefully when Popover API is unavailable */
  }
  scheduleClose(durationMs);
}
