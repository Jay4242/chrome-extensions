// Manual Tab Sleeper - background service worker (MV3)
// Uses native tab discarding: same state as Chrome Memory Saver.
// No timers, no whitelist, never touches autoDiscardable.
// Favicon marker: dim + Z badge applied via scripting before discard.
// Wake reloads the page, so the site restores its own favicon automatically.

const MAKE_INACTIVE_MENU_ID = "make-inactive";

function createMakeInactiveMenu(contexts) {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.create({
      id: MAKE_INACTIVE_MENU_ID,
      title: "Make inactive",
      contexts
    }, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  createMakeInactiveMenu(["tab", "page"])
    // Older Chrome versions do not accept the tab-strip context.
    .catch(() => createMakeInactiveMenu(["page"]))
    .catch((e) => console.warn("Make inactive menu setup failed", e));
  updateBadge().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge().catch(() => {});
});

// Badge = our own indicator: number of inactive (discarded) tabs.
// Chrome cannot let extensions recolor individual tabs in the strip,
// so this + the native "Inactive tabs appearance" setting are the two cues.
async function updateBadge() {
  try {
    const discarded = await chrome.tabs.query({ discarded: true });
    const count = discarded.length;
    await chrome.action.setBadgeBackgroundColor({ color: "#5F6368" });
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
    await chrome.action.setTitle({
      title:
        count > 0
          ? `${count} inactive tab${count === 1 ? "" : "s"} (click to sleep others)`
          : "Make all other tabs inactive"
    });
  } catch (_) {
    // ignore - tabs query may fail during startup
  }
}

chrome.tabs.onUpdated.addListener(() => {
  updateBadge().catch(() => {});
});
chrome.tabs.onRemoved.addListener(() => {
  updateBadge().catch(() => {});
});
chrome.tabs.onCreated.addListener(() => {
  updateBadge().catch(() => {});
});

// Refresh count whenever the worker wakes up (badge persists, tabs may have changed).
updateBadge().catch(() => {});

// --- Favicon marker (injected into page, must stay self-contained) ---
// No chrome.* APIs in here - serialized by scripting.executeScript.
// NOTE: sync + generic on purpose: at 16px tab size a preserved favicon
// dimmed slightly is invisible. A high-contrast dark + big Z always reads.
// No Image loading -> no CORS/taint waits, commits instantly before discard.
function injectInactiveFavicon() {
  try {
    const SIZE = 64;
    try {
      const origLinks = Array.from(
        document.querySelectorAll('link[rel*="icon"]')
      ).map((l) => ({
        rel: l.getAttribute("rel"),
        href: l.href,
        type: l.getAttribute("type")
      }));
      try {
        document.documentElement.setAttribute(
          "data-orig-favicon",
          JSON.stringify(origLinks)
        );
      } catch (_) {}
    } catch (_) {}

    const c = document.createElement("canvas");
    c.width = SIZE;
    c.height = SIZE;
    const x = c.getContext("2d");
    // Dark slate base - reads as "off" even at 16px.
    x.fillStyle = "#37474F";
    x.fillRect(0, 0, SIZE, SIZE);
    // Subtle moon circle for shape.
    x.fillStyle = "#90A4AE";
    x.beginPath();
    x.arc(24, 24, 16, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "#37474F";
    x.beginPath();
    x.arc(30, 20, 13, 0, Math.PI * 2);
    x.fill();
    // Big Z badge bottom-right with white border.
    x.beginPath();
    x.arc(44, 44, 22, 0, Math.PI * 2);
    x.fillStyle = "#102027";
    x.fill();
    x.lineWidth = 4;
    x.strokeStyle = "#fff";
    x.stroke();
    x.font = "bold 30px sans-serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillStyle = "#fff";
    x.fillText("Z", 44, 45);
    let dataUrl = null;
    try {
      dataUrl = c.toDataURL("image/png");
    } catch (_) {
      return { marked: false };
    }
    if (!dataUrl) return { marked: false };

    document.querySelectorAll('link[rel*="icon"]').forEach((l) => l.remove());
    const head = document.head || document.documentElement;
    const l1 = document.createElement("link");
    l1.setAttribute("rel", "icon");
    l1.setAttribute("type", "image/png");
    l1.href = dataUrl;
    const l2 = document.createElement("link");
    l2.setAttribute("rel", "shortcut icon");
    l2.setAttribute("type", "image/png");
    l2.href = dataUrl;
    head.appendChild(l1);
    head.appendChild(l2);
    return { marked: true };
  } catch (e) {
    return {
      marked: false,
      error: String((e && e.message) || e)
    };
  }
}

function injectRestoreFavicon() {
  try {
    const raw = document.documentElement.getAttribute("data-orig-favicon");
    if (!raw) return { restored: false };
    let orig = [];
    try {
      orig = JSON.parse(raw);
    } catch (_) {
      return { restored: false };
    }
    document.querySelectorAll('link[rel*="icon"]').forEach((l) => l.remove());
    const head = document.head || document.documentElement;
    for (const o of orig) {
      const l = document.createElement("link");
      l.setAttribute("rel", o.rel || "icon");
      if (o.type) l.setAttribute("type", o.type);
      l.href = o.href;
      head.appendChild(l);
    }
    document.documentElement.removeAttribute("data-orig-favicon");
    return { restored: true };
  } catch (_) {
    return { restored: false };
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function applyFaviconMarker(tabId) {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId },
      func: injectInactiveFavicon
    });
    const r = res && res[0] && res[0].result;
    const marked = !!(r && r.marked);
    if (!marked) {
      console.warn("favicon marker not applied", tabId, r);
      return false;
    }
    // Give Chrome time to commit the new favicon to tab.favIconUrl
    // before we discard - otherwise discard keeps the old icon.
    // Poll briefly for data: URL, then proceed regardless.
    for (let i = 0; i < 6; i++) {
      try {
        const t = await chrome.tabs.get(tabId);
        if (t.favIconUrl && t.favIconUrl.startsWith("data:")) return true;
      } catch (_) {}
      await sleep(100);
    }
    return true;
  } catch (e) {
    // chrome://, Web Store, PDFs, unloaded pages - proceed without marker
    console.warn("favicon marker inject failed", tabId, String((e && e.message) || e));
    return false;
  }
}

