# Twemoji Local Replacer

Replaces system emojis across websites with local Twemoji glyphs, plus native emoji replacement on X (formerly Twitter). Completely offline with zero external network dependencies.

## Why This Extension?

- **Safe for your OS font stack:** Designed as a clean, browser-isolated alternative to system-wide font overrides (such as the bundled `NotoEmoji.ttf` in Supermium). Everything runs strictly inside the browser without modifying your operating system's fonts.
- **Offline & private:** Bundles all Twemoji WOFF2 and Base64 SVG assets locally with zero external network requests.
- **Full Twemoji coverage:** Replaces system emojis across all websites and swaps out X's custom emoji overrides for standard Twemoji glyphs.

## Installation

### Chromium-based Browsers (Chrome, Edge, Brave, Vivaldi, etc.)

1. Download the latest release `.zip` file from the [**Releases**](https://github.com/NewEraCracker/twemoji-local-replacer/releases) page and extract it to a permanent folder on your computer (one you will not accidentally move or delete).
2. Open your browser's extension management page:
   - **Chrome:** `chrome://extensions/`
   - **Edge:** `edge://extensions/`
3. Enable **Developer mode** using the toggle switch.
4. Click **Load unpacked** and select the extracted folder.

## Building from Source

Refer to the GitHub Actions workflow in [`.github/workflows/build.yaml`](.github/workflows/build.yaml) for the current build dependencies, steps, and asset bundling commands.

## Known Issues

- **Developer mode warning:** Chromium-based browsers may display a warning about running unpacked extensions in developer mode upon startup.
- **Dynamic content latency:** Because websites with dynamic rendering or infinite-scroll feeds update the DOM asynchronously, newly inserted emojis are processed in short batches and may briefly appear as native glyphs before converting, especially during fast scrolling or initial asset loading.

## Fallback Limitations

For websites that do not declare a native emoji font in their stylesheets, the extension first patches accessible `font-family` CSS rules using either `serif` or `sans-serif` at startup (resolving `var()` references where possible), and dynamically applies a fallback emoji font to any remaining elements containing emoji characters.

Because custom font stacks, nested rules, cross-origin stylesheets, and dynamically injected styles cannot be patched upfront, keep the following limitations in mind:

- **Font stack priority:** While most modern emojis take priority at the front of an element's font stack, classic symbol emojis are only added to the end so they don't override regular text or punctuation. Because of this, any preceding web or system font that includes monochrome Unicode symbols will render first instead of Twemoji.
- **CSS `!important` rules:** The element-level fallback applies an inline font rule without `!important`, so page stylesheets that enforce fonts with `!important` will take precedence.
- **Excludes interactive, form, and embedded elements:** To preserve native IME typing performance, input stability, and code formatting, the element-level fallback intentionally skips form fields, editable text areas, buttons, code blocks, and embedded media (such as SVGs, canvases, and iframes). Additionally, isolated web components (Shadow DOM) are not scanned.
- **One-time element evaluation:** Elements are evaluated once when first detected with an emoji. If a site's script dynamically overwrites an element's font afterward, the fallback will not be reapplied.

## License and Attribution

- **Extension Code:** Released under the [MIT License](LICENSE).

### Third-Party Components

#### [`@sableclient/twemoji-assets`](https://www.npmjs.com/package/@sableclient/twemoji-assets) (`^17.0.5`)
- **Copyright:** (c) 2014-2021 Twitter, Inc and other contributors; (c) 2022-present Jason Sofonia & Justine De Caires; SableClient contributors
- **Licenses:**
  - **Code:** [MIT License](https://opensource.org/license/mit)
  - **Graphics (SVG):** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)

#### [`@sableclient/twemoji-font`](https://www.npmjs.com/package/@sableclient/twemoji-font) (`^1.1.2`) - `twemoji.woff2`
- **Copyright:**
  - **Font build tooling & packaging:** (c) 2016-2018 Mozilla Foundation; (c) SableClient contributors
  - **Emoji artwork:** (c) Twitter, Inc. and contributors ([jdecked/twemoji](https://github.com/jdecked/twemoji))
- **Licenses:**
  - **Font build & CSS:** [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)
  - **Embedded emoji glyphs:** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
