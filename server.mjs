import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { timingSafeEqual } from 'node:crypto';
import { monkeyboardTuner } from './receiver.mjs';

const demo = process.env.RADIO_MODE === 'demo';
const bind = process.env.RADIO_BIND || '127.0.0.1';
const port = Number(process.env.RADIO_PORT || 9910);
const tokenFile = process.env.RADIO_TOKEN_FILE;
const token = tokenFile ? readFileSync(tokenFile, 'utf8').trim() : '';
if (tokenFile && token.length < 24) throw new Error('Das Steuerungs-Token benötigt mindestens 24 Zeichen.');
if (!demo && bind !== '127.0.0.1' && !token) throw new Error('Für eine LAN-Bindung ist RADIO_TOKEN_FILE erforderlich.');

const stationsFile = process.env.RADIO_STATIONS || new URL(demo ? './stations.example.json' : './stations.json', import.meta.url);
const stations = JSON.parse(readFileSync(stationsFile, 'utf8'));
if (!Array.isArray(stations) || stations.length !== 5 || new Set(stations.map(station => station?.id)).size !== 5
  || stations.some(station => !/^[a-z0-9-]{1,24}$/.test(station?.id || '')
    || typeof station.name !== 'string' || !station.name.trim() || station.name.length > 64
    || !Number.isSafeInteger(station.dabIndex) || station.dabIndex < 0 || station.dabIndex > 65535)) {
  throw new Error('Es werden fünf Stationen mit eindeutiger ID, Name und gültigem DAB-Index erwartet.');
}
const tune = demo ? async () => true
  : monkeyboardTuner(Number(process.env.MONKEYBOARD_PORT || 20000), process.env.MONKEYBOARD_TUNE_ACK);
const icecast = new URL('http://127.0.0.1:' + Number(process.env.ICECAST_PORT || 8000) + '/live.mp3');
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/radio.js', ['radio.js', 'text/javascript; charset=utf-8']],
  ['/radio.css', ['radio.css', 'text/css; charset=utf-8']]
].map(([path, [file, type]]) => [path, { type, body: readFileSync(new URL('./public/' + file, import.meta.url)) }]));

let selected = null;
let confirmation = null;
let switching = false;
let revision = 0;
const streamPath = demo ? '/radio/demo.wav' : '/radio/live.mp3';

function status() {
  return { mode: demo ? 'demo' : 'hardware', selected: selected?.id ?? null, confirmation, switching, revision, streamPath };
}

function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function error(code, message) {
  throw Object.assign(new Error(message), { status: code });
}

function authorize(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') error(403, 'Anfrage aus einer anderen Website.');
  if (!token) return;
  const expected = Buffer.from('Bearer ' + token);
  const actual = Buffer.from(req.headers.authorization || '');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) error(401, 'Steuerungs-Token erforderlich.');
}

async function selection(req, res) {
  authorize(req);
  if ((req.headers['content-type'] || '').split(';')[0] !== 'application/json') error(415, 'JSON erforderlich.');
  if (Number(req.headers['content-length'] || 0) > 1024) error(413, 'Anfrage zu groß.');
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    text += chunk;
    if (text.length > 1024) { req.resume(); error(413, 'Anfrage zu groß.'); }
  }
  let input;
  try { input = JSON.parse(text); } catch { error(400, 'Ungültiges JSON.'); }
  const station = stations.find(entry => entry.id === input?.id);
  if (!station) error(404, 'Unbekannter Programmplatz.');
  if (switching) error(409, 'Ein Senderwechsel läuft bereits.');
  switching = true;
  try {
    const verified = await tune(station.dabIndex);
    selected = station;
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

function demoAudio(station) {
  const rate = 16000, frames = rate * 2, size = frames * 4;
  const wave = Buffer.alloc(44 + size);
  wave.write('RIFF', 0); wave.writeUInt32LE(36 + size, 4); wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(2, 22);
  wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 4, 28);
  wave.writeUInt16LE(4, 32); wave.writeUInt16LE(16, 34); wave.write('data', 36); wave.writeUInt32LE(size, 40);
  const frequency = 330 + stations.indexOf(station) * 55;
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
  if (req.method !== 'GET') error(405, 'Methode nicht unterstützt.');
  if (path === '/api/health') return json(res, 200, { ok: true, mode: status().mode });
  if (path === '/api/radio/stations') return json(res, 200, stations.map(({ id, name }) => ({ id, name })));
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
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  route(req, res).catch(failure => {
    if (!res.headersSent && !res.destroyed) {
      json(res, failure.status || 500, { error: failure.status ? failure.message : 'Interner Fehler.' });
    } else if (!res.destroyed) res.destroy();
  });
});
server.listen(port, bind, () => console.log('Audiocontainer ' + status().mode + ' auf ' + bind + ':' + server.address().port));
