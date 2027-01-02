// The published pages say the same as the sources: the same elements with the same attributes, and the same text.
import { minifyPage } from '../scripts/minify-page.mjs';
import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const root = new URL('..', import.meta.url);

/** The elements in their order, each with its attributes. @param {Document} page */
const elementsOf = (page) => [...page.querySelectorAll('*')].map((e) => `${e.localName} ${[...e.attributes]
  .filter((a) => a.name !== 'style').map((a) => `${a.name}=${a.value.replace(/\s+/g, ' ').trim()}`).sort().join(' ')}`);

/** The title and the text as a reader sees them, without scripts and styles; white space between the tags of the head is no text. @param {Document} page */
const textOf = (page) => {
  for (const code of page.querySelectorAll('script, style')) code.remove();
  return [page.title, page.body.textContent?.replace(/\s+/g, ' ').trim()];
};

for (const file of (await readdir(root)).filter((name) => name.endsWith('.html'))) {
  test(`${file} says the same after minifying`, async () => {
    const source = await readFile(new URL(file, root), 'utf8');
    const before = new JSDOM(source).window.document;
    const after = new JSDOM(await minifyPage(source)).window.document;
    assert.deepEqual(elementsOf(after), elementsOf(before));
    assert.deepEqual([...after.querySelectorAll('pre')].map((e) => e.textContent), [...before.querySelectorAll('pre')].map((e) => e.textContent));
    assert.deepEqual(textOf(after), textOf(before));
  });
}
