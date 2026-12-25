/**
 * Unified FreshTrack launcher for faculty & developers.
 * Automatically sets up .env, Node dependencies, Python ML venv + model training,
 * PostgreSQL schema/seed (when reachable), and starts both FastAPI ML (:8000)
 * and Express API (:5000) together in one terminal.
 *
 * Usage:
 *   node scripts/startAll.js
 *   node scripts/startAll.js --with-frontend
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const BACKEND_DIR = path.resolve(__dirname, '..');
const ML_DIR = path.join(BACKEND_DIR, 'ml_service');
const FRONTEND_DIR = path.resolve(BACKEND_DIR, '../frontend');
const IS_WIN = process.platform === 'win32';
const WITH_FRONTEND = process.argv.includes('--with-frontend');

const children = [];
let shuttingDown = false;

function log(prefix, msg) {
  console.log(`[${prefix}] ${msg}`);
}

function runSyncOrThrow(cmd, args, cwd, label) {
  log('Setup', `${label}...`);
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: IS_WIN && cmd.toLowerCase().endsWith('.cmd')
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}`);
  }
}

function ensureEnvFile() {
  const envPath = path.join(BACKEND_DIR, '.env');
  const examplePath = path.join(BACKEND_DIR, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    fs.copyFileSync(examplePath, envPath);
    log('Setup', 'Created backend/.env from .env.example');
  }
}

function ensureNodeModules(dir, label) {
  const nmPath = path.join(dir, 'node_modules');
  if (!fs.existsSync(nmPath)) {
    const npmCmd = IS_WIN ? 'npm.cmd' : 'npm';
    runSyncOrThrow(npmCmd, ['install'], dir, `Installing ${label} npm dependencies`);
  }
}

function findWorkingSystemPython() {
  const candidates = IS_WIN
    ? [
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python313', 'python.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python312', 'python.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python311', 'python.exe'),
        'python',
        'py'
      ]
    : ['python3', 'python'];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.includes(path.sep) && !fs.existsSync(candidate)) continue;
    const args = candidate === 'py' ? ['-3', '--version'] : ['--version'];
    const probe = spawnSync(candidate, args, { encoding: 'utf8' });
    if (probe.status === 0) {
      return {
        cmd: candidate,
        prefixArgs: candidate === 'py' ? ['-3'] : []
      };
    }
  }

  throw new Error(
    'Python 3.10+ was not found on PATH. Install Python or run via Docker (docker compose up --build).'
  );
}

function ensureMlEnvironment() {
  const venvPython = IS_WIN
    ? path.join(ML_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(ML_DIR, '.venv', 'bin', 'python');

  if (!fs.existsSync(venvPython)) {
    const sysPy = findWorkingSystemPython();
    runSyncOrThrow(
      sysPy.cmd,
      [...sysPy.prefixArgs, '-m', 'venv', '.venv'],
      ML_DIR,
      'Creating Python virtual environment for ML service'
    );
    runSyncOrThrow(
      venvPython,
      ['-m', 'pip', 'install', '-r', 'requirements.txt'],
      ML_DIR,
      'Installing FastAPI & Scikit-learn ML dependencies'
    );
  }

  const modelFile = path.join(ML_DIR, 'models', 'shelf_life_rf.joblib');
  if (!fs.existsSync(modelFile)) {
    runSyncOrThrow(
      venvPython,
      ['train_model.py'],
      ML_DIR,
      'Training Random Forest shelf-life prediction model'
    );
  }

  return venvPython;
}

async function tryInitDatabase() {
  const db = require('../src/config/db');
  try {
    await db.checkConnection();
    await db.closePool();
    runSyncOrThrow(
      process.execPath,
      ['scripts/initDb.js', '--seed-if-empty'],
      BACKEND_DIR,
      'Verifying PostgreSQL schema & demo seed data'
    );
    return true;
  } catch (err) {
    await db.closePool().catch(() => {});
    const reason =
      err?.message ||
      err?.code ||
      err?.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
      'Connection refused';
    log(
      'DB',
      `PostgreSQL is not reachable yet (${reason}). Services will still start; update DATABASE_URL in backend/.env and run "node scripts/initDb.js --seed" or use "docker compose up --build".`
    );
    return false;
  }
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', () => resolve(false))
      .once('listening', () => tester.close(() => resolve(true)))
      .listen(port, '127.0.0.1');
  });
}

async function findAvailablePort(preferredPort) {
  const base = Number(preferredPort) || 5000;
  for (let offset = 0; offset < 20; offset++) {
    const candidate = base + offset;
    if (await isPortFree(candidate)) {
      if (offset > 0) {
        log('Setup', `Port ${base} is busy; switching automatically to port ${candidate}.`);
      }
      return candidate;
    }
  }
  throw new Error(`No free port found near ${base}`);
}

function spawnService(name, cmd, args, cwd, extraEnv = {}) {
  const child = spawn(cmd, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: IS_WIN && cmd.toLowerCase().endsWith('.cmd')
  });

  const forward = (stream, isErr = false) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (line.trim()) {
          const out = `[${name}] ${line}`;
          if (isErr) console.error(out);
          else console.log(out);
        }
      }
    });
  };

  forward(child.stdout, false);
  forward(child.stderr, true);

  child.on('exit', (code) => {
    if (!shuttingDown) {
      log(name, `Exited with code ${code}. Stopping all services...`);
      shutdown(code || 0);
    }
  });

  children.push(child);
  return child;
}

async function waitForUrl(url, retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 503) return true;
    } catch {
      // Wait for service startup
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(exitCode), 300);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function main() {
  ensureEnvFile();
  ensureNodeModules(BACKEND_DIR, 'backend');

  const env = require('../src/config/env');
  const venvPython = ensureMlEnvironment();
  const dbReady = await tryInitDatabase();

  if (WITH_FRONTEND && fs.existsSync(path.join(FRONTEND_DIR, 'package.json'))) {
    ensureNodeModules(FRONTEND_DIR, 'frontend');
  }

  const preferredMlPort = Number(new URL(env.ML_SERVICE_URL).port || 8000);
  const mlPort = await findAvailablePort(preferredMlPort);
  const mlUrl = `http://127.0.0.1:${mlPort}`;
  const apiPort = await findAvailablePort(env.PORT);

  spawnService(
    'ML',
    venvPython,
    ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(mlPort)],
    ML_DIR
  );

  spawnService('API', process.execPath, ['src/server.js'], BACKEND_DIR, {
    PORT: String(apiPort),
    ML_SERVICE_URL: mlUrl
  });

  if (WITH_FRONTEND && fs.existsSync(path.join(FRONTEND_DIR, 'package.json'))) {
    const npmCmd = IS_WIN ? 'npm.cmd' : 'npm';
    spawnService('UI', npmCmd, ['run', 'dev'], FRONTEND_DIR);
  }

  await waitForUrl(`${mlUrl}/health`, 30);
  await waitForUrl(`http://127.0.0.1:${apiPort}/api/health`, 30);

  console.log('\n============================================================');
  console.log(' FreshTrack Supply Chain is Running!');
  console.log('------------------------------------------------------------');
  console.log(` Live Evaluation Console : http://localhost:${apiPort}`);
  console.log(` API Health Check        : http://localhost:${apiPort}/api/health`);
  console.log(` FastAPI ML Docs         : ${mlUrl}/docs`);
  if (WITH_FRONTEND) {
    console.log(' React Frontend          : http://localhost:5173');
  }
  console.log(` PostgreSQL Status       : ${dbReady ? 'Connected & Seeded' : 'Not Connected (update backend/.env)'}`);
  console.log(' Demo Login Password     : FreshTrack@123 (admin@freshtrack.com, farmer@freshtrack.com, ...)');
  console.log(' Postman Collection      : backend/postman/FreshTrack.postman_collection.json');
  console.log(' Press Ctrl+C to stop all services.');
  console.log('============================================================\n');
}

main().catch((err) => {
  console.error('[FreshTrack] Startup failed:', err.message);
  shutdown(1);
});
