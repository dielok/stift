# Stift for Desktop

A small Electron desktop app for distraction-free Markdown writing. The app keeps the existing Stift editor and adds native Markdown file open/save dialogs and platform menus.

## Requirements

- Node.js 20 or newer
- npm

## Run locally

```sh
cd stift-electron
npm install
npm start
```

## Build installers

Build for the current platform:

```sh
npm run dist
```

Or target a platform explicitly:

```sh
npm run dist:mac
npm run dist:win
npm run dist:linux
```

Build output is written to `dist/`. Cross-platform builds may require platform-specific tooling; the macOS `.dmg` should be built on macOS, and Windows installers are best built on Windows.

## Keyboard shortcuts

- `⌘/Ctrl+N`: New note
- `⌘/Ctrl+O`: Open Markdown file
- `⌘/Ctrl+S`: Save
- `⌘/Ctrl+Shift+S`: Save as

The document archive and preferences continue to be stored in the app's local browser storage. Markdown files are only written when you use Save or Save as.

## Security

The renderer runs with context isolation, sandboxing and Node integration disabled. A narrow preload bridge exposes only the open/save dialogs and native menu actions.
