(() => {
  "use strict";

  if (document.defaultView !== window.top || typeof FontFace === "undefined" || typeof document.fonts?.ready?.then !== "function") return;

  // Cross-browser extension API & context lifecycle guard
  const runtime =
    (typeof browser !== "undefined" &&
      browser?.runtime?.getURL &&
      browser.runtime) ||
    (typeof chrome !== "undefined" &&
      chrome?.runtime?.getURL &&
      chrome.runtime) ||
    null;

  if (!runtime?.id) return;

  function isContextValid() {
    try {
      return Boolean(runtime?.id);
    } catch {
      return false;
    }
  }
  const fontUrl = runtime.getURL("src/twemoji.woff2");

  /**
   * Warm up the browser's decoded font cache for `twemoji.woff2` at `document_start`.
   *
   * By default, browsers defer loading `@font-face` resources declared in
   * injected stylesheets until the first layout pass encounters a glyph covered
   * by the font's `unicode-range`. Even though `twemoji.woff2` is bundled locally
   * inside the extension, resolving the `chrome-extension://` or `moz-extension://`
   * stream, decompressing Brotli, and sanitizing the tables via OpenType Sanitizer
   * (OTS) still happen asynchronously off the main thread. This creates a race
   * condition on initial page load; the first paint often completes before the
   * font binary is ready, causing native system emojis to flash briefly before
   * snapping to Twemoji (FOUT), or leaving glyphs completely invisible during the
   * initial paint window (FOIT).
   *
   * Instantiating an ephemeral, unregistered `FontFace` and calling `.load()`
   * forces the extension protocol handler and OTS/Brotli pipeline to fetch and
   * decode the WOFF2 binary immediately in parallel with HTML parsing. Because
   * the instance is never added to `document.fonts`, it avoids polluting the
   * active font set or triggering duplicate style recalculations; when
   * `twemoji.css` subsequently declares the real `@font-face`, the engine hits
   * its decoded resource cache instantaneously.
   *
   * Note on `requestAnimationFrame`: Because this script runs at `document_start`,
   * the document context may still be settling or held in a non-visible prerender
   * state. Deferring to the next animation frame prevents unnecessarily pre-loading
   * and decoding fonts in contexts where they are not needed.
   *
   * The same delay also lets `document.fonts.status` settle. Reading it
   * synchronously at `document_start` can return inconsistent values, so the check
   * runs after the frame. Only warm up fonts when they are still loading.
   *
   * If `document.fonts.status === "loaded"` by the first frame, the font set is
   * already ready, and forcing a dummy `.load()` at this point causes persistent
   * navigation flashes, so the warmup is skipped. If fonts are still loading, the
   * warmup runs, which prevents missing glyphs.
   */
  requestAnimationFrame(() => {
    if (!isContextValid() || !document.defaultView || document.fonts.status === "loaded") return;
    new FontFace("__twemoji_warmup__", `url("${fontUrl}") format("woff2")`).load().catch(() => {});
  });
})();
