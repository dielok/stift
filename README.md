# Stift for Desktop

A small Electron desktop app for distraction-free Markdown writing. It starts with a fresh blank note and places the caret in the editor immediately. Documents and preferences stay in the app's local browser storage; Markdown files are opened and saved through native file dialogs.

## Requirements

- Node.js 22.12 or newer
- npm

## Run locally

```sh
npm install
npm start
```

## Package the app

These commands create a platform app bundle in `dist/` (they do not create an installer):

```sh
npm run package:mac          # Intel Macs
npm run package:mac:arm64    # Apple Silicon Macs
npm run package:win          # Windows x64
npm run package:linux        # Linux x64
```

The `package` script packages for the current host platform. Cross-platform packaging can require platform-specific tooling.

## Keyboard shortcuts

- `⌘/Ctrl+N`: New note
- `⌘/Ctrl+O`: Open Markdown file
- `⌘/Ctrl+S`: Save
- `⌘/Ctrl+Shift+S`: Save as

The macOS Dock icon is loaded from `build/stift.png` while running from source. Packaged apps use the supplied `.icns`, `.ico` and `.png` assets.

## Security

The renderer runs with context isolation, sandboxing and Node integration disabled. A narrow preload bridge exposes only the open/save dialogs and native menu actions.
