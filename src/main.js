const { app, BrowserWindow, ipcMain, shell } = require('electron');
const childProcess = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

let pty = null;
let ptyLoadError = null;

try {
  pty = require('@homebridge/node-pty-prebuilt-multiarch');
} catch (firstError) {
  try {
    pty = require('node-pty');
  } catch (secondError) {
    ptyLoadError = secondError || firstError;
  }
}

const sessions = new Map();
let mainWindow = null;

const PROFILES = {
  shell: {
    label: os.platform() === 'win32' ? 'PowerShell' : 'Shell',
    command: os.platform() === 'win32' ? 'powershell.exe' : process.env.SHELL || 'bash',
    args: []
  },
  cmd: {
    label: 'Command Prompt',
    command: 'cmd.exe',
    args: [],
    windowsOnly: true
  },
  codex: {
    label: 'Codex',
    command: 'codex',
    args: []
  },
  claude: {
    label: 'Claude Code',
    command: 'claude',
    args: []
  }
};

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 760,
    minHeight: 480,
    backgroundColor: '#111418',
    title: 'Command Wrapper',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    for (const session of sessions.values()) {
      session.process.kill();
    }
    sessions.clear();
    mainWindow = null;
  });
}

function isTrustedSender(event) {
  return mainWindow && event.sender.id === mainWindow.webContents.id;
}

function assertTrustedSender(event) {
  if (!isTrustedSender(event)) {
    throw new Error('Rejected IPC call from an untrusted sender.');
  }
}

function getProfile(profileId, override) {
  if (profileId === 'custom') {
    if (!override || typeof override.command !== 'string' || !override.command.trim()) {
      throw new Error('Custom profile requires a command.');
    }

    return {
      label: override.label || override.command,
      command: override.command.trim(),
      args: Array.isArray(override.args) ? override.args.map(String) : []
    };
  }

  const profile = PROFILES[profileId];
  if (!profile) {
    throw new Error(`Unknown terminal profile: ${profileId}`);
  }

  if (profile.windowsOnly && os.platform() !== 'win32') {
    throw new Error(`${profile.label} is only available on Windows.`);
  }

  return profile;
}

function getWorkingDirectory(cwd) {
  if (typeof cwd === 'string' && cwd.trim()) {
    return cwd;
  }

  return app.getPath('home');
}

function getPtyEnvironment() {
  return {
    ...process.env,
    TERM: process.env.TERM || 'xterm-256color',
    COLORTERM: process.env.COLORTERM || 'truecolor',
    FORCE_COLOR: process.env.FORCE_COLOR || '1'
  };
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

ipcMain.handle('terminal:listProfiles', (event) => {
  assertTrustedSender(event);

  return Object.entries(PROFILES)
    .filter(([, profile]) => !profile.windowsOnly || os.platform() === 'win32')
    .map(([id, profile]) => ({
      id,
      label: profile.label,
      command: profile.command
    }));
});

ipcMain.handle('terminal:create', (event, request = {}) => {
  assertTrustedSender(event);

  if (!pty) {
    const detail = ptyLoadError ? ptyLoadError.message : 'Unknown node-pty load error.';
    throw new Error(`PTY support is not available. Run npm install and restart the app. ${detail}`);
  }

  const profile = getProfile(request.profileId || 'shell', request.custom);
  const cols = Number.isInteger(request.cols) ? request.cols : 100;
  const rows = Number.isInteger(request.rows) ? request.rows : 30;
  const cwd = getWorkingDirectory(request.cwd);
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  const ptyProcess = pty.spawn(profile.command, profile.args, {
    name: 'xterm-256color',
    cols,
    rows,
    cwd,
    env: getPtyEnvironment()
  });

  sessions.set(id, {
    id,
    label: profile.label,
    command: profile.command,
    process: ptyProcess
  });

  ptyProcess.onData((data) => {
    sendToRenderer('terminal:data', { id, data });
  });

  ptyProcess.onExit(({ exitCode, signal }) => {
    sessions.delete(id);
    sendToRenderer('terminal:exit', { id, exitCode, signal });
  });

  return {
    id,
    pid: ptyProcess.pid,
    label: profile.label,
    command: profile.command,
    cwd
  };
});

ipcMain.on('terminal:write', (event, { id, data }) => {
  assertTrustedSender(event);

  const session = sessions.get(id);
  if (session && typeof data === 'string') {
    session.process.write(data);
  }
});

ipcMain.on('terminal:resize', (event, { id, cols, rows }) => {
  assertTrustedSender(event);

  const session = sessions.get(id);
  if (!session || !Number.isInteger(cols) || !Number.isInteger(rows)) {
    return;
  }

  session.process.resize(Math.max(cols, 2), Math.max(rows, 1));
});

ipcMain.handle('terminal:kill', (event, id) => {
  assertTrustedSender(event);

  const session = sessions.get(id);
  if (!session) {
    return false;
  }

  session.process.kill();
  sessions.delete(id);
  return true;
});

ipcMain.handle('terminal:checkCommand', (event, command) => {
  assertTrustedSender(event);

  if (typeof command !== 'string' || !command.trim()) {
    return { ok: false, path: null };
  }

  const lookup = os.platform() === 'win32' ? 'where.exe' : 'command';
  const args = os.platform() === 'win32' ? [command] : ['-v', command];

  return new Promise((resolve) => {
    const child = childProcess.spawn(lookup, args, {
      windowsHide: true,
      shell: os.platform() !== 'win32'
    });
    let output = '';

    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
    });

    child.on('error', () => {
      resolve({ ok: false, path: null });
    });

    child.on('close', (code) => {
      const firstLine = output.split(/\r?\n/).find(Boolean) || null;
      resolve({ ok: code === 0 && Boolean(firstLine), path: firstLine });
    });
  });
});

ipcMain.handle('app:openExternal', (event, url) => {
  assertTrustedSender(event);

  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return false;
  }

  shell.openExternal(url);
  return true;
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

