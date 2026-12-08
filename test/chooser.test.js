import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { start } from '../src/mock.js';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const data = vm.runInNewContext(`${read('keymap.js')}; ${read('shellhelp.js')}; ({NG_KEYMAP, NG_LOCKKEYS, NG_LEDS, NG_SHELLHELP})`);
const COLOURS = [[255, 80, 0], [0, 220, 60], [40, 80, 255]];

function page() {
  const dom = new JSDOM(read('device.html'), { url: 'http://localhost/device.html' });
  const { document } = dom.window;
  const demo = /** @type {any} */ (start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, lockColors: COLOURS, ledMap: data.NG_LEDS, help: data.NG_SHELLHELP }));
  assert.ok(demo);
  return { document, demo };
}

test('the Apps chooser lists the other pages of the group and Locks, and goes to the page that is tapped', () => {
  const { document, demo } = page();
  const opener = /** @type {HTMLElement} */ (document.querySelector('.chooser-open'));
  assert.ok(opener, 'a button beside the Apps layer button');
  assert.equal(document.querySelector('.chooser'), null);
  opener.click();
  const items = [...document.querySelectorAll('.chooser [role=menuitem]')].map((e) => e.textContent);
  assert.deepEqual(items, ['Maven Tools', 'MS Teams', 'Outlook', 'Slides', 'Browser', 'Debug IDE', 'Locks', 'Dashes', 'Quotes', 'Rare marks', 'Logic', 'More']);
  /** @type {HTMLElement} */ (document.querySelector('.chooser .chooser-control')).click();               // More: the second screen
  const rest = [...document.querySelectorAll('.chooser [role=menuitem]')].map((e) => e.textContent);
  assert.deepEqual(rest.slice(0, 4), ['Calculus', 'Sets', 'Arithmetic', 'APL']);
  assert.equal(rest.at(-1), 'Back');
  assert.ok(rest.includes('Letters') && rest.includes('Intl') && rest.includes('Lamp bar'), 'the pages of the demo come after the Unicode pages');
  /** @type {HTMLElement} */ (document.querySelector('.chooser .chooser-control')).click();               // Back
  assert.equal(document.querySelector('.chooser [role=menuitem]')?.textContent, 'Maven Tools');
  /** @type {HTMLElement} */ (document.querySelector('.chooser [role=menuitem]:nth-child(4)')).click();      // Slides
  assert.equal(demo.state().page, 4);
  assert.equal(document.querySelector('.chooser'), null, 'the list closes when a page is chosen');
});

test('the dots open and close the list, and a page change closes it', () => {
  const { document, demo } = page();
  const opener = /** @type {HTMLElement} */ (document.querySelector('.chooser-open'));
  opener.click();
  assert.ok(document.querySelector('.chooser'));
  assert.equal(opener.getAttribute('aria-expanded'), 'true');
  opener.click();
  assert.equal(document.querySelector('.chooser'), null);
  opener.click();
  demo.go(2);
  assert.equal(document.querySelector('.chooser'), null);
});
