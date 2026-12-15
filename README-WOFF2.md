# Twitter Twemoji Local Replacer

Replaces Windows system emojis across websites with local Twemoji glyphs, plus native emoji replacement on X (Twitter). Completely offline with zero external network dependencies.

## Installation

1. Download and extract the latest `.zip` from the **Releases** page to a permanent folder.
2. Go to `chrome://extensions/` (Chrome) or `edge://extensions/` (Edge) and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.

## Known Issues

- **Input areas excluded:** Rich text inputs (contenteditable and textboxes) are skipped to preserve native IME typing performance.
- **Fast scrolling latency:** Because X renders its DOM dynamically, newly loaded emojis may take a moment to convert during fast scrolling.
- **Developer mode warning:** Chromium browsers may show a warning about developer-mode extensions at startup.

## License & Attribution

- Extension code: [MIT License](LICENSE)
- Bundled components, including the emoji graphics and font, are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md):
  - Emoji graphics: [jdecked/twemoji](https://github.com/jdecked/twemoji), CC-BY 4.0
  - `twemoji.woff2`: [SableClient/twemoji-font](https://github.com/SableClient/twemoji-font), [LICENSE](https://github.com/SableClient/twemoji-font/blob/v1.0.4/LICENSE.md)