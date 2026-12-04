<p align="center">
  <img src="docs/icon.png" width="128" height="128" alt="Velox App Icon" />
</p>

<h1 align="center">Velox</h1>

<p align="center">
  <strong>Ultra-lightweight, silky-smooth multimedia viewer for macOS</strong><br/>
  Built with Tauri v2 + Rust + Zero-Framework TypeScript — only <strong>5.35 MiB</strong> (`.app`) / <strong>5.56 MiB</strong> (`.dmg`).
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS-12%2B-0A0A0C?style=flat-square&logo=apple&logoColor=white" alt="macOS 12+" />
  <img src="https://img.shields.io/badge/Bundle%20Size-5.35%20MiB-F5A623?style=flat-square" alt="5.35 MiB" />
  <img src="https://img.shields.io/badge/Frontend-24%20kB%20gzip-38BDF8?style=flat-square" alt="24 kB gzip" />
  <img src="https://img.shields.io/badge/Stack-Tauri%20v2%20%2B%20Rust%20%2B%20TS-181920?style=flat-square" alt="Tauri v2 + Rust + TS" />
  <img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square" alt="MIT License" />
</p>

---

## ✨ Why Velox?

Most web-based desktop media viewers ship a full Chromium runtime (~180–280 MB) and stutter when scrubbing 4K video or flipping through large photo folders. **Velox** pairs macOS's native **WKWebView** with a zero-bloat **Rust** streaming engine and a **120fps spring-physics** TypeScript UI:

| Metric | Velox (Tauri v2 + Vanilla TS) | Typical Electron Viewer |
| :--- | :---: | :---: |
| **macOS `.app` Bundle** | **5.35 MiB** | ~180 – 260 MiB |
| **macOS `.dmg` Installer** | **5.56 MiB** | ~95 – 140 MiB |
| **Frontend Payload (gzip)** | **24.0 kB** (HTML + CSS + JS) | 500 kB – 4 MB |
| **Video Seeking** | Zero-copy HTTP `206 Partial Content` | High RAM buffering |
| **Image Switching** | `< 1 ms` via `img.decode()` preloading | Frame flicker / GC stalls |

---

## 📸 Screenshots

### Obsidian Darkroom Image Viewer · Inspector · Dominant Palette
> Spring-physics pan & zoom, dynamic ambient color glow, auto-hiding glass HUD, bottom filmstrip, and instant 5-color palette extraction.

![Image Viewer](docs/screenshots/01-image-viewer.png)

### Contact Sheet / Grid View (`G`)
> Browse images, videos, and audio in the current directory with natural numeric sorting (`img2 < img10`), type filters, and instant `/` search.

![Contact Sheet Grid](docs/screenshots/02-grid-view.png)

### Audio Studio with Live 60fps Visualizer
> Real-time Web Audio API visualizer (**Optical Ring**, **Precision Spectrum Bars**, and **Oscilloscope Wave**) with rotating vinyl disc.

![Audio Studio](docs/screenshots/03-audio-studio.png)

### Video Cinema Player + Command Palette (`⌘K`)
> Silky 4K Range-streaming playback, speed control (`0.5×–2.0×`), Picture-in-Picture, one-click **Copy Frame to Clipboard**, and Spotlight-style Command Palette.

![Command Palette & Video](docs/screenshots/04-command-palette.png)

---

## 🚀 Key Features

- **Unified Current-Directory Multimedia**
  - **Images**: `PNG`, `JPG/JPEG`, `WebP`, `GIF`, `AVIF`, `SVG`, `HEIC/HEIF`, `TIFF`, `BMP`, `ICO`
  - **Videos**: `MP4`, `MOV`, `WebM`, `M4V`, `MKV`, `OGV`
  - **Audio**: `MP3`, `FLAC`, `WAV`, `M4A`, `AAC`, `OGG`, `OPUS`
- **Performance Engineered**
  - **120fps Spring-Damped Pan & Zoom** with cursor-anchored scroll & macOS trackpad pinch-to-zoom.
  - **Neighbor Preloading** (`i-2` .. `i+2`) with async `img.decode()` for instant zero-flicker navigation.
  - **Native `sips` Disk-Cached Thumbnails** so folders with hundreds of high-res photos stay light on RAM.
  - **Zero-Copy Rust HTTP Range Server** (`127.0.0.1` + per-session security token) for instant 4K video/audio seeking.
