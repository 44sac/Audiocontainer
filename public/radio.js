const get = id => document.getElementById(id);
const programmes = get('programmes');
const status = get('status');
const signal = get('signal');
const audio = get('audio');
const catalogStatus = get('catalog-status');
const editor = get('editor');
const station = get('station');
const logo = get('logo');
const removeLogo = get('remove-logo');
const editorStatus = get('editor-status');
const save = get('save');
let presets = [];
let catalog = null;
let catalogKey;
let current = null;
let editing = null;
let busy = false;

const logoCatalog = new Map();
const logoKey = name => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');

const logoCatalogReady = fetch('/station-logos.json').then(response => {
  if (!response.ok) return [];
  return response.json();
}).then(entries => {
  for (const entry of entries) {
    for (const name of entry.names) logoCatalog.set(logoKey(name), entry);
  }
}).catch(() => {});

async function api(path, method = 'GET', data) {
  const options = method === 'GET' ? undefined : {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  };
  const response = await fetch('/api/radio/' + path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function renderTiles() {
  const tiles = presets.map((preset, index) => {
    const tile = document.createElement('div');
    tile.className = 'tile';
    tile.dataset.slot = index;

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'programme';
    play.setAttribute('aria-pressed', 'false');
    const imageUrl = preset.logoHidden ? '' : preset.logo || logoCatalog.get(logoKey(preset.name))?.image;
    if (imageUrl) {
      const image = document.createElement('img');
      image.alt = '';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = imageUrl;
      play.append(image);
    }
    const label = document.createElement('span');
    label.textContent = preset.name;
    play.append(label);
    play.addEventListener('click', () => select(preset));

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'edit';
    edit.textContent = 'Bearbeiten';
    edit.setAttribute('aria-label', 'Kachel ' + (index + 1) + ' bearbeiten');
    edit.addEventListener('click', () => openEditor(preset));
    tile.append(play, edit);
    return tile;
  });
  programmes.replaceChildren(...tiles);
  renderStatus();
}

function renderCatalog() {
  const rows = (catalog ?? []).map(({ index, name }) => {
    const row = document.createElement('tr');
    row.insertCell().textContent = index;
    row.insertCell().textContent = name;
    return row;
  });
  get('catalog-rows').replaceChildren(...rows);
  get('catalog-table').hidden = !rows.length;
}

function renderStatus() {
  const changing = busy || current?.switching || current?.scanning;
  const names = new Set((catalog ?? []).map(({ name }) => name.normalize()));
  Array.from(programmes.children).forEach((tile, index) => {
    const preset = presets[index];
    const play = tile.firstElementChild;
    const available = names.has(preset.name.normalize());
    play.disabled = !available || Boolean(changing);
    play.title = available ? '' : 'Sender fehlt in der Suchlaufliste';
    play.setAttribute('aria-pressed', String(current?.selected === preset.id
      && current.signal?.name.normalize() === preset.name.normalize()));
  });
  const info = current?.signal;
  signal.hidden = !info;
  signal.textContent = info ? [
    info.name,
    'Bitrate ' + (info.bitrate === null ? '—' : info.bitrate + ' kbit/s'),
    'Feldstärke ' + (info.strength === null ? '—' : info.strength + ' %')
  ].join(' · ') : '';
  catalogStatus.textContent = current?.scanning ? 'Suchlauf läuft …'
    : current?.scanError || (catalog === null ? 'Die Senderliste wird vorbereitet …'
      : catalog.length ? catalog.length + ' Sender' : 'Keine Sender gefunden.');
}

function applyStatus(next) {
  if (current && next.revision < current.revision) return;
  if (next.scanning && !current?.scanning) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    status.textContent = 'Nach dem Suchlauf ein Programm wählen.';
  }
  current = next;
  renderStatus();
}

async function refresh() {
  const [next, result] = await Promise.all([api('status'), api('catalog')]);
  const key = JSON.stringify(result.stations);
  if (key !== catalogKey) {
    catalogKey = key;
    catalog = result.stations;
    renderCatalog();
  }
  applyStatus(next);
}

function streamFrom(next) {
  audio.loop = next.mode === 'demo';
  audio.src = next.streamPath + '?rev=' + next.revision;
}

async function select(preset) {
  busy = true;
  renderStatus();
  status.textContent = 'Senderwechsel läuft …';
  try {
    const next = await api('station', 'POST', { id: preset.id });
    applyStatus(next);
    streamFrom(next);
    status.textContent = next.mode === 'demo' ? 'Testton'
      : next.confirmation === 'sent' ? 'Umschaltbefehl gesendet' : '';
    const stream = audio.src;
    audio.play().catch(failure => {
      if (audio.src !== stream) return;
      if (failure.name === 'NotAllowedError') status.textContent = 'Wiedergabe antippen.';
      else if (failure.name !== 'AbortError') status.textContent = 'Stream derzeit nicht abspielbar.';
    });
  } catch (failure) {
    status.textContent = failure.message;
  } finally {
    busy = false;
    renderStatus();
  }
}

function openEditor(preset) {
  editing = preset;
  get('preset-form').reset();
  editorStatus.textContent = '';
  get('color').value = preset.color;
  const names = new Set((catalog ?? []).map(({ name }) => name));
  const options = Array.from(names, name => new Option(name, name));
  if (!names.has(preset.name)) options.unshift(new Option(preset.name + ' (nicht gefunden)', preset.name));
  station.replaceChildren(...options);
  station.value = preset.name;
  syncLogoChoice();
  editor.showModal();
}

function syncLogoChoice() {
  const sameStation = station.value === editing.name;
  removeLogo.checked = sameStation && editing.logoHidden;
  renderLogoChoice();
}

function renderLogoChoice() {
  const chosen = logoCatalog.get(logoKey(station.value));
  const hasManualLogo = station.value === editing.name && Boolean(editing.logo);
  const hasUpload = Boolean(logo.files[0]);
  removeLogo.disabled = hasUpload;
  get('remove-logo-option').hidden = !chosen && !hasManualLogo;
  get('logo-credit').hidden = !chosen || hasUpload || removeLogo.checked || hasManualLogo;
  if (chosen) {
    get('logo-source').href = chosen.source;
    get('logo-attribution').textContent = chosen.credit ? ' · ' + chosen.credit : '';
  }
}

station.addEventListener('change', syncLogoChoice);
logo.addEventListener('change', renderLogoChoice);
removeLogo.addEventListener('change', renderLogoChoice);

function readLogo(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 128 * 1024) {
    throw new Error('Das Logo muss PNG, JPEG oder WebP sein und darf maximal 128 KiB groß sein.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result));
    reader.addEventListener('error', () => reject(new Error('Das Logo konnte nicht gelesen werden.')));
    reader.readAsDataURL(file);
  });
}

