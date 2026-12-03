import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webPageCss } from '../src/lib/webPageColoursModel.ts';

test('the page behind the web app takes the chrome colour and scheme', () => {
  assert.equal(webPageCss('#242526', 'dark'), 'html, body { background-color: #242526; color-scheme: dark; }');
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /installWebPageColours\(p\.chrome, scheme\);\n\s+\}, \[p\.chrome, scheme\]\);/);
  const source = readFileSync(new URL('../src/lib/webPageColours.ts', import.meta.url), 'utf8');
  assert.match(source, /meta\[name="theme-color"\]/);
});
