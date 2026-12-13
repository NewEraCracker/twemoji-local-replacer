(function () {
  "use strict";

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

  const EMOJI_REGEX =
    /(?:[#*0-9]\uFE0F?\u20E3|[©®]\uFE0F?|\u2122\uFE0F?|[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F}|\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?)(?:\uFE0F|\u200D(?:\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}]?|[\u{1F1E6}-\u{1F1FF}]{2}))*/gu;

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

  function replaceEmojiInNode(textNode) {
    if (!textNode || !textNode.isConnected) return;

    const parent = textNode.parentNode;
    if (!parent) return; // node was removed while the map was loading

    // Re-check exclusions: the node may have moved into an excluded container
    // while the async emoji data was loading.
    if (
      parent.isContentEditable ||
      (parent.closest &&
        parent.closest(
          '[contenteditable="true"], [role="textbox"], textarea, input, script, style'
        ))
    ) {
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

  function parseNode(rootNode) {
    if (!rootNode || !isContextValid()) return;

    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const parent = node.parentNode;
        if (!parent) return NodeFilter.FILTER_REJECT;

        const tag = parent.tagName ? parent.tagName.toUpperCase() : "";
        if (["SCRIPT", "STYLE", "TEXTAREA", "INPUT"].includes(tag)) {
          return NodeFilter.FILTER_REJECT;
        }

        if (
          parent.isContentEditable ||
          (parent.closest &&
            parent.closest('[contenteditable="true"], [role="textbox"]'))
        ) {
          return NodeFilter.FILTER_REJECT;
        }

        if (tag === "IMG" || (parent.dataset && parent.dataset.twemojiImg)) {
          return NodeFilter.FILTER_REJECT;
        }

        EMOJI_REGEX.lastIndex = 0;
        return EMOJI_REGEX.test(node.nodeValue)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });

    const nodesToReplace = [];

    while (walker.nextNode()) {
      if (!pendingNodes.has(walker.currentNode)) {
        pendingNodes.add(walker.currentNode);
        nodesToReplace.push(walker.currentNode);
      }
    }

    if (nodesToReplace.length === 0) return;

    ensureEmojiMap()
      .then(() => {
        if (!isContextValid()) return;
        nodesToReplace.forEach(replaceEmojiInNode);
      })
      .catch((err) => {
        if (isContextValid()) {
          console.warn("Emoji data failed to load:", err);
        }
      })
      .finally(() => nodesToReplace.forEach((node) => pendingNodes.delete(node)));
  }

  function collectTargets(mutations) {
    const rawTargets = new Set();

    for (const mutation of mutations) {
      if (mutation.type !== "childList") continue;

      mutation.addedNodes.forEach((node) => {
        if (!node.isConnected) return;

        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.matches && node.matches("img.twemoji-img")) return;
          rawTargets.add(node);
        } else if (
          node.nodeType === Node.TEXT_NODE &&
          node.parentNode &&
          node.parentNode.isConnected
        ) {
          rawTargets.add(node.parentNode);
        }
      });
    }

    if (rawTargets.size <= 1) return rawTargets;

    // Prune targets already covered by an ancestor target in the same batch
    const targets = new Set();
    for (const node of rawTargets) {
      let ancestor = node.parentNode;
      let covered = false;
      while (ancestor) {
        if (rawTargets.has(ancestor)) {
          covered = true;
          break;
        }
        ancestor = ancestor.parentNode;
      }
      if (!covered) {
        targets.add(node);
      }
    }

    return targets;
  }

  function start() {
    if (!isContextValid()) return;

    injectCSS();
    const root = document.documentElement || document.body;
    if (!root) return;

    parseNode(root);

    let timer = null;
    let pending = [];

    const observer = new MutationObserver((mutations) => {
      if (!isContextValid()) {
        observer.disconnect();
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        pending = [];
        return;
      }

      // Loop instead of push.apply to avoid call-stack limits on large batches
      for (const m of mutations) pending.push(m);
      if (timer) return;

      timer = setTimeout(() => {
        timer = null;
        if (!isContextValid()) {
          observer.disconnect();
          pending = [];
          return;
        }
        const batch = pending;
        pending = [];
        collectTargets(batch).forEach(parseNode);
      }, 100);
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
