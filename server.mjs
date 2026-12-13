import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';
import { monkeyboardTuner, scanMonkeyboard } from './receiver.mjs';
import { createPresetStore, readCatalog, readText, validatePreset } from './stations.mjs';

const demo = process.env.RADIO_MODE === 'demo';
const bind = process.env.RADIO_BIND || '127.0.0.1';
const port = Number(process.env.RADIO_PORT || 9910);

const presets = createPresetStore(demo);
const dataDirectory = process.env.MONKEYBOARD_DATA_DIR;
const controlPort = Number(process.env.MONKEYBOARD_PORT || 20000);
const tune = demo ? async () => true : monkeyboardTuner(controlPort, process.env.MONKEYBOARD_TUNE_ACK);
const icecast = new URL('http://127.0.0.1:' + Number(process.env.ICECAST_PORT || 8000) + '/live.mp3');
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/radio.js', ['radio.js', 'text/javascript; charset=utf-8']],
  ['/radio.css', ['radio.css', 'text/css; charset=utf-8']],
  ['/station-logos.json', ['station-logos.json', 'application/json; charset=utf-8']]
].map(([path, [file, type]]) => [path, { type, body: readFileSync(new URL('./public/' + file, import.meta.url)) }]));

let selected = null;
let confirmation = null;
let switching = false;
let scanning = false;
let scanError = null;
let revision = 0;
const streamPath = demo ? '/radio/demo.wav' : '/radio/live.mp3';

function catalog() {
  return demo ? presets.demoCatalog() : readCatalog(dataDirectory);
}

function signal() {
  if (!selected) return null;
  let bitrate = null;
  let strength = null;
  if (!demo && dataDirectory) {
    const rate = /^(\d+) kbit\/s$/.exec(readText(join(dataDirectory, 'rate.txt'))?.trim() || '');
    const raw = readText(join(dataDirectory, 'strength.txt'))?.trim() || '';
    const field = /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
    bitrate = rate ? Number(rate[1]) : null;
    strength = field <= 100 ? field : null;
  }
  return { name: selected.name, bitrate, strength };
}

function status() {
  return { mode: demo ? 'demo' : 'hardware', selected: selected?.id ?? null, confirmation, switching,
    scanning, scanError, revision, streamPath, signal: signal() };
}

function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function error(code, message) {
  throw Object.assign(new Error(message), { status: code });
}

async function readJson(req, limit = 1024) {
  if (req.headers['sec-fetch-site'] === 'cross-site') error(403, 'Anfrage aus einer anderen Website.');
  if ((req.headers['content-type'] || '').split(';')[0] !== 'application/json') error(415, 'JSON erforderlich.');
  if (Number(req.headers['content-length'] || 0) > limit) error(413, 'Anfrage zu groß.');
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    text += chunk;
    if (text.length > limit) { req.resume(); error(413, 'Anfrage zu groß.'); }
  }
  try { return JSON.parse(text); } catch { error(400, 'Ungültiges JSON.'); }
}

async function selection(req, res) {
  const input = await readJson(req);
  const preset = presets.entries().find(entry => entry.id === input?.id && entry.streamUrl === undefined);
  if (!preset) error(404, 'Unbekannter Programmplatz.');
  if (switching || scanning) error(409, 'Das Monkeyboard ist bereits beschäftigt.');
  const available = catalog();
  if (!available) error(409, 'Die Senderliste ist noch nicht verfügbar.');
  const station = available.find(entry => entry.name.normalize() === preset.name.normalize());
  if (!station) error(409, 'Der Sender fehlt in der aktuellen Suchlaufliste. Bearbeite die Kachel.');
  switching = true;
  try {
    const verified = await tune(station.index);
    selected = { id: preset.id, ...station };
    confirmation = demo ? 'simulated' : verified ? 'acknowledged' : 'sent';
    revision += 1;
  } catch (failure) {
    console.error('Sendersteuerung:', failure.message);
    selected = null;
    confirmation = null;
    error(502, 'Der Empfänger konnte nicht zuverlässig umgeschaltet werden.');
  } finally { switching = false; }
  json(res, 200, status());
}

async function startScan(req, res) {
  await readJson(req);
  if (demo || !dataDirectory) error(409, 'Für den Suchlauf ist ein Monkeyboard mit freigegebenen Statusdateien erforderlich.');
  if (switching || scanning) error(409, 'Das Monkeyboard ist bereits beschäftigt.');
  scanning = true;
  scanError = null;
  selected = null;
  confirmation = null;
  revision += 1;
  scanMonkeyboard(controlPort).catch(failure => {
    console.error('DAB-Suchlauf:', failure.message);
    scanError = {
      'ERR scan stop': 'Die Wiedergabe konnte vor dem Suchlauf nicht gestoppt werden.',
      'ERR scan start': 'Das Monkeyboard hat den Suchlauf nicht gestartet.',
      'ERR scan status': 'Das Monkeyboard hat während des Suchlaufs keinen gültigen Status geliefert.',
      'ERR scan list': 'Die Senderliste konnte nach dem Suchlauf nicht gelesen oder gespeichert werden.',
      'ERR scan timeout': 'Der Suchlauf wurde nicht innerhalb von 165 Sekunden abgeschlossen.'
    }[failure.message] || 'Der Suchlauf konnte nicht bestätigt werden.';
  }).finally(() => { scanning = false; });
  json(res, 202, status());
}

