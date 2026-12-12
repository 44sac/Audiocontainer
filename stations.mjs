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
      || !/^#[0-9a-f]{6}$/i.test(input.color) || !validLogo(input.logo)
      || (input.logoHidden !== undefined && typeof input.logoHidden !== 'boolean')) return null;
  return { name: input.name, color: input.color.toLowerCase(), logo: input.logo,
    logoHidden: !input.logo && input.logoHidden === true };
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
  let entries = seed.map(({ id, name }) => ({ id, name, color: '#245b66', logo: '', logoHidden: false }));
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

export function readCatalog(directory) {
  if (!directory) return null;
  const list = readText(join(directory, 'list.txt'));
  if (list === null) return null;
  return list.split(/\r?\n/).flatMap(line => {
    const entry = /^(\d+)\s+(.+)$/.exec(line);
    if (!entry || Number(entry[1]) > 65535) return [];
    const name = entry[2].trim();
    return validName(name) ? [{ index: Number(entry[1]), name }] : [];
  });
}
