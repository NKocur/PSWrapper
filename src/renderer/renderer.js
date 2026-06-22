const terminalHost = document.getElementById('terminalHost');
const sessionTitle = document.getElementById('sessionTitle');
const sessionDetail = document.getElementById('sessionDetail');
const commandStatus = document.getElementById('commandStatus');
const newSessionButton = document.getElementById('newSession');
const killSessionButton = document.getElementById('killSession');
const profileButtons = Array.from(document.querySelectorAll('.profile-button'));

let term = null;
let fitAddon = null;
let activeSession = null;
let activeProfile = 'shell';

function getTerminalConstructors() {
  const TerminalCtor = window.Terminal;
  const FitAddonCtor = window.FitAddon && window.FitAddon.FitAddon;

  if (!TerminalCtor || !FitAddonCtor) {
    throw new Error('xterm.js assets are missing. Run npm install before starting the app.');
  }

  return { TerminalCtor, FitAddonCtor };
}

function setStatus(detail, options = {}) {
  sessionDetail.textContent = detail;
  commandStatus.textContent = options.commandStatus || '';
  commandStatus.classList.toggle('missing', Boolean(options.missing));
}

function setActiveProfile(profileId) {
  activeProfile = profileId;
  profileButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.profile === profileId);
  });
}

function terminalSize() {
  if (!term) {
    return { cols: 100, rows: 30 };
  }

  fitAddon.fit();
  return { cols: term.cols, rows: term.rows };
}

async function checkProfileCommand(profileId) {
  if (profileId === 'shell') {
    commandStatus.classList.remove('missing');
    commandStatus.textContent = '';
    return { ok: true, path: null };
  }

  const command = profileId === 'codex' ? 'codex' : 'claude';
  const result = await window.terminalApi.checkCommand(command);

  if (result.ok) {
    commandStatus.classList.remove('missing');
    commandStatus.textContent = result.path;
  } else {
    commandStatus.classList.add('missing');
    commandStatus.textContent = `${command} was not found on PATH`;
  }

  return result;
}

async function createSession(profileId = activeProfile) {
  if (activeSession) {
    await window.terminalApi.kill(activeSession.id);
    activeSession = null;
  }

  setActiveProfile(profileId);
  sessionTitle.textContent = profileId === 'codex' ? 'Codex' : profileId === 'claude' ? 'Claude Code' : 'Shell';
  setStatus('Starting terminal...');

  if (term) {
    term.dispose();
    terminalHost.textContent = '';
  }

  const { TerminalCtor, FitAddonCtor } = getTerminalConstructors();

  term = new TerminalCtor({
    cursorBlink: true,
    convertEol: true,
    fontFamily: 'Cascadia Mono, Consolas, Menlo, monospace',
    fontSize: 14,
    lineHeight: 1.16,
    scrollback: 5000,
    theme: {
      background: '#0b0f14',
      foreground: '#edf2f7',
      cursor: '#3fbf9f',
      selectionBackground: '#2e4658'
    }
  });

  fitAddon = new FitAddonCtor();
  term.loadAddon(fitAddon);
  term.open(terminalHost);
  term.focus();

  const availability = await checkProfileCommand(profileId);
  if (availability && availability.ok === false) {
    const command = profileId === 'codex' ? 'codex' : 'claude';
    const message = `${command} was not found on PATH. Install it or open the app from a terminal where ${command} is available.`;
    term.writeln(message);
    setStatus(message, { missing: true });
    return;
  }

  const size = terminalSize();
  activeSession = await window.terminalApi.create({
    profileId,
    cols: size.cols,
    rows: size.rows
  });

  setStatus(`${activeSession.command} running in ${activeSession.cwd}`);

  term.onData((data) => {
    if (activeSession) {
      window.terminalApi.write(activeSession.id, data);
    }
  });
}

function resizeActiveSession() {
  if (!activeSession || !term || !fitAddon) {
    return;
  }

  const size = terminalSize();
  window.terminalApi.resize(activeSession.id, size.cols, size.rows);
}

window.terminalApi.onData(({ id, data }) => {
  if (activeSession && id === activeSession.id && term) {
    term.write(data);
  }
});

window.terminalApi.onExit(({ id, exitCode, signal }) => {
  if (!activeSession || id !== activeSession.id || !term) {
    return;
  }

  const message = signal ? `Process exited from ${signal}` : `Process exited with code ${exitCode}`;
  term.writeln('');
  term.writeln(`[${message}]`);
  setStatus(message);
  activeSession = null;
});

profileButtons.forEach((button) => {
  button.addEventListener('click', () => {
    createSession(button.dataset.profile).catch((error) => {
      setStatus(error.message, { missing: true });
      if (term) {
        term.writeln(error.message);
      }
    });
  });
});

newSessionButton.addEventListener('click', () => {
  createSession(activeProfile).catch((error) => {
    setStatus(error.message, { missing: true });
  });
});

killSessionButton.addEventListener('click', async () => {
  if (!activeSession) {
    return;
  }

  await window.terminalApi.kill(activeSession.id);
  activeSession = null;
  setStatus('Session killed.');
});

window.addEventListener('resize', () => {
  window.requestAnimationFrame(resizeActiveSession);
});

createSession('shell').catch((error) => {
  setStatus(error.message, { missing: true });
  terminalHost.textContent = error.message;
});




