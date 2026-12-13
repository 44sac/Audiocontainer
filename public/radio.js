const get = id => document.getElementById(id);
const clock = get('clock');
const clockFormat = new Intl.DateTimeFormat('de-DE', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function updateClock() {
  const time = clockFormat.format(new Date());
  clock.textContent = time;
  clock.dateTime = time;
}

updateClock();
setInterval(updateClock, 1000);
const programmes = get('programmes');
const status = get('status');
const signal = get('signal');
const audio = get('audio');
const catalogStatus = get('catalog-status');
const editor = get('editor');
const station = get('station');
const internetName = get('internet-name');
const streamUrl = get('stream-url');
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
let internetPlayback = null;

const isInternet = preset => preset.streamUrl !== undefined;
const editorName = () => isInternet(editing) ? internetName.value.trim() : station.value;

const logoCatalog = new Map();
const logoKey = name => name.normalize('NFKD').toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '');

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
    play.setAttribute('aria-label', preset.name);
    const label = document.createElement('span');
    label.textContent = preset.name;
    const imageUrl = preset.logoHidden ? '' : preset.logo || logoCatalog.get(logoKey(preset.name))?.image;
    if (imageUrl) {
      const image = document.createElement('img');
      image.alt = '';
      image.referrerPolicy = 'no-referrer';
      label.hidden = true;
      image.addEventListener('error', () => {
        image.remove();
        label.hidden = false;
      }, { once: true });
      image.src = imageUrl;
      play.append(image);
    }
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
    const internet = isInternet(preset);
    const available = internet ? Boolean(preset.streamUrl) : names.has(preset.name.normalize());
    play.disabled = !available || Boolean(internet ? busy : changing);
    play.title = available ? '' : internet ? 'Stream-Adresse unter Bearbeiten eintragen' : 'Sender fehlt in der Suchlaufliste';
    const active = internetPlayback ? internetPlayback.id === preset.id : current?.selected === preset.id
      && current.signal?.name.normalize() === preset.name.normalize();
    play.setAttribute('aria-pressed', String(active));
  });
  const info = internetPlayback ? null : current?.signal;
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

function clearAudio() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

function applyStatus(next) {
  if (current && next.revision < current.revision) return;
  if (!internetPlayback && next.scanning && !current?.scanning) {
    clearAudio();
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

function playAudio() {
  const stream = audio.src;
  audio.play().catch(failure => {
    if (audio.src !== stream) return;
    if (failure.name === 'NotAllowedError') status.textContent = 'Wiedergabe antippen.';
    else if (failure.name !== 'AbortError') status.textContent = 'Stream derzeit nicht abspielbar.';
  });
}

audio.addEventListener('error', () => {
  if (audio.getAttribute('src')) status.textContent = 'Stream derzeit nicht abspielbar.';
});

async function select(preset) {
  if (isInternet(preset)) {
    if (!preset.streamUrl) return;
    internetPlayback = preset;
    audio.loop = false;
    audio.src = preset.streamUrl;
    status.textContent = preset.name;
    renderStatus();
    playAudio();
    return;
  }
  busy = true;
  renderStatus();
  status.textContent = 'Senderwechsel läuft …';
  try {
    const next = await api('station', 'POST', { id: preset.id });
    internetPlayback = null;
    applyStatus(next);
    streamFrom(next);
    status.textContent = next.mode === 'demo' ? 'Testton'
      : next.confirmation === 'sent' ? 'Umschaltbefehl gesendet' : '';
    playAudio();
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
  const internet = isInternet(preset);
  get('dab-fields').hidden = internet;
  get('internet-fields').hidden = !internet;
  station.disabled = internet;
  internetName.disabled = !internet;
  streamUrl.disabled = !internet;
  if (internet) {
    internetName.value = preset.name;
    streamUrl.value = preset.streamUrl;
  } else {
    const names = new Set((catalog ?? []).map(({ name }) => name));
    const options = Array.from(names, name => new Option(name, name));
    if (!names.has(preset.name)) options.unshift(new Option(preset.name + ' (nicht gefunden)', preset.name));
    station.replaceChildren(...options);
    station.value = preset.name;
  }
  syncLogoChoice();
  editor.showModal();
}

function syncLogoChoice() {
  const sameStation = isInternet(editing) || editorName() === editing.name;
  removeLogo.checked = sameStation && editing.logoHidden;
  renderLogoChoice();
}

function renderLogoChoice() {
  const name = editorName();
  const chosen = logoCatalog.get(logoKey(name));
  const hasManualLogo = (isInternet(editing) || name === editing.name) && Boolean(editing.logo);
  const hasUpload = Boolean(logo.files[0]);
  removeLogo.disabled = hasUpload;
  get('remove-logo-option').hidden = !chosen && !hasManualLogo;
  get('logo-credit').hidden = !chosen || hasUpload || removeLogo.checked || hasManualLogo;
}

station.addEventListener('change', syncLogoChoice);
internetName.addEventListener('input', renderLogoChoice);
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
    const name = editorName();
    const upload = logo.files[0];
    const hidden = !upload && removeLogo.checked;
    const previousLogo = (isInternet(preset) || name === preset.name) && !hidden ? preset.logo : '';
    const image = upload ? await readLogo(upload) : previousLogo;
    const values = { name, color: get('color').value, logo: image, logoHidden: hidden };
    if (isInternet(preset)) values.streamUrl = streamUrl.value.trim();
    presets = await api('presets/' + preset.id, 'PUT', values);
    const index = presets.findIndex(entry => entry.id === preset.id);
    if (internetPlayback?.id === preset.id) {
      const updated = presets[index];
      if (internetPlayback.streamUrl !== updated.streamUrl) {
        clearAudio();
        internetPlayback = null;
        if (current?.signal) streamFrom(current);
        status.textContent = current?.signal ? '' : 'Wähle ein Programm.';
      } else {
        internetPlayback = updated;
        status.textContent = updated.name;
      }
    }
    get('tile-colors').href = '/radio-presets.css?v=' + Date.now();
    editor.close();
    renderTiles();
    programmes.children[index].lastElementChild.focus();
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
