(function () {
  "use strict";

  const EMOJI_FONTS_REGEX = /Segoe UI Emoji|Noto Color Emoji|Apple Color Emoji/i;

  // WeakSet on purpose: entries are released when elements are removed from the
  // DOM, and each element is evaluated only once, so processed elements are not
  // rechecked if their styles change later.
  const processedElements = new WeakSet();

  /**
   * Pass 1: DOM read-only ("dry run" to find elements that need the fallback)
   *
   * Records each element as visited and computes its new font-family without
   * mutating the DOM. Writes happen later in applyTwemojiFallback.
   */
  function getFontUpdate(element) {
    if (!element || processedElements.has(element)) return null;
    processedElements.add(element);

    const view = element.ownerDocument?.defaultView;
    if (!view) return null;

    // Only append if it isn't already using one of the overridden emoji fonts
    const currentFont = view.getComputedStyle(element)?.fontFamily;
    if (!currentFont || EMOJI_FONTS_REGEX.test(currentFont)) return null;

    return [element, `${currentFont}, "Segoe UI Emoji"`];
  }

  /**
   * Pass 2: Write-only
   *
   * Applied as an inline style so the fallback takes precedence over page
   * stylesheets. Each element is updated once; later font changes are not
   * reconsidered.
   */
  function applyTwemojiFallback(element, nextFont) {
    if (element.isConnected) {
      element.style.setProperty("font-family", nextFont);
    }
  }

  // Cross-browser extension API & context lifecycle guard
  const runtimeApi =
    (typeof browser !== "undefined" &&
      browser?.runtime?.getURL &&
      browser.runtime) ||
    (typeof chrome !== "undefined" &&
      chrome?.runtime?.getURL &&
      chrome.runtime) ||
    null;

  function isContextValid() {
    try {
      return Boolean(runtimeApi?.id);
    } catch {
      return false;
    }
  }

  const EMOJI_REGEX =
    /(?:[#*0-9]\uFE0F?\u20E3|[©®\u2122]\uFE0F|[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F}|(?![©®\u2122])\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?)(?:\uFE0F|\u200D(?:(?![©®\u2122])\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?|[\u{1F1E6}-\u{1F1FF}]{2}))*/gu;

  // Non-global copy: .test() never changes lastIndex, so no manual resets are needed
  const EMOJI_TEST = new RegExp(EMOJI_REGEX.source, "u");

  // Shared exclusion selector so the TreeWalker filter and root-level skip stay in sync.
  // Using closest() catches nested elements (e.g. syntax-highlighting <span>s inside <pre><code>).
  const EXCLUDED_SELECTOR =
    '[contenteditable="true"], [role="textbox"], textarea, input, script, style, code, pre, ' +
    'select, option, optgroup, button, [role="button"], [role="menuitem"], [role="tab"], ' +
    '[role="option"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], ' +
    '[contenteditable=""], [contenteditable="plaintext-only"], [role="searchbox"], ' +
    'noscript, svg, iframe, canvas, [role="menu"], [role="listbox"], [role="tooltip"]';

  /**
   * Work around a Chromium/Blink font fallback cache bug on initial page load.
   *
   * When an inline "Segoe UI Emoji" fallback is appended while web fonts
   * (@font-face) are still loading, or when a late stylesheet triggers a new
   * font load right after the first paint, Blink can keep a stale glyph/system-fallback
   * entry cached for the first emoji even after the web font finishes loading.
   *
   * Once `document.fonts.ready` resolves, temporarily toggling `fontVariantEmoji`
   * on the root element and reading its computed value forces Blink to rebuild
   * its `FontDescription` and re-evaluate the fallback stack.
   */
  let pendingFontRefresh = false;
  let fontRefreshQueued = false;
  let fontRefreshTimeoutId = 0;

  function cancelFontRefresh() {
    clearTimeout(fontRefreshTimeoutId);
    fontRefreshQueued = false;
    fontRefreshTimeoutId = 0;
    document.fonts?.removeEventListener("loading", scheduleFontRefresh);
  }

  function scheduleFontRefresh() {
    if (pendingFontRefresh || typeof document.fonts?.ready?.then !== "function") return;
    /**
     * Only schedule a root fontVariantEmoji flush while fonts are actively loading.
     * Toggling root fontVariantEmoji forces a full-document style recalculation.
     * Once `document.fonts.status === "loaded"`, Blink's fallback stack is settled.
     *
     * Attach a single one-time `"loading"` listener and keep `fontRefreshQueued`
     * latched to `true` so later SPA navigations and DOM bursts (such as channel
     * switches or message insertions) skip the flush permanently.
     */
    if (document.fonts.status === "loaded") {
      if (!fontRefreshQueued) {
        fontRefreshQueued = true;
        document.fonts.addEventListener("loading", scheduleFontRefresh, { once: true });
      }
      return;
    }
    // Mark as in-flight and queued to block repeat timers after fonts settle
    pendingFontRefresh = fontRefreshQueued = true;

    document.fonts.ready.then(() => {
      pendingFontRefresh = false;

      if (!isContextValid() || !document.defaultView) return;
      const root = document.documentElement;
      if (!root?.style || !root.isConnected) return;

      const prev = root.style.fontVariantEmoji;
      root.style.fontVariantEmoji = prev === "emoji" ? "unicode" : "emoji";
      void document.defaultView.getComputedStyle(root)?.fontVariantEmoji;
      root.style.fontVariantEmoji = prev;
    });
  }

  function parseNode(rootNode) {
    if (!rootNode?.isConnected || !isContextValid()) return;

    // TreeWalker only traverses descendants, so normalize a direct Text node
    // to its parent element so it isn't skipped.
    if (rootNode.nodeType === Node.TEXT_NODE) {
      rootNode = rootNode.parentNode;
      if (!rootNode) return;
    }

    // Fast-path skip if the mutation root itself is already inside an
    // editable field or excluded element (such as <code> or <pre>).
    if (
      rootNode.nodeType === Node.ELEMENT_NODE &&
      (rootNode.isContentEditable ||
        (rootNode.closest && rootNode.closest(EXCLUDED_SELECTOR)))
    ) {
      return;
    }

    // Skip subtrees with no emoji before building the TreeWalker
    if (
      rootNode !== document.documentElement &&
      rootNode !== document.body &&
      !EMOJI_TEST.test(rootNode.textContent || "")
    ) {
      return;
    }

    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;

        // Skip elements we've already processed
        if (processedElements.has(parent)) {
          return NodeFilter.FILTER_REJECT;
        }

        // closest() checks the parent itself as well as its ancestors, so this
        // covers script/style/textarea/input, editable areas, and any code/pre
        // block, including nested elements inside them.
        if (
          parent.isContentEditable ||
          (parent.closest && parent.closest(EXCLUDED_SELECTOR))
        ) {
          return NodeFilter.FILTER_REJECT;
        }

        return EMOJI_TEST.test(node.nodeValue)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });

    // Pass 1: DOM read-only ("dry run" to find elements that need the fallback)
    const updates = [];

    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (!parent?.style) continue;

      // getFontUpdate adds `parent` to `processedElements`,
      // so duplicate text nodes in the same parent return null automatically.
      const update = getFontUpdate(parent);
      if (update) updates.push(update);
    }

    // Pass 2: Write-only
    if (updates.length > 0) {
      for (const [el, nextFont] of updates) {
        applyTwemojiFallback(el, nextFont);
      }

      // Force Blink to invalidate cached FontDescription when new fallbacks are applied.
      if (!fontRefreshQueued && typeof document.fonts?.ready?.then === "function") {
        clearTimeout(fontRefreshTimeoutId);

        // Scheduled at 0ms so it runs on the next task while web fonts are still in flight;
        // longer delays risk fonts finishing first (status === "loaded") and skipping the flush.
        fontRefreshTimeoutId = setTimeout(scheduleFontRefresh, 0);
      }
    }
  }

  function collectTargets(records, targetSet = new Set()) {
    for (const record of records) {
      if (record.type !== "childList") continue;

      for (const node of record.addedNodes) {
        if (!node.isConnected) continue;

        if (node.nodeType === Node.ELEMENT_NODE) {
          targetSet.add(node);
        } else if (
          node.nodeType === Node.TEXT_NODE &&
          node.parentNode?.isConnected
        ) {
          targetSet.add(node.parentNode);
        }
      }
    }
    return targetSet;
  }

  // Prune targets already covered by an ancestor target in the same batch,
  // and filter out nodes detached before the flush ran.
  function processTargets(targets) {
    if (targets.size === 0) return;

    for (const node of targets) {
      if (!node.isConnected) continue;

      let ancestor = node.parentNode;
      let covered = false;
      while (ancestor) {
        if (targets.has(ancestor)) {
          covered = true;
          break;
        }
        ancestor = ancestor.parentNode;
      }
      if (!covered) {
        parseNode(node);
      }
    }
  }

  function start() {
    if (!isContextValid()) return;

    const root = document.body || document.documentElement;
    if (!root?.style || !document.defaultView) return;

    let domQueue = new Set();
    // Holds the active canceller and acts as the scheduled lock
    let cancelFlush = null;

    function stopFlush() {
      cancelFlush?.();
      cancelFlush = null;
    }

    function scheduleFlush() {
      if (cancelFlush || domQueue.size === 0) return;

      // Batches DOM changes with a timer instead of requestAnimationFrame.
      // 32ms (~2 frames at 60Hz) coalesces rapid bursts without visible emoji flash;
      // background tabs use a longer delay to reduce work while hidden.
      const delay = document.hidden ? 120 : 32;
      const id = setTimeout(flushQueue, delay);
      cancelFlush = () => clearTimeout(id);
    }

    function flushQueue() {
      cancelFlush = null;
      if (!isContextValid()) return teardown();

      if (domQueue.size === 0) return;
      const batch = domQueue;
      domQueue = new Set();
      processTargets(batch);
    }

    const observer = new MutationObserver((records) => {
      if (!isContextValid()) return teardown();

      collectTargets(records, domQueue);
      if (domQueue.size > 0) scheduleFlush();
    });

    function observe() {
      if (!isContextValid()) return teardown();
      observer.observe(root, { childList: true, subtree: true });
      parseNode(root);
    }

    // Suspend work on navigation/bfcache freeze without stripping pageshow recovery
    function pause() {
      stopFlush();
      domQueue.clear();
      observer.disconnect();
      cancelFontRefresh();
    }

    // Permanent shutdown when the extension context is invalidated
    function teardown() {
      pause();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", onPageShow);
    }

    // Switch pending flushes on tab focus/blur
    function onVisibility() {
      stopFlush();
      if (domQueue.size > 0) scheduleFlush();
    }

    // Resume observation when restored from bfcache
    function onPageShow(event) {
      if (event.persisted) observe();
    }

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", onPageShow);

    observe();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
