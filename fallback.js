(function () {
  "use strict";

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

  // Shared exclusion selector so collectTargets, the root-level closest() check and TreeWalker matches() stay in sync.
  // Using closest() catches nested elements (e.g. syntax-highlighting <span>s inside <pre><code>).
  const EXCLUDED_SELECTOR =
    '[contenteditable="true"], [role="textbox"], textarea, input, script, style, code, pre, ' +
    'select, option, optgroup, button, [role="button"], [role="menuitem"], [role="tab"], ' +
    '[role="option"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], ' +
    '[contenteditable=""], [contenteditable="plaintext-only"], [role="searchbox"], ' +
    'noscript, svg, iframe, canvas, [role="menu"], [role="listbox"], [role="tooltip"]';

  const EMOJI_REGEX =
    /(?:[#*0-9]\uFE0F?\u20E3|[©®\u2122]\uFE0F|[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F}|(?![©®\u2122])\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?)(?:\uFE0F|\u200D(?:(?![©®\u2122])\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?|[\u{1F1E6}-\u{1F1FF}]{2}))*/gu;

  // Non-global copy: .test() never changes lastIndex, so no manual resets are needed
  const EMOJI_TEST = new RegExp(EMOJI_REGEX.source, "u");

  // Stylesheet & Resource Setup
  const FIRST_EMOJI_FONT_REGEX = /^\s*["']?(?:Twemoji Prepend|Segoe UI Emoji|Noto Color Emoji|Apple Color Emoji)["']?\s*(?:,|$)/i;
  const EMOJI_FONTS_REGEX = /Segoe UI Emoji|Noto Color Emoji|Apple Color Emoji/i;
  const SERIF_FAMILY_REGEX = /(?:^|,)\s*(?:sans-)?serif\s*(?:,|$)/i;

  function injectCSS() {
    if (!document.styleSheets) return;

    // Walks top-level accessible style rules across active stylesheets
    const styleRules = [];

    for (const sheet of document.styleSheets) {
      if (!sheet.ownerNode?.isConnected || sheet.disabled) continue;
      try {
        for (const rule of sheet.cssRules) {
          if (rule instanceof CSSStyleRule) {
            styleRules.push(rule);
          }
        }
      } catch {
        // Cross-origin stylesheet; handled by the element-level fallback
      }
    }
    if (styleRules.length === 0) return;

    // Extracts { name, fallback } for top-level var(...) calls without breaking on nested parens
    function extractVarCalls(value) {
      const calls = [];
      const varStart = /var\(/gi;
      let match;

      while ((match = varStart.exec(value)) !== null) {
        const idx = match.index;

        // Ensure "var(" is not part of a larger identifier like "--my-var(" or "foo-var("
        if (idx > 0 && /[\w-]/.test(value[idx - 1])) {
          continue;
        }

        let depth = 1;
        let i = idx + 4;
        let commaIdx = -1;

        while (i < value.length && depth > 0) {
          const ch = value[i];
          if (ch === "(") {
            depth++;
          } else if (ch === ")") {
            depth--;
          } else if (ch === "," && depth === 1 && commaIdx === -1) {
            commaIdx = i;
          }
          i++;
        }

        if (depth === 0) {
          const innerStart = idx + 4;
          const innerEnd = i - 1;
          const name = (
            commaIdx === -1
              ? value.slice(innerStart, innerEnd)
              : value.slice(innerStart, commaIdx)
          ).trim();
          const fallback =
            commaIdx === -1 ? "" : value.slice(commaIdx + 1, innerEnd).trim();

          if (name.startsWith("--")) {
            calls.push({ name, fallback });
          }
        }

        varStart.lastIndex = i;
      }

      return calls;
    }

    // Maps custom property name -> true only if every observed definition is serif or sans-serif.
    // `?? true` starts a newly encountered variable as eligible until an ineligible
    // definition disproves it, preventing false positives when e.g. :root sets
    // a matching family and .code sets monospace.
    const varIsSerifFamily = new Map();

    // Pass 1: Collect custom property definitions
    for (const rule of styleRules) {
      const style = rule.style;
      if (!style.cssText.includes("--")) continue;

      for (let i = 0; i < style.length; i++) {
        const prop = style[i];
        if (!prop.startsWith("--")) continue;

        const val = style.getPropertyValue(prop).trim();
        const isSerifFamily =
          SERIF_FAMILY_REGEX.test(val) && !EMOJI_FONTS_REGEX.test(val);
        varIsSerifFamily.set(prop, (varIsSerifFamily.get(prop) ?? true) && isSerifFamily);
      }
    }

    // Checks whether a font-family declaration directly includes serif or sans-serif
    // or references a matching custom property (including nested var() fallbacks).
    function matchesSerifFamilyOrVar(fontValue) {
      const MAX_VAR_STEPS = 64;
      const visited = new Set();
      const stack = [fontValue];
      let steps = 0;

      while (stack.length > 0 && steps++ < MAX_VAR_STEPS) {
        const current = stack.pop();
        if (SERIF_FAMILY_REGEX.test(current)) return true;
        if (!/var\(/i.test(current)) continue;

        for (const { name, fallback } of extractVarCalls(current)) {
          // Guard against circular custom property fallbacks
          if (visited.has(name)) continue;
          visited.add(name);

          if (varIsSerifFamily.get(name) === true) return true;
          if (fallback && !EMOJI_FONTS_REGEX.test(fallback)) {
            stack.push(fallback);
          }
        }
      }
      return false;
    }

    // Pass 2: Append fallback to matching font-family rules
    let modified = false;

    for (const rule of styleRules) {
      const style = rule.style;
      const currentFont = style.getPropertyValue("font-family");

      if (
        currentFont &&
        !EMOJI_FONTS_REGEX.test(currentFont) &&
        matchesSerifFamilyOrVar(currentFont)
      ) {
        try {
          style.setProperty(
            "font-family",
            `"Twemoji Prepend", ${currentFont}, "Segoe UI Emoji"`,
            style.getPropertyPriority("font-family")
          );
          modified = true;
        } catch {
          // Read-only or locked rule; skip and continue walking the sheet
        }
      }
    }

    // Force Blink to invalidate cached FontDescription when new fallbacks are applied.
    if (modified) {
      // Run synchronously so we either catch active font loads or attach the
      // late-loading listener immediately.
      scheduleFontRefresh();
    }
  }

  // WeakSet on purpose: entries are released when elements are removed from the
  // DOM, and each element is evaluated only once, so processed elements are not
  // rechecked if their styles change later.
  const processedElements = new WeakSet();

  // Reusable predicate across parseNode, collectTargets, and TreeWalker
  function isSkippedElement(el, checkAncestors = false) {
    if (processedElements.has(el) || el.isContentEditable) return true;
    // closest() matches the element and its ancestors, covering nested nodes in excluded blocks
    const selectorCheck = checkAncestors ? el.closest : el.matches;
    return Boolean(selectorCheck?.call(el, EXCLUDED_SELECTOR));
  }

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

    const currentFont = view.getComputedStyle(element)?.fontFamily;
    if (!currentFont) return null;

    // Add Twemoji at the start if missing, and append fallback if no emoji font is present
    const prefix = !FIRST_EMOJI_FONT_REGEX.test(currentFont) ? '"Twemoji Prepend", ' : "";
    const suffix = !EMOJI_FONTS_REGEX.test(currentFont) ? ', "Segoe UI Emoji"' : "";
    if (!prefix && !suffix) return null;

    return [element, (prefix + currentFont + suffix)];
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

  /**
   * Work around a Chromium/Blink font fallback cache bug on initial page load.
   *
   * When an inline "Segoe UI Emoji" fallback is appended while web fonts
   * (@font-face) are still loading, or when a late stylesheet triggers a new
   * font load right after the first paint, Blink can keep a stale glyph/system-fallback
   * entry cached for the first emoji even after the web font finishes loading.
   *
   * Once `document.fonts.ready` resolves, temporarily toggling `fontKerning`
   * on the root element and reading its computed value forces Blink to rebuild
   * its `FontDescription` and re-evaluate the fallback stack.
   */
  let fontRefreshQueued = false;
  let cancelFontRefresh = null;

  function scheduleFontRefresh() {
    if (fontRefreshQueued || !isContextValid() || typeof document.fonts?.ready?.then !== "function") {
      return;
    }
    /**
     * Only schedule a root `fontKerning` flush while fonts are actively loading.
     * Toggling root `fontKerning` forces a full-document style recalculation.
     * Once `document.fonts.status === "loaded"`, Blink's fallback stack is settled.
     *
     * Attach a single one-time `"loading"` listener and keep `fontRefreshQueued`
     * latched to `true` so later SPA navigations and DOM bursts (such as channel
     * switches or message insertions) skip the flush permanently.
     */
    fontRefreshQueued = true;

    function runFontRefresh() {
      let aborted = false;
      cancelFontRefresh = () => {
        aborted = true;
        cancelFontRefresh = null;
        fontRefreshQueued = false;
      };
      if (!isContextValid()) return;

      document.fonts.ready.then(() => requestAnimationFrame(() => {
        if (aborted || !isContextValid() || !document.defaultView) return;
        cancelFontRefresh = null;

        const root = document.body || document.documentElement;
        if (!root?.style || !root.isConnected) return;

        const prev = root.style.fontKerning;
        const computed = document.defaultView.getComputedStyle(root)?.fontKerning || prev;
        root.style.fontKerning = computed === "normal" ? "auto" : "normal";
        void document.defaultView.getComputedStyle(root)?.fontKerning;
        root.style.fontKerning = prev;
      }));
    }

    if (document.fonts.status === "loaded") {
      // Defer the flush until a late `@font-face` starts loading, and allow pause()
      // to remove this listener and reset the latch if the page freezes first
      document.fonts.addEventListener("loading", runFontRefresh, { once: true });
      cancelFontRefresh = () => {
        document.fonts?.removeEventListener("loading", runFontRefresh);
        cancelFontRefresh = null;
        fontRefreshQueued = false;
      };
    } else {
      // Fonts are actively loading; flush once document.fonts.ready resolves
      runFontRefresh();
    }
  }

  // DOM Traversal & Batching
  function parseNode(rootNode) {
    if (!rootNode?.isConnected || !isContextValid()) return;

    // TreeWalker only traverses descendants, so normalize a direct Text node
    // to its parent Element (skipping non-Element containers like ShadowRoot).
    if (rootNode.nodeType === Node.TEXT_NODE) {
      rootNode = rootNode.parentElement;
      if (!rootNode) return;
    }

    // Fast-path skip if the mutation root was already processed or is inside an
    // editable field or excluded element (such as <code> or <pre>).
    if (
      rootNode.nodeType === Node.ELEMENT_NODE &&
      isSkippedElement(rootNode, true)
    ) {
      return;
    }

    // Skip subtrees with no emoji before building the TreeWalker
    if (
      rootNode !== document.documentElement &&
      rootNode !== document.body &&
      rootNode.childElementCount <= 2 &&
      !EMOJI_TEST.test(rootNode.textContent || "")
    ) {
      return;
    }

    // Prune excluded subtrees and collect stylable text nodes containing emoji
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          /*
           * Skip already-processed elements, editable fields, and excluded tags
           * (such as <code>, <pre>, or form controls) via matches().
           *
           * Returning FILTER_REJECT on an element prunes its entire descendant
           * subtree, so nested children don't need to be checked individually.
           */
          return isSkippedElement(node)
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_SKIP;
        }
        const parent = node.parentElement;
        const isStylable = typeof parent?.style?.setProperty === "function";

        return isStylable && EMOJI_TEST.test(node.nodeValue)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });

    // Pass 1: DOM read-only ("dry run" to find elements that need the fallback)
    const updates = [];

    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (typeof parent?.style?.setProperty !== "function") continue;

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
      if (!fontRefreshQueued) {
        // Check synchronously while web fonts are still in flight so we don't miss
        // fast font loads before status becomes "loaded" and skips the flush.
        scheduleFontRefresh();
      }
    }
  }

  // Collect connected elements (or parent elements of text nodes) from childList
  // mutations and pass them to the queue callback.
  function collectTargets(records, addTarget) {
    for (const record of records) {
      if (record.type !== "childList") continue;

      for (const node of record.addedNodes) {
        if (!node.isConnected) continue;

        if (node.nodeType === Node.ELEMENT_NODE) {
          /*
           * Skip already-processed elements, editable fields, and excluded tags
           * (such as <code>, <pre>, or form controls) via matches().
           */
          if (isSkippedElement(node)) continue;
          addTarget(node);
        } else if (
          node.nodeType === Node.TEXT_NODE &&
          node.parentElement?.isConnected &&
          !isSkippedElement(node.parentElement)
        ) {
          addTarget(node.parentElement);
        }
      }
    }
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

  // Observer & Page Lifecycle
  function start() {
    if (!isContextValid()) return;

    const root = document.body || document.documentElement;
    if (!root?.style || !document.defaultView) return;
    injectCSS();

    // Store WeakRefs so detached nodes aren't kept alive while background flushes are throttled
    let domQueue = new Set();
    let queuedRefs = new WeakSet();

    function enqueueTarget(node) {
      if (!queuedRefs.has(node)) {
        queuedRefs.add(node);
        domQueue.add(new WeakRef(node));
      }
    }

    // Holds the active canceller and acts as the scheduled lock
    let cancelFlush = null;

    function stopFlush() {
      cancelFlush?.();
      cancelFlush = null;
    }

    function scheduleFlush() {
      if (cancelFlush || domQueue.size === 0) return;

      // Batches DOM changes with a timer before aligning visible work with rAF.
      // 32ms (~2 frames at 60Hz) coalesces rapid bursts with minimal visual delay;
      // background tabs use a longer delay to reduce work, and skip rAF while hidden.
      const delay = document.hidden ? 120 : 32;
      let rafId = 0;

      const timerId = setTimeout(() => {
        // Re-check visibility when the timer fires: if the tab moved to the
        // background mid-wait, flush immediately because rAF is paused while hidden
        if (document.hidden) {
          flushQueue();
          return;
        }
        rafId = requestAnimationFrame(flushQueue);
      }, delay);

      // Cancel both stages since either the timer or the follow-up rAF may be active
      cancelFlush = () => {
        clearTimeout(timerId);
        if (rafId) cancelAnimationFrame(rafId);
      };
    }

    function flushQueue() {
      cancelFlush = null;
      if (!isContextValid()) return teardown();

      if (domQueue.size === 0) return;
      const batch = domQueue;
      domQueue = new Set();
      queuedRefs = new WeakSet();

      // Unwrap live nodes; entries already collected by GC return undefined
      const liveTargets = new Set();
      for (const ref of batch) {
        const node = ref.deref();
        if (node?.isConnected) {
          liveTargets.add(node);
        }
      }
      processTargets(liveTargets);
    }

    const observer = new MutationObserver((records) => {
      if (!isContextValid()) return teardown();

      collectTargets(records, enqueueTarget);
      if (domQueue.size > 0) scheduleFlush();
    });

    function observe() {
      if (!isContextValid()) return teardown();
      observer.observe(root, { childList: true, subtree: true });
      parseNode(root);
    }

    // Suspend work on navigation/bfcache freeze without stripping pageshow recovery
    function pause() {
      observer.disconnect();
      stopFlush();
      cancelFontRefresh?.();
      domQueue.clear();
      queuedRefs = new WeakSet();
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