async function restoreFaviconMarker(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: injectRestoreFavicon
    });
  } catch (_) {}
}

function isSkippableUrl(url) {
  if (!url) return false;
  return (
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("devtools://") ||
    url.startsWith("about:") ||
    url.startsWith("edge://")
  );
}

async function discardTab(tab) {
  // Hardcoded safety only - no user whitelist.
  if (!tab || tab.id === undefined) return { status: "skipped", reason: "no-id" };
  if (tab.active) return { status: "skipped", reason: "active" };
  if (tab.discarded) return { status: "skipped", reason: "already-discarded" };
  if (tab.url && isSkippableUrl(tab.url)) {
    return { status: "skipped", reason: "non-discardable-url" };
  }
  // Frozen tabs cannot run the favicon script, but Chrome can still discard them.
  const marked = !tab.frozen && await applyFaviconMarker(tab.id);
  // Extra commit window - DOM link change -> tab.favIconUrl is async.
  if (marked) await sleep(250);
  try {
    await chrome.tabs.discard(tab.id);
    return { status: "discarded", marked };
  } catch (e) {
    // Most common: chrome:// pages, last tab, or already discarded.
    // Revert marker so we don't show a false inactive cue.
    if (marked) {
      restoreFaviconMarker(tab.id).catch(() => {});
    }
    return { status: "skipped", reason: String(e && e.message ? e.message : e) };
  }
}

async function sleepSingleActiveTab(activeTab) {
  // Special case: user explicitly asked to sleep the current active tab
  // (e.g. right-click page -> Make inactive). chrome.tabs.discard()
  // refuses the active tab, so switch to a neighbor first, then discard.
  const neighbors = await chrome.tabs.query({
    windowId: activeTab.windowId,
    active: false
  });
  if (neighbors.length === 0) {
    // Only tab in window - nothing to switch to.
    return { status: "skipped", reason: "only-tab" };
  }
  // Prefer the tab to the right, otherwise the closest to the left.
  neighbors.sort((a, b) => Math.abs(a.index - activeTab.index) - Math.abs(b.index - activeTab.index));
  const nextActive = neighbors[0];
  await chrome.tabs.update(nextActive.id, { active: true });
  const res = await discardTab({ ...activeTab, active: false });
  return res;
}

async function sleepFromSourceTab(sourceTab) {
  let windowId = sourceTab && sourceTab.windowId;
  let highlighted = [];

  if (windowId !== undefined) {
    highlighted = await chrome.tabs.query({ highlighted: true, windowId });
  } else {
    const wins = await chrome.tabs.query({ highlighted: true, lastFocusedWindow: true });
    highlighted = wins;
    if (highlighted.length > 0) windowId = highlighted[0].windowId;
  }

  const highlightedIds = new Set(highlighted.map((t) => t.id));
  let targets;

  if (sourceTab && sourceTab.id !== undefined && !highlightedIds.has(sourceTab.id)) {
    // User right-clicked a tab that is NOT part of the Ctrl-select group.
    // Honor the clicked tab, not the distant highlight.
    targets = [sourceTab];
  } else if (highlighted.length > 0) {
    targets = highlighted;
  } else if (sourceTab && sourceTab.id !== undefined) {
    targets = [sourceTab];
  } else {
    return;
  }

  if (targets.length === 1 && targets[0].active) {
    await sleepSingleActiveTab(targets[0]);
    return;
  }

  // Multi-select (or single background tab): sleep all except the active one.
  // Do NOT move the user's active tab in this case.
  const results = await Promise.allSettled(
    targets.map((t) => discardTab(t))
  );
  return results;
}

async function sleepAllExceptCurrent(sourceTab) {
  // Scope: current window only - least surprising, won't nuke other windows.
  let windowId = sourceTab && sourceTab.windowId;
  let currentTabId = sourceTab && sourceTab.id;
  if (windowId === undefined) {
    const [active] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true
    });
    if (!active) return { status: "skipped", reason: "no-active" };
    windowId = active.windowId;
    currentTabId = active.id;
  }
  const all = await chrome.tabs.query({ windowId });
  // Exclude current/active - discardTab also skips active as safety.
  const targets = all.filter((t) => t.id !== currentTabId && !t.active);
  if (targets.length === 0) return { status: "skipped", reason: "nothing-else" };
  const results = await Promise.allSettled(targets.map((t) => discardTab(t)));
  return results;
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MAKE_INACTIVE_MENU_ID || !tab) return;
  sleepFromSourceTab(tab)
    .catch((e) => console.warn("sleep failed", e))
    .finally(() => updateBadge().catch(() => {}));
});

// Toolbar button click = sleep all other tabs in current window.
chrome.action.onClicked.addListener((tab) => {
  sleepAllExceptCurrent(tab)
    .catch((e) => console.warn("sleep failed", e))
    .finally(() => updateBadge().catch(() => {}));
});

chrome.commands.onCommand.addListener((command, tab) => {
  const job =
    command === "sleep-other-tabs"
      ? sleepAllExceptCurrent(tab)
      : command === "sleep-selected-tabs"
        ? sleepFromSourceTab(tab)
        : null;
  if (!job) return;
  job
    .catch((e) => console.warn("sleep failed", e))
    .finally(() => updateBadge().catch(() => {}));
});
