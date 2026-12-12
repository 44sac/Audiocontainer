import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const historicalRoot = process.argv[2];
if (!historicalRoot) {
  throw new Error('Aufruf: node Test/Archiv/frequenz.mjs PFAD_ZUM_CHECKOUT_24b70f7');
}
const { readCatalog } = await import(pathToFileURL(resolve(historicalRoot, 'stations.mjs')));
const board = mkdtempSync(join(tmpdir(), 'audiocontainer-frequenz-test-'));
try {
  const list = join(board, 'list.txt');
  writeFileSync(list, '7\t29\tSWR3\n13 DLF\n');
  assert.deepEqual(readCatalog(board), [
    { index: 7, frequencyKHz: 222064, name: 'SWR3' },
    { index: 13, frequencyKHz: null, name: 'DLF' }
  ]);
  writeFileSync(list, '2\t-1\tDLF\n42\t0\tSWR3\n');
  assert.deepEqual(readCatalog(board), [
    { index: 2, frequencyKHz: null, name: 'DLF' },
    { index: 42, frequencyKHz: 174928, name: 'SWR3' }
  ]);
  console.log('Historische Frequenzzuordnung und alte Senderlisten geprüft.');
} finally {
  rmSync(board, { recursive: true, force: true });
}
