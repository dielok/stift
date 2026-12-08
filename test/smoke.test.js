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
  assert.equal(document.createdAt, 123);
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

function extractFunction(source, name, nextName) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(`function ${nextName}(`, start + 1);
  assert.ok(start >= 0, `missing function: ${name}`);
  assert.ok(end > start, `missing boundary after function: ${name}`);
  return source.slice(start, end).trim();
}

test('Font size preference is not wired as a boolean switch', () => {
  assert.match(html, /modal\.querySelectorAll\('\[role="switch"\]\[data-pref\]'\)/);
  assert.doesNotMatch(html, /modal\.querySelectorAll\('\[data-pref\]'\)/);
});

test('Configured font size remains effective on narrow windows', () => {
  assert.match(html, /\.body-highlight,\.body-input\{[^}]*font-size:var\(--editor-font-size/);
  assert.match(html, /\.preview\{[^}]*font-size:var\(--editor-font-size/);
  assert.doesNotMatch(html, /\.body-input,\.preview\{font-size:\d+px\}/);
});

test('The mirrored selection stays transparent in dark mode', () => {
  const rules = [...html.matchAll(/body\.dark \.editor-selection\{([^}]*)\}/g)]
    .map((match) => match[1]);
  assert.ok(rules.length > 0, 'dark mode should define editor selection styling');
  for (const rule of rules) assert.match(rule, /background:transparent/);
});

test('Fenced code remains literal Markdown text in the preview', () => {
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)][1][1];
  const highlighterSource = extractFunction(script, 'highlightCode', 'md');
  const markdownSource = extractFunction(script, 'md', 'sentenceAt');
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const context = vm.createContext({ escapeHtml });
  context.highlightCode = vm.runInContext(`(${highlighterSource})`, context);
  const markdown = vm.runInContext(`(${markdownSource})`, context);
  const rendered = markdown('```js\n**not bold** _not italic_ <tag>\n```');
  assert.match(rendered, /<pre class="code-block"><code class="language-js">/);
  assert.match(rendered, /\*\*not bold\*\*/);
  assert.match(rendered, /_not italic_/);
  assert.match(rendered, /&lt;tag&gt;/);
  assert.doesNotMatch(rendered, /<strong>|<em>/);
});
