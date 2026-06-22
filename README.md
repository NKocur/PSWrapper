# Electron Command Wrapper

An Electron wrapper for interactive command-line tools. The app embeds a real PTY-backed terminal so full-screen and interactive CLIs such as Codex and Claude Code can run inside the wrapper instead of a separate command window.

## How It Works

- `@homebridge/node-pty-prebuilt-multiarch` runs the shell, Codex, or Claude Code in a pseudoterminal from Electron's main process.
- `xterm.js` renders terminal output and captures keyboard input in the renderer.
- `preload.js` exposes a narrow IPC API so the renderer can create, write to, resize, and kill terminal sessions without direct shell access.

## Requirements

- Node.js 20 or newer
- npm
- Windows 10 1809 or newer for ConPTY support
- Optional: `codex` and `claude` installed on PATH

## Run

```powershell
npm install
npm start
```

If `npm` is not recognized after installing Node, use the included launcher:

```powershell
.\Start-CommandWrapper.cmd
```

This prototype uses a prebuilt PTY package so you should not need Visual Studio build tools for the first run.

## First Test

1. Start the app with `npm start`.
2. Confirm the Shell tab opens PowerShell.
3. Click Codex. If `codex` is on PATH, it should launch in the embedded terminal.
4. Click Claude. If `claude` is on PATH, it should launch in the embedded terminal.

## Notes

This first pass intentionally treats Codex and Claude Code as terminal programs. That is the reliable path for their interactive TUI modes. A later pass can add non-interactive run panels using `codex exec --json` and `claude -p --output-format stream-json`.

## Troubleshooting

If Windows just installed Node.js and `npm` is not recognized, close and reopen your terminal so PATH refreshes.

If Electron says it failed to install correctly, run:

```powershell
npm install
```

The launcher removes `ELECTRON_RUN_AS_NODE` before starting Electron so the app can run from Codex-like environments that set that flag.

