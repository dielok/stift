const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extractFunction(source, name, nextName) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(`function ${nextName}(`, start + 1);
  assert.ok(start >= 0, `missing function: ${name}`);
  assert.ok(end > start, `missing boundary after function: ${name}`);
  return source.slice(start, end).trim();
}

describe('Editor-Auswahl', () => {
  it('behält die native Auswahl, malt sie aber im Textspiegel in beiden Themes', () => {
    const mirrorSelectionRules = [...html.matchAll(/\.editor-selection\{([^}]*)\}/g)]
      .map((match) => match[1]);
    assert.ok(mirrorSelectionRules.length >= 2, 'light and dark mirror selection styles should exist');
    for (const rule of mirrorSelectionRules.slice(-2)) {
      const background = rule.match(/background:([^;}]+)/)?.[1];
      assert.ok(background, 'mirror selection should have a visible background');
      assert.doesNotMatch(background, /^transparent$/i);
      assert.doesNotMatch(background, /rgba?\([^)]*,\s*0(?:\.0+)?\s*\)$/i);
    }

    const hiddenNativeSelection = html.match(/\.body-input::selection,\s*body\.dark \.body-input::selection\{([^}]*)\}/)?.[1];
    assert.ok(hiddenNativeSelection, 'native selection paint should be overridden in both themes');
    assert.match(hiddenNativeSelection, /background:transparent!important/);
    assert.match(hiddenNativeSelection, /color:transparent!important/);

    const updateHighlight = extractFunction(
      [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)][1][1],
      'updateHighlight',
      'updatePreview',
    );
    assert.match(updateHighlight, /selectionRange=\{start:body\.selectionStart,end:body\.selectionEnd\}/,
      'the native textarea range should still drive the mirrored selection');
  });

  it('ordnet die native Auswahl denselben Markdown-Zeichen im Textspiegel zu', () => {
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    const renderer = scripts[1][1];
    const functions = [
      extractFunction(renderer, 'escapeHtml', 'highlightCode'),
      extractFunction(renderer, 'listLineMatch', 'renderHighlightLine'),
      extractFunction(renderer, 'paint', 'inlineHighlight'),
      extractFunction(renderer, 'inlineHighlight', 'highlightCodeLine'),
      extractFunction(renderer, 'highlightCodeLine', 'renderHighlightLine'),
      extractFunction(renderer, 'renderHighlightLine', 'updateHighlight'),
      extractFunction(renderer, 'updateHighlight', 'updatePreview'),
    ];
    const value = 'before\n```js\nconst target = "literal";\n```\nafter target';
    const start = value.indexOf('target');
    const end = value.lastIndexOf('after') + 'after'.length;
    const body = {
      value,
      selectionStart: start,
      selectionEnd: end,
      scrollHeight: 200,
      style: {},
    };
    const styledText = { innerHTML: '' };
    const context = vm.createContext({
      body,
      prefs: { focusMode: 'standard' },
      focusRange: null,
      selectionRange: { start: 0, end: 0 },
      $: () => styledText,
      getComputedStyle: () => ({ fontSize: '19px' }),
    });

    vm.runInContext(`${functions.join('\n')}\nupdateHighlight();`, context);

    const selectedText = [...styledText.innerHTML.matchAll(
      /<span class="[^"]*\beditor-selection\b[^"]*">([\s\S]*?)<\/span>/g,
    )].map((match) => match[1]).join('');
    const decodedSelectedText = selectedText
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    assert.equal(decodedSelectedText, value.slice(start, end));
  });

  it('teilt Textarea und Textspiegel die Layoutmaße und Scrollposition', () => {
    const sharedRule = html.match(/\.body-highlight,\.body-input\{([^}]*)\}/)?.[1];
    assert.ok(sharedRule, 'textarea and text mirror should share a base layout rule');
    for (const property of [
      'font-family', 'font-size', 'line-height', 'letter-spacing',
      'white-space', 'overflow-wrap', 'tab-size', 'padding', 'border',
    ]) {
      assert.match(sharedRule, new RegExp(`(?:^|;)${property}:`), `${property} should be shared`);
    }
    const scrollHandler = html.match(/body\.addEventListener\('scroll',\(\)=>\{([^}]*)\}\)/)?.[1];
    assert.ok(scrollHandler, 'textarea scrolling should synchronize the mirrored text layer');
    assert.match(scrollHandler, /\$\('#styledText'\)\.scrollTop=body\.scrollTop/);
    assert.match(scrollHandler, /\$\('#styledText'\)\.scrollLeft=body\.scrollLeft/);
  });
});
