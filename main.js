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

  function getResourceURL(path) {
    if (!isContextValid()) return null;
    try {
      return runtimeApi.getURL(path);
    } catch {
      return null;
    }
  }

  // Shared exclusion selector so collectTargets, the TreeWalker filter, root-level skip,
  // and async re-check in replaceEmojiInNode stay in sync. Using closest()
  // catches nested elements (e.g. syntax-highlighting <span>s inside <pre><code>).
  const EXCLUDED_SELECTOR =
    '[contenteditable="true"], [role="textbox"], textarea, input, script, style, code, pre, ' +
    'img.twemoji-img, select, option, optgroup, noscript, svg, iframe, canvas, ' +
    '[role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], ' +
    '[contenteditable=""], [contenteditable="plaintext-only"], [role="searchbox"]';

  const EMOJI_REGEX =
    /(?:[#*0-9]\uFE0F?\u20E3|[©®\u2122]\uFE0F|[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F}|(?![©®\u2122])\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?)(?:\uFE0F|\u200D(?:(?![©®\u2122])\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?|[\u{1F1E6}-\u{1F1FF}]{2}))*/gu;

  // Non-global copy: .test() never changes lastIndex, so no manual resets are needed
  const EMOJI_TEST = new RegExp(EMOJI_REGEX.source, "u");

  // Stylesheet & Resource Setup
  const STYLE_ID = "twemoji-local-replacer-style";

  function injectCSS() {
    if (document.getElementById(STYLE_ID)) return;

    const styleEl = document.createElement("style");
    styleEl.id = STYLE_ID;
    styleEl.textContent = `
            img.twemoji-img {
                width: 1.25em !important;
                height: 1.25em !important;
                max-width: 1.33em !important;
                max-height: 1.33em !important;
                margin: 0 0.05em !important;
                vertical-align: -0.2em !important;
                display: inline-block !important;
            }

            [role="tab"] img.twemoji-img,
            [role="dialog"] img.twemoji-img,
            [role="option"] img.twemoji-img,
            img.twemoji-img.twemoji-compact,
            [role="tablist"] img.twemoji-img,
            [role="listbox"] img.twemoji-img,
            [role="gridcell"] img.twemoji-img,
            [data-testid="HoverCard"] img.twemoji-img,
            [data-testid="sheetDialog"] img.twemoji-img,
            [data-testid="emojiPicker"] img.twemoji-img {
                width: 1.25em !important;
                height: 1.25em !important;
                max-width: 100% !important;
                max-height: 100% !important;
                margin: 0 0.05em !important;
                padding: 0 !important;
                vertical-align: middle !important;
                object-fit: contain !important;
                pointer-events: none !important;
                display: inline-block !important;
            }
        `;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  // Lazy emoji data loader. Fetches JSON chunks with two workers and merges
  // them into a null-prototype map, exposing EMOJI_MAP only once all succeed.
  let EMOJI_MAP = null;
  let emojiMapPromise = null;

  function ensureEmojiMap() {
    if (EMOJI_MAP) return Promise.resolve(EMOJI_MAP);
    if (!isContextValid()) {
      return Promise.reject(new Error("Extension context invalidated"));
    }

    if (!emojiMapPromise) {
      const merged = Object.create(null);
      const queue = [1, 2, 3, 4, 5, 6, 7, 8].map(
        (i) => `src/emoji_data_${i}.json`
      );
      const controller = new AbortController();
      let firstError = null;

      const worker = async () => {
        try {
          while (queue.length > 0 && !controller.signal.aborted) {
            const relPath = queue.shift();
            const url = getResourceURL(relPath);
            if (!url) {
              throw new Error(
                "Extension context invalidated while resolving URL"
              );
            }
            const res = await fetch(url, { signal: controller.signal });
            if (!res.ok) {
              throw new Error(`Failed to load ${url}: ${res.status}`);
            }
            const data = await res.json();
            if (!data || typeof data !== "object" || Array.isArray(data)) {
              throw new Error(`Invalid emoji payload in ${relPath}`);
            }
            Object.assign(merged, data);
            if (queue.length > 0) await new Promise((r) => setTimeout(r, 0));
          }
        } catch (err) {
          if (!firstError) firstError = err;
          controller.abort();
        }
      };

      emojiMapPromise = Promise.allSettled([worker(), worker()]).then(() => {
        if (firstError) {
          if (isContextValid()) {
            emojiMapPromise = null; // safe to retry: no workers are still running
          }
          throw firstError;
        }
        EMOJI_MAP = merged;
        return EMOJI_MAP;
      });
    }
    return emojiMapPromise;
  }

  // Element Filtering & Node Helpers
  function toCodePoint(unicode) {
    const codePoints = [];
    for (const char of unicode) {
      codePoints.push(char.codePointAt(0).toString(16));
    }
    return codePoints.join("-");
  }

  function getEmojiData(codePoint) {
    const map = EMOJI_MAP || {};
    if (map[codePoint]) return map[codePoint];
    const noFe = codePoint.replace(/-fe0f/g, "");
    if (map[noFe]) return map[noFe];
    return null;
  }

  function isCompactContext(parent) {
    if (!parent || !parent.closest) return false;
    return !!parent.closest(
      '[role="option"], [role="listbox"], [role="gridcell"], [role="dialog"], [data-testid="emojiPicker"]'
    );
  }

  // Reusable predicate across replaceEmojiInNode, parseNode, collectTargets, and TreeWalker
  function isSkippedElement(el, checkAncestors = false) {
    if (el.isContentEditable || el.tagName?.toUpperCase() === "IMG" || el.dataset?.twemojiImg) return true;
    // closest() matches the element and its ancestors, covering nested nodes in excluded blocks
    const selectorCheck = checkAncestors ? el.closest : el.matches;
    return Boolean(selectorCheck?.call(el, EXCLUDED_SELECTOR));
  }

  /**
   * Replaces supported emoji sequences in a connected Text node with local
   * Twemoji `<img>` elements via a DocumentFragment.
   *
   * Re-checks parent validity and exclusions before mutating the DOM in case
   * the node moved into an editable or excluded container while emoji data
   * was loading asynchronously.
   */
  function replaceEmojiInNode(textNode) {
    if (!textNode || !textNode.isConnected) return;

    const parent = textNode.parentElement;
    if (typeof parent?.style?.setProperty !== "function") return; // Skip detached or non-HTML parents

    // Re-check exclusions: the node may have moved into an editable area
    // or code/pre block while the async emoji data was loading.
    if (isSkippedElement(parent, true)) {
      return;
    }

    const text = textNode.nodeValue;
    if (!text) return;

    EMOJI_REGEX.lastIndex = 0;

    const compact = isCompactContext(parent);
    let frag = null;
    let lastIndex = 0;
    let match;

    while ((match = EMOJI_REGEX.exec(text)) !== null) {
      if (match[0].length === 0) {
        EMOJI_REGEX.lastIndex++;
        continue;
      }

      const matchText = match[0];
      const codePoint = toCodePoint(matchText);
      const b64 = getEmojiData(codePoint);

      if (b64) {
        if (!frag) frag = document.createDocumentFragment();

        const offset = match.index;
        if (offset > lastIndex) {
          frag.appendChild(
            document.createTextNode(text.slice(lastIndex, offset))
          );
        }

        const img = document.createElement("img");
        img.alt = matchText;
        img.className = compact
          ? "twemoji-img twemoji-compact"
          : "twemoji-img";
        img.dataset.twemojiImg = "true";
        img.src = b64;
        frag.appendChild(img);

        lastIndex = EMOJI_REGEX.lastIndex;
      }
    }

    if (frag) {
      if (lastIndex < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex)));
      }
      parent.replaceChild(frag, textNode);
    }
  }

  // WeakSet to track nodes already scheduled for replacement
  const pendingNodes = new WeakSet();

  // DOM Traversal & Batching
  function parseNode(rootNode) {
    if (!rootNode?.isConnected || !isContextValid()) return;

    // TreeWalker only traverses descendants, so normalize a direct Text node
    // to its parent Element (skipping non-Element containers like ShadowRoot).
    if (rootNode.nodeType === Node.TEXT_NODE) {
      rootNode = rootNode.parentElement;
      if (!rootNode) return;
    }

    // Fast-path skip if the mutation root itself is already inside an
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
           * Skip injected Twemoji images, editable fields, and excluded tags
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

    // Store WeakRefs so detached text nodes can be collected while emoji data loads
    const nodesToReplace = [];

    while (walker.nextNode()) {
      if (!pendingNodes.has(walker.currentNode)) {
        pendingNodes.add(walker.currentNode);
        nodesToReplace.push(new WeakRef(walker.currentNode));
      }
    }
    if (nodesToReplace.length === 0) return;

    ensureEmojiMap()
      .then(() => {
        if (!isContextValid()) return;
        // Skip nodes that were garbage-collected or detached while emoji data loaded
        for (const ref of nodesToReplace) {
          const node = ref.deref();
          if (node?.isConnected) replaceEmojiInNode(node);
        }
      })
      .catch((err) => {
        if (isContextValid()) {
          console.warn("Emoji data failed to load:", err);
        }
      })
      .finally(() => {
        // Only delete entries that are still alive; collected nodes vanish from WeakSet automatically
        for (const ref of nodesToReplace) {
          const node = ref.deref();
          if (node) pendingNodes.delete(node);
        }
      });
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
           * Skip injected Twemoji images, editable fields, and excluded tags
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

    // Holds the active canceller (rAF or setTimeout) and acts as the scheduled lock
    let cancelFlush = null;

    function stopFlush() {
      cancelFlush?.();
      cancelFlush = null;
    }

    function scheduleFlush() {
      if (cancelFlush || domQueue.size === 0) return;
      // rAF prevents native emoji flash on visible tabs; 120ms timeout avoids background buildup
      if (document.hidden) {
        const id = setTimeout(flushQueue, 120);
        cancelFlush = () => clearTimeout(id);
      } else {
        const id = requestAnimationFrame(flushQueue);
        cancelFlush = () => cancelAnimationFrame(id);
      }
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

    // Switch pending flushes between rAF and setTimeout on tab focus/blur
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
