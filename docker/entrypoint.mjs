import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const children = new Set();
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
  }, 4000).unref();
}

function run(name, command, args, env = process.env) {
  const child = spawn(command, args, { stdio: 'inherit', env });
  children.add(child);
  child.on('error', error => {
    console.error(name + ':', error.message);
    stop(1);
  });
  child.on('close', (code, signal) => {
    children.delete(child);
    if (!stopping) {
      console.error(name + ' beendet:', signal || code);
      stop(1);
    }
  });
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

async function waitForIcecast() {
  for (let attempt = 0; attempt < 20 && !stopping; attempt++) {
    try {
      const response = await fetch('http://127.0.0.1:8000/', { signal: AbortSignal.timeout(400) });
      await response.body?.cancel();
      return;
    } catch { await new Promise(resolve => setTimeout(resolve, 300)); }
  }
  if (!stopping) throw new Error('Icecast antwortet nicht auf Port 8000.');
}

try {
  const radioEnvironment = { ...process.env };
  if (process.env.RADIO_MODE !== 'demo') {
    const helper = '/opt/monkeyboard/start';
    const runtime = await mkdtemp(join(tmpdir(), 'audiocontainer-'));
    radioEnvironment.MONKEYBOARD_DATA_DIR = await mkdtemp(join(tmpdir(), 'monkeyboard.'));
    if (process.env.RADIO_CONFIG_DIR) {
      radioEnvironment.MONKEYBOARD_FREQUENCIES_FILE = join(process.env.RADIO_CONFIG_DIR, 'dab-frequencies.txt');
    }
    await access(helper, constants.X_OK).catch(() => {
      throw new Error('Ausführbarer Monkeyboard-Launcher fehlt unter monkeyboard/start.');
    });
    const sourceFile = join(runtime, 'source.secret');
    const configFile = join(runtime, 'icecast.xml');
    const password = () => randomBytes(24).toString('hex');
    const sourcePassword = password();
    const template = await readFile(new URL('./icecast.xml', import.meta.url), 'utf8');
    const config = template.replace('__SOURCE_PASSWORD__', sourcePassword)
      .replace('__RELAY_PASSWORD__', password())
      .replace('__ADMIN_PASSWORD__', password())
      .replace('__RUNTIME_DIR__', runtime);
    await writeFile(sourceFile, sourcePassword, { mode: 0o600 });
    await writeFile(configFile, config, { mode: 0o600 });
    run('Monkeyboard', helper, [], radioEnvironment);
    run('Icecast', 'icecast2', ['-c', configFile]);
    await waitForIcecast();
    if (!stopping) {
      run('FFmpeg', '/bin/sh', ['/app/docker/capture.sh'], {
        ...process.env, ICECAST_PORT: '8000', ICECAST_SOURCE_PASSWORD_FILE: sourceFile
      });
    }
  }
  if (!stopping) run('Radio-API', process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], radioEnvironment);
} catch (error) {
  console.error(error.message);
  stop(1);
}
