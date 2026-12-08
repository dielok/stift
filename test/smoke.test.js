const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');

test('Renderer, main and preload JavaScript parse', () => {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0, 'index.html should contain renderer scripts');
  scripts.forEach((match, index) => {
    assert.doesNotThrow(
      () => new vm.Script(match[1], { filename: `index.html inline script ${index + 1}` }),
    );
  });
  assert.doesNotThrow(() => new vm.Script(main, { filename: 'main.js' }));
  assert.doesNotThrow(() => new vm.Script(preload, { filename: 'preload.js' }));
});

test('Database document normalization accepts valid documents and rejects malformed data', () => {
  const match = main.match(/function normalizeDatabaseDocs\(value\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'main.js should define normalizeDatabaseDocs');
  const normalizeDatabaseDocs = vm.runInNewContext(`(${match[0]})`);
  const [document] = normalizeDatabaseDocs([
    { id: 'doc-1', body: 'Text', updated: '123', filePath: 7 },
  ]);
  assert.equal(document.id, 'doc-1');
  assert.equal(document.body, 'Text');
  assert.equal(document.updated, 123);
  assert.equal(document.filePath, null);
  assert.throws(() => normalizeDatabaseDocs({}), /Dokumentliste/);
  assert.throws(() => normalizeDatabaseDocs([null]), /ungültiges Dokument/);
});

test('Preload IPC channels have corresponding main-process handlers', () => {
  const channels = [...preload.matchAll(/ipcRenderer\.(?:invoke|send|on)\('([^']+)'/g)]
    .map((match) => match[1]);
  assert.ok(channels.length > 0, 'preload should expose IPC channels');
  for (const channel of channels) {
    assert.ok(main.includes(`'${channel}'`), `missing main-process channel: ${channel}`);
  }
});

test('Core editor surfaces are present in the renderer', () => {
  for (const id of ['body', 'styledText', 'preview', 'docs', 'recentBtn', 'prefsBtn']) {
    assert.ok(html.includes(`id="${id}"`), `missing editor element: ${id}`);
  }
});
