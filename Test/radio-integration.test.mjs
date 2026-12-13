import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const preset = {
  name: 'SWR3',
  color: '#005577',
  logo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9l5b8AAAAASUVORK5CYII='
};

test('Senderwahl ohne Token, Suchlauf, Kachelspeicherung und Demo-Audio', { timeout: 15000 }, async t => {
  const work = mkdtempSync(join(tmpdir(), 'audiocontainer-test-'));
  const board = join(work, 'board');
  mkdirSync(board);
  const config = join(work, 'config');
  mkdirSync(config);
  const oldPresets = JSON.parse(readFileSync(join(root, 'stations.example.json'), 'utf8'))
    .map(({ id, name }) => ({ id, name, color: '#245b66', logo: '', logoHidden: false }));
  writeFileSync(join(config, 'presets.json'), JSON.stringify(oldPresets));
  const writeBoard = (file, value) => writeFileSync(join(board, file), value);
  writeBoard('list.txt', '7 SWR3\n13 DLF\n');
  let lastCommand;
  let scanSocket;
  const tuner = createServer(socket => {
    socket.setEncoding('utf8');
    let command = '';
    socket.on('data', chunk => {
      command += chunk;
      if (!command.includes('\n')) return;
      lastCommand = command.trim();
      if (lastCommand === 'S') {
        scanSocket = socket;
        return;
      }
      writeBoard('rate.txt', '96 kbit/s\n');
      writeBoard('strength.txt', '82\n');
      socket.end('OK ' + lastCommand + '\n');
    });
  });
  let app;
  let base;
  async function stop() {
    if (!app || app.exitCode !== null || app.signalCode !== null) return;
    const exited = once(app, 'exit');
    app.kill();
    await exited;
  }
  t.after(async () => {
    await stop();
    scanSocket?.destroy();
    tuner.close();
    rmSync(work, { recursive: true, force: true });
  });

  tuner.listen(0, '127.0.0.1');
  await once(tuner, 'listening');
  async function start(mode) {
    app = spawn(process.execPath, ['server.mjs'], {
      cwd: root,
      env: {
        ...process.env,
        RADIO_MODE: mode,
        RADIO_BIND: '127.0.0.1',
        RADIO_PORT: '0',
        RADIO_STATIONS: join(root, 'stations.example.json'),
        RADIO_CONFIG_DIR: join(work, 'config'),
        RADIO_TOKEN_FILE: join(work, 'nonexistent-legacy-secret'),
        MONKEYBOARD_DATA_DIR: board,
        MONKEYBOARD_PORT: String(tuner.address().port),
        MONKEYBOARD_TUNE_ACK: '^OK [0-9]+'
      },
      stdio: ['ignore', 'pipe', 'inherit']
    });
    const [output] = await Promise.race([
      once(app.stdout, 'data'),
      once(app, 'exit').then(([code]) => { throw new Error('Audiocontainer vorzeitig beendet: ' + code); })
    ]);
    const port = output.toString().match(/:(\d+)\s*$/)?.[1];
    assert.ok(port);
    base = 'http://127.0.0.1:' + port;
  }

  const get = path => fetch(base + path, { signal: AbortSignal.timeout(4000) });
  const put = (path, method, data, headers) => fetch(base + '/api/radio/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(4000)
  });
  const read = async path => (await get('/api/radio/' + path)).json();
  const select = headers => put('station', 'POST', { id: 'p1' }, headers);

  async function waitFor(readValue, matches) {
    for (let i = 0; i < 50; i++) {
      const current = await readValue();
      if (matches(current)) return current;
      await delay(25);
    }
    throw new Error('Erwarteter Zustand blieb aus.');
  }

  await start('hardware');
  const html = await (await get('/')).text();
  assert.match(html, /<h1>DAB-Monkeyboard<\/h1>/);
  assert.match(html, /<details class="catalog">/);
  assert.doesNotMatch(html, /id="token"|id="scan"/);
  const initial = await read('presets');
  assert.equal(initial.length, 6);
  assert.deepEqual(initial.slice(0, 5), oldPresets);
  const internetId = initial[5].id;
  assert.equal(initial[5].streamUrl, '');
  assert.equal((await read('stations')).length, 5);
  assert.equal((await put('station', 'POST', { id: internetId })).status, 404);
  const internet = { name: 'Webradio', color: '#aabbcc', logo: '', streamUrl: 'https://radio.example/live.mp3' };
  const path = 'presets/' + internetId;
  assert.equal((await put(path, 'PUT', { ...internet, streamUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await put(path, 'PUT', { ...internet, streamUrl: 'http://user:pass@radio.example/live' })).status, 400);
  assert.equal((await put(path, 'PUT', internet, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await put(path, 'PUT', internet)).status, 200);
  assert.deepEqual((await read('catalog')).stations, [{ index: 7, name: 'SWR3' }, { index: 13, name: 'DLF' }]);
  assert.equal((await select({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal(lastCommand, undefined);
  assert.equal((await select()).status, 409);
  assert.equal((await put('presets/p1', 'PUT', { ...preset, name: 'Unbekannt' })).status, 409);
  assert.equal((await put('presets/p1', 'PUT', { ...preset, color: ['#005577'] })).status, 400);
  assert.equal((await put('presets/p1', 'PUT', preset, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await put('presets/p1', 'PUT', preset)).status, 200);
  assert.match(await (await get('/radio-presets.css')).text(), /#005577/);
  const picked = await select();
  assert.equal(picked.status, 200);
  assert.equal(lastCommand, '7');
  assert.deepEqual((await picked.json()).signal, { name: 'SWR3', bitrate: 96, strength: 82 });

  let scanning = await put('scan', 'POST', {});
  assert.equal(scanning.status, 202);
  assert.equal((await scanning.json()).scanning, true);
  assert.equal((await select()).status, 409);
  await waitFor(() => scanSocket, Boolean);
  writeBoard('list.txt', '2 DLF\n42 SWR3\n');
  scanSocket.end('OK scan\n');
  scanSocket = null;
  await waitFor(() => read('status'), state => !state.scanning);
  assert.equal((await select()).status, 200);
  assert.equal(lastCommand, '42');

  scanning = await put('scan', 'POST', {});
  assert.equal(scanning.status, 202);
  await waitFor(() => scanSocket, Boolean);
  scanSocket.end('ERR scan start\n');
  scanSocket = null;
  const failed = await waitFor(() => read('status'), state => !state.scanning);
  assert.equal(failed.scanError, 'Das Monkeyboard hat den Suchlauf nicht gestartet.');
  assert.equal((await select()).status, 200);
  assert.equal(lastCommand, '42');

  await stop();
  await start('hardware');
  const restored = await read('presets');
  assert.deepEqual(restored[0], { id: 'p1', ...preset, logoHidden: false });
  assert.deepEqual(restored[5], { id: internetId, ...internet, logoHidden: false });
  assert.equal((await put(path, 'PUT', { ...internet, streamUrl: '' })).status, 200);
  assert.equal((await read('presets'))[5].streamUrl, '');
  assert.equal((await select()).status, 200);
  assert.equal(lastCommand, '42');

  await stop();
  await start('demo');
  assert.equal((await select()).status, 200);
  const wave = await get('/radio/demo.wav');
  assert.equal(wave.headers.get('content-type'), 'audio/wav');
  assert.equal(Buffer.from(await wave.arrayBuffer()).toString('ascii', 0, 4), 'RIFF');
});
