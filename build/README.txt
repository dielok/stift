Stift Electron icons

stift.png  1024 x 1024 PNG with transparent rounded corners
stift.icns macOS application bundle icon
stift.ico  Windows multi-resolution icon

For an Electron BrowserWindow (Windows/Linux):

  const win = new BrowserWindow({
    icon: path.join(__dirname, 'assets', 'stift.png')
  });

When packaging, configure the packager to use:
- macOS: stift.icns
- Windows: stift.ico
- Linux window/dock icon: stift.png

Example electron-builder configuration:

  "build": {
    "mac": { "icon": "assets/stift.icns" },
    "win": { "icon": "assets/stift.ico" },
    "linux": { "icon": "assets/stift.png" }
  }
