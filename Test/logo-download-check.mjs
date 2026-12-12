import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const logos = JSON.parse(readFileSync(new URL('../public/station-logos.json', import.meta.url), 'utf8'));
const names = process.argv.length > 2 ? process.argv.slice(2) : ['SWR3', 'Deutschlandfunk', 'Radio Bob!'];
const key = name => name.normalize('NFKD').toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '');

for (const name of names) {
  const logo = logos.find(entry => entry.names.some(alias => key(alias) === key(name)));
  assert.ok(logo, name + ': kein zugeordnetes Logo');
  const response = await fetch(logo.image, {
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { 'User-Agent': 'Audiocontainer-Test (https://github.com/44sac/Audiocontainer)' }
  });
  try {
    assert.equal(response.status, 200, name + ': HTTP ' + response.status);
    assert.match(response.headers.get('content-type') || '', /^image\//, name);
    console.log(name + ': ' + response.headers.get('content-type'));
  } finally {
    await response.body?.cancel();
  }
}
