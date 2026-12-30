<div align="center">

# NanoMD

Portable, offline Markdown reader and editor for Windows. Single ~3.5 MB executable, built with Rust and Tauri 2.

[繁體中文](./README.md) · [English](./README_en.md)

![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-18181b?style=flat-square)
![Size](https://img.shields.io/badge/binary-~3.5%20MB-18181b?style=flat-square)
![Stack](https://img.shields.io/badge/core-Tauri%202%20%2B%20Rust-18181b?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-18181b?style=flat-square)

</div>

<div align="center">
  <img src="./docs/preview-light.png" alt="NanoMD Light Reading Mode" width="840" />
  <br />
  <sub>Light Reading Mode (centered 760px typography)</sub>
  <br /><br />
  <img src="./docs/preview-dark.jpg" alt="NanoMD Dark Split Editing Mode" width="840" />
  <br />
  <sub>Dark Split Editing Mode (outline sidebar, line numbers, floating format toolbar)</sub>
</div>

---

Opening a `.md` file on Windows usually means waiting for a full IDE or installing a 100+ MB app. NanoMD focuses on one thing: opening Markdown as fast as Notepad, while keeping clean reading typography and practical editing tools.

All parsing and rendering libraries are bundled directly inside the single `.exe`. NanoMD itself contains zero telemetry and makes no outbound network requests (remote images are only loaded by WebView when a document explicitly references an external image URL).

## Features

| Area | Details |
| :--- | :--- |
| **Three View Modes** | Centered 760px reading view by default; double-click content to jump into split view, or switch to plain source mode. |
| **Flexible Layout** | Resizable outline sidebar and split pane with persistent ratios; optional monospace line numbers in the editor. |
| **Editing Aids** | Floating format toolbar, `/` slash command menu, `#` heading hints, auto-pairing (`Tab` to jump out), list continuation on `Enter`, and seamless `Ctrl+Z` / `Ctrl+Y`. |
| **Search & Zoom** | Top-centered find/replace bar (`Ctrl+F` / `Ctrl+H`), plus `Ctrl+Wheel` zoom from 50% to 300%. |
| **Encodings & Line Endings** | Supports UTF-8, UTF-8 BOM, Big5 (CP950), UTF-16 LE/BE, and CRLF / LF / CR conversion on save. |
| **Large File Mode** | Files over 300 KB automatically switch to fast plain-text mode and skip full DOM rendering to stay responsive. |
| **Export & Screenshots** | `Ctrl+Shift+E` exports `.pdf` via local headless Microsoft Edge (no PDF printer required); `Ctrl+V` saves pasted screenshots into `./assets/`. |
| **Languages & Themes** | Built-in Traditional Chinese, English, Simplified Chinese, Japanese, and Korean with native menu sync; System / Light / Dark themes; fully portable `NanoMD.json` config. |
| **External Change Detection** | Toggle auto-reload in Settings; when disabled or when unsaved edits exist, a banner asks whether to reload or keep your buffer. |
| **Security** | Raw HTML disabled and output sanitized with `DOMPurify` against XSS; external links open in the system browser; local image reads are restricted to the current document directory and reject non-image or >20 MB files. |

## Download & Usage

1. Download the latest `NanoMD.exe` and `NanoMD.exe.sha256` from [GitHub Releases](https://github.com/YuShyam/NanoMD/releases) (portable, no installer required).
2. Set `NanoMD.exe` as the default handler for `.md` files in Windows, or drag files straight into the window.
3. Supports saving as `.md`, `.txt`, and `*.*`.

**Checksum Verification (SHA-256)**

Release binaries and their `NanoMD.exe.sha256` checksum files are built and published automatically via GitHub Actions. Verify your download in PowerShell:

```powershell
Get-FileHash .\NanoMD.exe -Algorithm SHA256
```

> Because this personal open-source project does not yet use a commercial code-signing certificate, Windows SmartScreen may show a warning on first launch. After verifying the SHA-256 hash matches the release file, click **More info → Run anyway**, or build from source below.

For bug reports, questions, or feature requests, please open an issue on [GitHub Issues](https://github.com/YuShyam/NanoMD/issues).

---

<details>
<summary><strong>Keyboard Shortcuts</strong></summary>

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + N` / `Ctrl + O` / `Ctrl + S` | New / Open / Save |
| `Ctrl + Shift + S` | Save As (`.md` / `.txt` / `*.*`) |
| `Ctrl + Shift + E` / `Ctrl + P` | Export PDF / Print |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo |
| `Ctrl + F` / `Ctrl + H` | Find / Replace |
| `Ctrl + Shift + M` / `T` / `O` | Toggle View Mode / Format Toolbar / Outline |
| `Ctrl + Wheel` / `Ctrl + (+ / - / 0)` | Zoom 50%–300% and reset |
| `/` (line start) / `#` (line start) / `Tab` | Slash menu / Heading hint / Jump out of pair |

</details>

<details>
<summary><strong>Build from Source (Windows)</strong></summary>

Requires Windows 10 / 11 (WebView2), the [Rust toolchain](https://rustup.rs/), and Visual Studio C++ Build Tools.

```bat
build_release.bat
```

The script runs Rust unit tests first, then builds the portable executable to `release\NanoMD.exe` (build artifacts go to `%LOCALAPPDATA%\NanoMD_BuildTarget` to keep the repo clean). There is no frontend bundler; edits to `dist/main.js`, `dist/styles.css`, or `dist/i18n.js` take effect on the next build.

</details>

---

**Stack**: Rust (Tauri 2) · markdown-it · DOMPurify · highlight.js · encoding_rs  
**License**: [MIT License](./LICENSE) (see [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md) for bundled dependencies)