async function updatePreset(req, res, id) {
  const input = await readJson(req, 180000);
  const preset = presets.entries().find(entry => entry.id === id);
  if (!preset) error(404, 'Unbekannter Programmplatz.');
  const internet = preset.streamUrl !== undefined;
  const values = validatePreset(input, internet);
  if (!values) error(400, internet
    ? 'Prüfe Name, Farbe, Logo und die HTTP- oder HTTPS-Adresse des Streams.'
    : 'Sendername, Farbe oder Logo ist ungültig. Logos dürfen maximal 128 KiB groß sein.');
  if (!internet && values.name !== preset.name && !catalog()?.some(entry => entry.name === values.name)) {
    error(409, 'Der gewählte Sender ist in der aktuellen Suchlaufliste nicht verfügbar.');
  }
  presets.update(id, values);
  json(res, 200, presets.entries());
}

function demoAudio(station) {
  const rate = 16000, frames = rate * 2, size = frames * 4;
  const wave = Buffer.alloc(44 + size);
  wave.write('RIFF', 0); wave.writeUInt32LE(36 + size, 4); wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(2, 22);
  wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 4, 28);
  wave.writeUInt16LE(4, 32); wave.writeUInt16LE(16, 34); wave.write('data', 36); wave.writeUInt32LE(size, 40);
  const frequency = 330 + presets.demoCatalog().findIndex(entry => entry.index === station.index) * 55;
  for (let frame = 0; frame < frames; frame++) {
    const envelope = Math.min(1, frame / 400, (frames - frame) / 400);
    const sample = Math.round(envelope * 2700 * Math.sin(2 * Math.PI * frequency * frame / rate));
    wave.writeInt16LE(sample, 44 + frame * 4);
    wave.writeInt16LE(sample, 46 + frame * 4);
  }
  return wave;
}

async function stream(res) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 4000);
  res.once('close', () => controller.abort());
  let upstream;
  try { upstream = await fetch(icecast, { redirect: 'error', signal: controller.signal }); }
  catch { error(503, 'Icecast ist derzeit nicht erreichbar.'); }
  finally { clearTimeout(deadline); }
  if (!upstream.ok || !upstream.body || !/^audio\/mpeg\b/i.test(upstream.headers.get('content-type') || '')) {
    await upstream.body?.cancel();
    error(503, 'Der MP3-Stream ist noch nicht verfügbar.');
  }
  res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'X-Accel-Buffering': 'no' });
  await pipeline(Readable.fromWeb(upstream.body), res);
}

async function route(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (req.method === 'POST' && path === '/api/radio/station') {
    await selection(req, res);
    return;
  }
  if (req.method === 'POST' && path === '/api/radio/scan') return startScan(req, res);
  const presetId = /^\/api\/radio\/presets\/([a-z0-9-]{1,24})$/.exec(path)?.[1];
  if (req.method === 'PUT' && presetId) return updatePreset(req, res, presetId);
  if (req.method !== 'GET') error(405, 'Methode nicht unterstützt.');
  if (path === '/api/radio/presets') return json(res, 200, presets.entries());
  if (path === '/api/radio/catalog') return json(res, 200, { stations: catalog() });
  if (path === '/radio-presets.css') {
    res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
    res.end(presets.entries().map(({ color }, index) => '.tile[data-slot="' + index + '"] { --tile-color: ' + color + '; }').join('\n'));
    return;
  }
  if (path === '/api/health') return json(res, 200, { ok: true, mode: status().mode });
  if (path === '/api/radio/stations') return json(res, 200, presets.entries().filter(entry => entry.streamUrl === undefined).map(({ id, name }) => ({ id, name })));
  if (path === '/api/radio/status') return json(res, 200, status());
  if (path === streamPath) {
    if (!selected) error(409, 'Wähle zuerst ein Programm.');
    if (!demo) return stream(res);
    const wave = demoAudio(selected);
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wave.length });
    res.end(wave);
    return;
  }
  const file = files.get(path);
  if (!file) error(404, 'Seite nicht gefunden.');
  res.writeHead(200, { 'Content-Type': file.type });
  res.end(file.body);
}

const server = createServer({ headersTimeout: 10000, requestTimeout: 15000 }, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src data: https://images.squarespace-cdn.com; connect-src 'self'; media-src 'self' https: http:; frame-ancestors 'none'; base-uri 'none'");
  route(req, res).catch(failure => {
    if (!res.headersSent && !res.destroyed) {
      json(res, failure.status || 500, { error: failure.status ? failure.message : 'Interner Fehler.' });
    } else if (!res.destroyed) res.destroy();
  });
});
server.listen(port, bind, () => console.log('Audiocontainer ' + status().mode + ' auf ' + bind + ':' + server.address().port));
