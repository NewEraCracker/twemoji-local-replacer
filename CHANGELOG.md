# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com).

Full release notes and downloadable builds are available on [GitHub Releases](https://github.com/NewEraCracker/twemoji-local-replacer/releases).

## 1.7.4 - 2027-01-01

### Changed
- **Optimized `TreeWalker` pruning and unified exclusion checks:**
  - Prune excluded subtrees at element level using `SHOW_ELEMENT | SHOW_TEXT` in `main.js`.
  - Centralize direct (`matches()`) and ancestor (`closest()`) exclusion checks into `isSkippedElement()` across both scripts.
  - Add early `childElementCount <= 2` fast-path check for root `textContent` processing.
  - Filter excluded text-node parents early in `collectTargets()`.
  - Align section layout and comments between `main.js` and `fallback.js` for better maintainability.

## 1.7.3 - 2026-12-31

### Fixed
- **Font refresh listener lifecycle:** Properly latch `fontRefreshQueued` and clean up pending `"loading"` listeners on `pause()` in `fallback.js`.

### Changed
- **Frame-aligned fallback flushes:** `fallback.js` now batches visible DOM mutations with a 32ms timer before running reads and writes inside `requestAnimationFrame` (skipping `rAF` while hidden).
- **WeakRef mutation & replacement queues:** Pending DOM targets (`fallback.js`, `main.js`) and async text nodes awaiting emoji map data (`main.js`) are now held via `WeakRef` so detached elements can be garbage-collected before flushes run.
- **Subtree pruning & early mutation filtering:** Updated `fallback.js`'s `TreeWalker` to prune excluded and already-processed subtrees upfront (removing the redundant `textContent` scan) and skipped excluded elements early in `collectTargets` (`fallback.js`, `main.js`).

## 1.7.2 - 2026-12-30

### Fixed
- Updated `getFontUpdate()` in `fallback.js` to prepend `"Twemoji Prepend"` when non-emoji fonts precede declared emoji fonts (such as `"Segoe UI Emoji"` or `"Noto Color Emoji"`), while skipping elements that already lead with an overridden emoji font to avoid unnecessary DOM writes on emoji-heavy sites.

### Changed
- Reordered the `TreeWalker` node filter in `main.js` to check for already-processed `IMG` and `data-twemoji-img` elements before running `closest(EXCLUDED_SELECTOR)`, avoiding redundant ancestor DOM traversal.

## 1.7.1 - 2026-12-29

### Changed
- Generated a `Twemoji Prepend` `@font-face` rule in `twemoji.css` scoped to dedicated non-BMP emoji code points (plus `U+200D` Zero Width Joiner and `U+FE0F` Variation Selector-16) so pictographs render as Twemoji without overriding standard digits, punctuation, or symbols.
- Prepended `"Twemoji Prepend"` alongside appending `"Segoe UI Emoji"` in `fallback.js` so Supplementary Multilingual Plane emojis (such as `U+1F930` Pregnant Woman) resolve to Twemoji before generic `serif` and `sans-serif` system fallbacks can intercept them.
- Updated `scheduleFontRefresh()` in `fallback.js` to toggle `fontKerning` on `document.body` (falling back to `document.documentElement`) to ensure reliable font cache invalidation after web fonts load.

## 1.7.0 - 2026-12-28

### Fixed
- Replaced recursive CSS custom property resolution with an iterative stack (`MAX_VAR_STEPS = 64`) to prevent call stack overflow on deeply nested `var()` rules.

### Changed
- Added `homepage_url` to `manifest.json` and streamlined the `README.md` summary.

## 1.6.3 - 2026-12-27

**Note:** The entries below summarize all cumulative changes introduced across releases (`v1.0.2` through `v1.6.3`) since the project was forked from `auspiceshirley/twitter-twemoji-local-replacer`.

### Added
- **Site-wide emoji replacement:** Overrode `Segoe UI Emoji`, `Noto Color Emoji`, and `Apple Color Emoji` with a bundled `twemoji.woff2` font across all websites (`<all_urls>`) and frames (`all_frames: true`).
- **Preload font warmup (`preload.js`):** Added an ephemeral `FontFace` loader at `document_start` to decode `twemoji.woff2` early and prevent initial FOUT/FOIT flashes.
- **Dynamic font fallback (`fallback.js`):**
  - Patches accessible `serif` and `sans-serif` stylesheet rules (including recursive `var()` custom property resolution) to append `"Segoe UI Emoji"`.
  - Scans DOM text nodes containing emojis in coalesced batches (`32ms` active / `120ms` background) and applies inline font fallbacks while skipping interactive inputs, code blocks, and embedded media.
  - Forces Blink to invalidate stale glyph fallback caches on initial font load via a temporary `fontKerning` toggle once `document.fonts.ready` settles.
- **Lifecycle & bfcache management:** Added extension context invalidation checks (`isContextValid`) and `pagehide` / `pageshow` / `visibilitychange` listeners to cleanly pause and resume observers.
- **GitHub Actions CI workflow (`.github/workflows/build.yaml`):** Automated dependency installation, asset generation, icon rasterization (`rsvg-convert`), and release artifact packaging.
- **Documentation & licensing:** Added an expanded `PRIVACY.md`, comprehensive `README.md` with fallback limitations, and third-party Apache 2.0 / CC BY 4.0 attributions in `LICENSE`.

### Changed
- **Extension identity & scope:** Renamed from *Twitter Twemoji Local Replacer* to *Twemoji Local Replacer* and set `minimum_chrome_version` to `131`.
- **Async chunked emoji map on X (`main.js`):** Replaced synchronous global `.js` data scripts on `https://x.com*` with lazy-loaded JSON chunks (`src/emoji_data_*.json`) fetched via a 2-worker `AbortController` queue.
- **Byte-balanced chunking (`main.py`):** Updated the build script to split Base64 SVG payloads evenly by byte size rather than entry count, and deduplicated `-fe0f` variation selector keys.
- **Dependency management:** Replaced the `jdecked/twemoji` Git submodule and Python `Pillow` requirement with npm packages (`@sableclient/twemoji-assets` `^17.0.5` and `@sableclient/twemoji-font` `^1.1.2`).

### Removed
- Removed Firefox-specific `browser_specific_settings.gecko` configuration and self-hosted `updates.json`.
- Removed legacy `https://twitter.com*` content script match (superseded by `https://x.com*` and `<all_urls>`).
- Removed static `icon.png` and `requirements.txt` in favor of build-time SVG rasterization.

## 1.0.1 - 2026-09-08

### Added
- Initial release replacing emojis on Twitter/X with embedded Base64 Twemoji images (`main.js` and `main.py`).
