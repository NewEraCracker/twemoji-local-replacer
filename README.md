# Twemoji Local Replacer

Replaces system emojis across websites with a local Twemoji WOFF2 font, plus native emoji DOM replacement on X (formerly Twitter). Completely offline with zero external network dependencies.

## Why This Extension?

- **Safe for your OS font stack:** Designed as a clean, browser-isolated alternative to system-wide font overrides (such as the bundled `NotoEmoji.ttf` in Supermium). Everything runs strictly inside the browser without modifying your operating system's fonts.
- **Offline & private:** Bundles all Twemoji WOFF2 and Base64 SVG assets locally with zero external network requests.
- **Full Twemoji coverage:** Replaces system emojis across all websites and swaps out X's custom emoji overrides for standard Twemoji glyphs.

## Installation

### Chromium-based Browsers (Chrome, Edge, Brave, Vivaldi, etc.)

1. Download the latest release `.zip` file from the **Releases** page and extract it to a permanent folder on your computer (one you will not accidentally move or delete).
2. Open your browser's extension management page:
   - **Chrome:** `chrome://extensions/`
   - **Edge:** `edge://extensions/`
3. Enable **Developer mode** using the toggle switch.
4. Click **Load unpacked** and select the extracted folder.

## Building from Source

Refer to the GitHub Actions workflow in [`.github/workflows/build.yaml`](.github/workflows/build.yaml) for the current build dependencies, steps, and asset bundling commands.

## Known Issues

- **Fast scrolling latency:** Because X (formerly Twitter) renders its DOM dynamically, newly loaded emojis may take a moment to convert during fast scrolling.
- **Developer mode warning:** Chromium-based browsers may display a warning about running unpacked extensions in developer mode upon startup.

## License and Attribution

- **Extension Code:** Released under the [MIT License](LICENSE).

### Third-Party Components

#### [`@sableclient/twemoji-assets`](https://www.npmjs.com/package/@sableclient/twemoji-assets) (`^17.0.5`)
- **Copyright:** (c) 2014–2021 Twitter, Inc and other contributors; (c) 2022–present Jason Sofonia & Justine De Caires; SableClient contributors
- **Licenses:**
  - **Code:** [MIT License](https://opensource.org/license/mit)
  - **Graphics (SVG):** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)

#### [`@sableclient/twemoji-font`](https://www.npmjs.com/package/@sableclient/twemoji-font) (`^1.1.2`) — `twemoji.woff2`
- **Copyright:**
  - **Font build tooling & packaging:** (c) 2016–2018 Mozilla Foundation; (c) SableClient contributors
  - **Emoji artwork:** (c) Twitter, Inc. and contributors ([jdecked/twemoji](https://github.com/jdecked/twemoji))
- **Licenses:**
  - **Font build & CSS:** [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)
  - **Embedded emoji glyphs:** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
