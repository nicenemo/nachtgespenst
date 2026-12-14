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

const names = (/** @type {Document} */ document) => [...document.querySelectorAll('.chooser [role=menuitem]')].map((e) => e.firstChild?.textContent ?? '');
const click = (/** @type {Element | null} */ el) => /** @type {HTMLElement} */ (el).click();
const item = (/** @type {Document} */ document, /** @type {string} */ title) => [...document.querySelectorAll('.chooser [role=menuitem]')].find((e) => e.firstChild?.textContent === title) ?? null;

test('the Apps chooser is one screen with the apps and Locks and a Back, and goes to the page that is tapped', () => {
  const { document, demo } = page();
  const opener = /** @type {HTMLElement} */ (document.querySelector('.chooser-open[data-chooser=apps]'));
  assert.ok(opener, 'a button beside the Apps layer button');
  assert.equal(document.querySelector('.chooser'), null);
  opener.click();
  assert.deepEqual(names(document), ['Maven Tools', 'MS Teams', 'Outlook', 'Slides', 'Browser', 'Debug IDE', 'Locks', '\u2190 Back']);
  click(item(document, 'Slides'));
  assert.equal(demo.state().page, 4);
  assert.equal(document.querySelector('.chooser'), null, 'the screen closes when a page is chosen');
});

test('the Num chooser has two levels: the groups with their page counts, then the pages of one group, and Back goes up', () => {
  const { document, demo } = page();
  click(document.querySelector('.chooser-open[data-chooser=num]'));
  assert.deepEqual(names(document), ['Typography', 'Maths', 'Letters', 'Symbols', '\u2190 Back']);
  assert.deepEqual([...document.querySelectorAll('.chooser small')].map((e) => e.textContent), ['5 pages', '5 pages', '4 pages', '3 pages']);
  click(item(document, 'Maths'));
  assert.deepEqual(names(document), ['Logic', 'Calculus', 'Sets', 'Arithmetic', 'APL', '\u2190 Back']);
  click(item(document, '\u2190 Back'));
  assert.deepEqual(names(document).slice(0, 2), ['Typography', 'Maths'], 'Back from a group goes to the groups');
  click(item(document, 'Maths'));
  click(item(document, 'Logic'));
  assert.equal(document.querySelector('.chooser'), null);
  const layer = data.NG_KEYMAP[demo.state().page];
  assert.equal(layer.title, 'Logic');
  assert.equal(document.querySelector('[data-slot="1"]')?.classList.contains('current'), true, 'a page of Maths is on Raise: its bar lights the Maths button');
  assert.equal(document.querySelectorAll('[data-mod]:not([hidden])').length, 0, 'the modifier row does not belong on a Unicode page');
  click(document.querySelector('.chooser-open[data-chooser=Maths]'));
  assert.deepEqual(names(document).slice(0, 2), ['Logic', 'Calculus'], 'on Raise the dots of a set open the pages of that set');
  click(item(document, '\u2190 Back'));
  assert.deepEqual(names(document).slice(0, 2), ['Typography', 'Maths']);
  click(item(document, '\u2190 Back'));
  assert.equal(document.querySelector('.chooser'), null, 'Back on the groups closes the chooser');
});

test('the Media chooser lists its pages, Nav has no chooser, and the dots open and close the screen', () => {
  const { document, demo } = page();
  const visible = (/** @type {string} */ name) => [...document.querySelectorAll(`.chooser-open[data-chooser=${name}]`)].filter((e) => !(/** @type {HTMLElement} */ (e)).hidden);
  assert.equal(visible('nav').length, 0);
  assert.equal(visible('media').length, 0, 'Media is on Lower: not among the page buttons of Base');
  click(document.querySelector('[data-layer=lower]'));
  const media = /** @type {HTMLElement} */ (visible('media')[0]);
  media.click();
  assert.ok(names(document).includes('Intl') && names(document).includes('Lamp bar') && names(document).at(-1) === '\u2190 Back');
  assert.equal(media.getAttribute('aria-expanded'), 'true');
  media.click();
  assert.equal(document.querySelector('.chooser'), null);
  media.click();
  demo.go(2);
  assert.equal(document.querySelector('.chooser'), null, 'a page change closes it');
});