- **macOS Clipboard & Path Superpowers**
  - `⌘C` — **Smart Copy**: copies **image pixels** (for images), **current video frame PNG** (for videos), or **file** directly to the macOS clipboard (paste into WeChat, Slack, Figma, Keynote, Mail).
  - `⌘⇧C` — Copy **Full POSIX Path**.
  - `⌘⌥C` — Copy **File Object** (`POSIX file`) so `⌘V` pastes the actual file in Finder.
  - Additional one-click copies in the Copy Menu & Command Palette (`⌘K`): **Shell-Quoted Path**, **Filename Only**, **Parent Directory**, **`file://` URL**, and **Dominant Color Palette (HEX)**.
- **Creative Studio Tools**
  - **Pixel Loupe & Eyedropper (`Z`)**: 4× pixel-accurate magnifier with crosshair and click-to-copy `#HEX`.
  - **Ambient Backdrop Glow (`A`)**: extracts dominant hues from your media for an immersive darkroom atmosphere.
  - **Slideshow (`S`)**, **Rotate (`R`)**, **Flip (`H`)**, **Reveal in Finder (`⌘R`)**, **Safe Move to Trash (`⌘⌫`)**, and native **Drag-and-Drop / Open With** support.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `←` / `→` | Previous / Next media in current directory |
| `Space` | Play / Pause video or audio |
| `⌘O` | Open file |
| `⌘⇧O` | Open folder |
| `⌘C` | Smart Copy (Image pixels / Video frame / Audio file) |
| `⌘⇧C` | Copy full POSIX file path |
| `⌘⌥C` | Copy file reference (Finder paste) |
| `⌘K` | Open Command Palette |
| `⌘R` | Reveal current file in Finder |
| `⌘⌫` | Move current file to macOS Trash |
| `G` | Toggle Contact Sheet Grid |
| `I` | Toggle Inspector & Dominant Color Palette |
| `F` | Toggle bottom Filmstrip |
| `Z` | Toggle 4× Pixel Loupe & HEX Color Picker |
| `A` | Toggle Ambient Backdrop Glow |
| `0` / `1` | Fit to Window / 1:1 Actual Size |
| `R` / `H` | Rotate 90° CW / Flip Horizontal |
| `S` | Start / Pause Slideshow |
| `/` | Filter current directory by filename |
| `Enter` | Toggle Fullscreen |
| `?` | Show Keyboard Shortcuts overlay |

---

## 🛠️ Architecture

```text
velox/
├── index.html                  # Frameless macOS glass shell
├── src/
│   ├── main.ts                 # App state, directory navigation, command palette
│   ├── viewport.ts             # 120fps spring-physics pan/zoom + 4x pixel loupe
│   ├── audio-visualizer.ts     # 60fps Web Audio API visualizer (Ring / Bars / Wave)
│   ├── bridge.ts               # Tauri IPC & native drag/drop/open-with bridge
│   ├── utils.ts                # Formatting, natural sort, palette extraction, frame capture
│   └── styles.css              # Obsidian Darkroom design system
└── src-tauri/
    └── src/
        ├── media.rs            # Directory scanner, natural sort, MIME classification
        ├── server.rs           # Zero-copy HTTP/1.1 Range media & sips thumbnail server
        ├── clipboard.rs        # Native macOS clipboard (pixels, files, paths) & Finder
        ├── commands.rs         # Tauri command handlers
        └── lib.rs              # App lifecycle & macOS Open-With handler
```

---

## 📦 Build from Source

### Prerequisites
- macOS 12+ (Apple Silicon or Intel)
- [Node.js](https://nodejs.org/) 20+ & [pnpm](https://pnpm.io/)
- [Rust](https://rustup.rs/) 1.85+

### Development & Release Build

```bash
# Install dependencies
pnpm install

# Run unit tests (frontend + Rust)
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml

# Run in development mode
pnpm tauri:dev

# Build optimized macOS .app & .dmg (~5.5 MiB)
pnpm tauri:build
```

The built bundles will be output to:
- `src-tauri/target/release/bundle/macos/Velox.app`
- `src-tauri/target/release/bundle/dmg/Velox_1.0.0_aarch64.dmg`

---

## 📄 License

MIT © [yanglichuan](https://github.com/yanglichuan)
