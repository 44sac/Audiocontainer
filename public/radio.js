const programmes = document.getElementById('programmes');
const status = document.getElementById('status');
const audio = document.getElementById('audio');
const token = document.getElementById('token');

async function api(path, options) {
  const response = await fetch('/api/radio/' + path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function indicate(current) {
  for (const tile of programmes.children) {
    tile.setAttribute('aria-pressed', String(tile.dataset.id === current.selected));
  }
}

async function select(station) {
  const headers = { 'Content-Type': 'application/json' };
  if (token.value.trim()) headers.Authorization = 'Bearer ' + token.value.trim();
  for (const tile of programmes.children) tile.disabled = true;
  status.textContent = 'Senderwechsel läuft …';
  try {
    const current = await api('station', { method: 'POST', headers, body: JSON.stringify({ id: station.id }) });
    indicate(current);
    audio.loop = current.mode === 'demo';
    const notice = current.mode === 'demo' ? ' · Testton'
      : current.confirmation === 'sent' ? ' · Umschaltbefehl gesendet' : '';
    audio.src = current.streamPath + '?rev=' + current.revision;
    status.textContent = station.name + notice;
    const stream = audio.src;
    audio.play().catch(failure => {
      if (audio.src !== stream) return;
      if (failure.name === 'NotAllowedError') status.textContent = station.name + notice + ' · Wiedergabe antippen';
      else if (failure.name !== 'AbortError') status.textContent = 'Stream derzeit nicht abspielbar.';
    });
  } catch (failure) { status.textContent = failure.message; }
  finally { for (const tile of programmes.children) tile.disabled = false; }
}

try {
  const [stations, current] = await Promise.all([api('stations'), api('status')]);
  for (const station of stations) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.textContent = station.name;
    tile.dataset.id = station.id;
    tile.addEventListener('click', () => select(station));
    programmes.append(tile);
  }
  indicate(current);
  status.textContent = current.mode === 'demo' ? 'Demomodus mit Testtönen. Wähle ein Programm.' : 'Wähle ein Programm.';
} catch (failure) {
  status.textContent = failure.message || 'Die Programmwahl ist derzeit nicht verfügbar.';
}
