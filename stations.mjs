import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const configRoot = process.env.RADIO_CONFIG_DIR || fileURLToPath(new URL('./.radio-config', import.meta.url));

export function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function validName(value) {
  return typeof value === 'string' && value === value.trim() && value.length > 0
    && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value);
}

function validLogo(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || value.length > 174800) return false;
  const image = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!image) return false;
  const data = Buffer.from(image[2], 'base64');
  if (data.length > 128 * 1024 || data.toString('base64') !== image[2]) return false;
  if (image[1] === 'png') return data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  if (image[1] === 'jpeg') return data.subarray(0, 3).toString('hex') === 'ffd8ff';
  return data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP';
}

export function validatePreset(input) {
  if (!validName(input?.name) || typeof input.color !== 'string'
      || !/^#[0-9a-f]{6}$/i.test(input.color) || !validLogo(input.logo)) return null;
  return { name: input.name, color: input.color.toLowerCase(), logo: input.logo };
}

export function createPresetStore(demo) {
  const example = new URL('./stations.example.json', import.meta.url);
  const localSeed = new URL('./stations.json', import.meta.url);
  const seed = JSON.parse(readText(process.env.RADIO_STATIONS || (demo ? example : localSeed)) ?? readFileSync(example, 'utf8'));
  if (!Array.isArray(seed) || seed.length !== 5 || new Set(seed.map(item => item?.id)).size !== 5
      || seed.some(item => typeof item?.id !== 'string' || !/^[a-z0-9-]{1,24}$/.test(item.id) || !validName(item.name)
        || (demo && (!Number.isSafeInteger(item.dabIndex) || item.dabIndex < 0 || item.dabIndex > 65535)))) {
    throw new Error('Es werden fünf gültige Programmplätze mit eindeutigen IDs erwartet.');
  }
  const path = resolve(configRoot, demo ? 'demo-presets.json' : 'presets.json');
  const saved = readText(path);
  let entries = seed.map(({ id, name }) => ({ id, name, color: '#245b66', logo: '' }));
  if (saved !== null) {
    const data = JSON.parse(saved);
    const valid = Array.isArray(data) && data.length === entries.length && entries.every(({ id }, index) =>
      data[index]?.id === id && validatePreset(data[index]));
    if (!valid) throw new Error('Die gespeicherten Programmplätze sind ungültig.');
    entries = data.map(item => ({ id: item.id, ...validatePreset(item) }));
  }
  return {
    entries: () => entries,
    demoCatalog: () => seed.map(({ name, dabIndex }) => ({ name, index: dabIndex })),
    update(id, values) {
      const updated = entries.map(entry => entry.id === id ? { id, ...values } : entry);
      mkdirSync(dirname(path), { recursive: true });
      const temporary = path + '.' + process.pid + '.tmp';
      writeFileSync(temporary, JSON.stringify(updated, null, 2) + '\n');
      renameSync(temporary, path);
      entries = updated;
    }
  };
}

// Band III frequencies in kHz, in the order used by GetFrequency() (indices 0–40).
const bandIII = [
  174928, 176640, 178352, 180064, 181936, 183648, 185360, 187072, 188928, 190640,
  192352, 194064, 195936, 197648, 199360, 201072, 202928, 204640, 206352, 208064,
  209936, 210096, 211648, 213360, 215072, 216928, 217088, 218640, 220352, 222064,
  223936, 224096, 225648, 227360, 229072, 230784, 232496, 234208, 235776, 237488, 239200
];

export function readCatalog(directory) {
  if (!directory) return null;
  const list = readText(join(directory, 'list.txt'));
  if (list === null) return null;
  return list.split(/\r?\n/).flatMap(line => {
    const withFrequency = /^(\d+)\t(-?\d+)\t(.+)$/.exec(line);
    const legacy = withFrequency ? null : /^(\d+)\s+(.+)$/.exec(line);
    if (!withFrequency && !legacy) return [];
    const index = Number((withFrequency ?? legacy)[1]);
    const name = (withFrequency?.[3] ?? legacy[2]).trim();
    if (index > 65535 || !validName(name)) return [];
    const frequencyKHz = withFrequency ? bandIII[Number(withFrequency[2])] ?? null : null;
    return [{ index, frequencyKHz, name }];
  });
}
