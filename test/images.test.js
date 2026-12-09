import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const pages = readdirSync(root).filter((name) => name.endsWith('.html'));

test('every local image of every page is a file that exists', () => {
  const missing = [];
  for (const page of pages) {
    const html = readFileSync(new URL(page, root), 'utf8');
    for (const m of html.matchAll(/<img\b[^>]*?\ssrc="([^"]+)"/gu)) {
      const src = m[1] ?? '';
      if (/^(?:https?:|data:|#|\/\/)/u.test(src)) continue;
      if (!existsSync(new URL(src.split('?')[0] ?? src, root))) missing.push(`${page}: ${src}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the pages that the home page links to by number exist in the keymap of the pad', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const data = readFileSync(new URL('keymap.js', root), 'utf8');
  const layers = (data.match(/^ {2}\{title:/gmu) ?? []).length;
  const padLayers = (data.match(/^ {2}\{title:(?:(?!demo: true).)*$/gmu) ?? []).length;
  for (const m of html.matchAll(/href="device\.html#(\d+)"/gu)) {
    const n = Number(m[1]);
    assert.ok(n <= padLayers, `device.html#${n} is past the Locks page of the pad (${padLayers}); the keymap has ${layers} layers`);
  }
});