get('cancel').addEventListener('click', () => editor.close());
get('preset-form').addEventListener('submit', async event => {
  event.preventDefault();
  const preset = editing;
  save.disabled = true;
  editorStatus.textContent = '';
  try {
    const name = station.value;
    const upload = logo.files[0];
    const hidden = !upload && removeLogo.checked;
    const previousLogo = name === preset.name && !hidden ? preset.logo : '';
    const image = upload ? await readLogo(upload) : previousLogo;
    presets = await api('presets/' + preset.id, 'PUT', {
      name, color: get('color').value, logo: image, logoHidden: hidden
    });
    get('tile-colors').href = '/radio-presets.css?v=' + Date.now();
    editor.close();
    renderTiles();
    programmes.children[presets.findIndex(entry => entry.id === preset.id)].lastElementChild.focus();
  } catch (failure) {
    editorStatus.textContent = failure.message;
  } finally {
    save.disabled = false;
  }
});

async function poll() {
  try {
    if (!presets.length) {
      [presets] = await Promise.all([api('presets'), refresh(), logoCatalogReady]);
      renderTiles();
      if (current.signal) streamFrom(current);
      status.textContent = current.mode === 'demo' ? 'Demomodus mit Testtönen.'
        : current.signal ? '' : 'Wähle ein Programm.';
    } else {
      await refresh();
    }
  } catch (failure) {
    if (!presets.length) status.textContent = failure.message;
    else catalogStatus.textContent = 'Status momentan nicht verfügbar.';
  } finally {
    setTimeout(poll, 2500);
  }
}
poll();
