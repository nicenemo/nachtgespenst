import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { start } from '../src/mock.js';
import { LOCKS, PAD_LOCKS, PAGES } from '../src/keylog.js';

// keymap.js is generated and defines var NG_KEYMAP, NG_LOCKKEYS and NG_LOCKCOLORS.
const data = vm.runInNewContext(`${readFileSync(new URL('../keymap.js', import.meta.url), 'utf8')}; ({NG_KEYMAP, NG_LOCKKEYS, NG_LEDS, NG_LOCKCOLORS: typeof NG_LOCKCOLORS === 'undefined' ? [] : NG_LOCKCOLORS})`);
const device = readFileSync(new URL('../demo.html', import.meta.url), 'utf8');

/** The number of the page with this title: the tests find pages by title, as the board's tools do. @param {string} title */
const pageOf = (title) => {
  const i = data.NG_KEYMAP.findIndex((/** @type {{title: string}} */ l) => l.title === title);
  assert.ok(i >= 0, title);
  return i;
};

test('the keymap has the layers of the page constants, with tiles; the demo layers come last', () => {
  assert.equal(data.NG_KEYMAP.length, LOCKS);
  assert.equal(data.NG_KEYMAP.filter((/** @type {{demo?: boolean}} */ l) => !l.demo).length, PAD_LOCKS);
  assert.ok(data.NG_KEYMAP.slice(PAD_LOCKS).every((/** @type {{demo?: boolean}} */ l) => l.demo));
  for (const l of data.NG_KEYMAP) assert.equal(l.tiles.length, l.rows * l.cols);
});
test('paging, locks and the log work on the real page', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  const click = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).click();
  click('[data-act=next]');
  assert.equal(demo.state().page, 1);
  click('[data-act=prev]');
  click('[data-act=prev]');
  assert.equal(demo.state().page, PAGES - 1, 'before the first page comes the last page');
  click('[data-act=next]');
  assert.equal(demo.state().page, 0, 'and after it the first again');
  click('[data-act=locks]');
  assert.equal(demo.state().page, LOCKS);
  click('[data-act=locks]');
  assert.equal(demo.state().page, 0);
  click('[data-act=locks]');
  assert.equal(demo.state().page, LOCKS);
  click('[data-lock="0"]');
  assert.equal(demo.state().mask, 1);
  assert.match(/** @type {HTMLImageElement} */ (document.getElementById('mockimg')).src, new RegExp(`s3-${LOCKS}-100\\.png$`, 'u'));
  assert.ok(document.querySelectorAll('#keylog .kl').length >= 2);
  click('[data-act=locks]');
  assert.equal(demo.state().page, 0);
});

test('the three pages of the lamps exist, with their titles, and show no screenshot', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  assert.equal(demo.pages, PAGES);
  const seen = /** @type {number[]} */ ([]);
  demo.onPage((p) => seen.push(p));
  demo.go(LOCKS + 1);
  demo.go(PAGES - 1);
  assert.deepEqual(seen, [LOCKS + 1, PAGES - 1]);
  assert.match(document.getElementById('mockstatus')?.textContent ?? '', new RegExp(`Page ${PAGES} of ${PAGES}: Lamp bar`, 'u'));
  assert.equal(/** @type {HTMLImageElement} */ (document.getElementById('mockimg')).style.visibility, 'hidden');
  assert.ok(demo.currentBar().every((c) => c === 0), 'the board shows no LED colour of its own there');
});

test('a key with a LED: the tile shows it, a press switches it and the LED bar lights beside the row', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  demo.go(pageOf('Media'));                                       // Media, 5 x 3: Prev Play Next / Vol- Mute Vol+ / Stop ...
  const tiles = [...document.querySelectorAll('.ktile')];
  const mute = /** @type {HTMLElement} */ (tiles[4]);
  const dot = /** @type {HTMLElement} */ (mute.querySelector('.kled'));
  assert.ok(dot, 'the Mute tile has a LED');
  assert.equal(dot.hidden, true);
  assert.equal(demo.leds(), 0n);
  assert.ok(demo.currentBar().every((c) => c === demo.currentBar()[0]), 'dark LEDs: the bar has the colour of the layer');
  mute.click();
  assert.equal(dot.hidden, false);
  assert.equal(demo.leds(), 1n << 8n, 'Mute is the LED of usage 9 of the LED page: bit 8');
  assert.equal(demo.currentBar()[1], 0xff9e9e, 'row 1 of 5, middle column: lamp 1 on the right, in the pastel colour of the Mute LED');
  assert.equal(demo.currentBar()[8], 0xff9e9e, 'and lamp 8 on the left');
  mute.click();
  assert.equal(dot.hidden, true);
  assert.equal(demo.leds(), 0n);
});

test('a Shift is a single shot: the next key that is not a modifier switches its LED off', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  demo.go(pageOf('Modifiers'));                                   // Modifiers: L Shift L Ctrl L Alt / R Shift ...
  /** @type {HTMLElement} */ (document.querySelectorAll('.ktile')[0]).click();
  assert.equal(demo.leds(), 1n << 6n, 'the Shift LED is usage 7: bit 6');
  /** @type {HTMLElement} */ (document.querySelectorAll('.ktile')[1]).click();
  assert.equal(demo.leds(), 1n << 6n, 'a Ctrl is a modifier: Shift stays');
  demo.go(0);
  /** @type {HTMLElement} */ (document.querySelectorAll('.ktile')[0]).click();
  assert.equal(demo.leds(), 0n, 'a key tile used the single shot');
});

test('the Fn button arms a single shot: an F key then switches its LED, and the button lets go', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  demo.go(pageOf('Fun'));                                         // Fun: tile 23 is F24 with the Do Not Disturb LED
  const fn = /** @type {HTMLElement} */ (document.querySelector('[data-act=fn]'));
  const f24 = /** @type {HTMLElement} */ (document.querySelectorAll('.ktile')[23]);
  f24.click();
  assert.equal(demo.leds(), 0n, 'without Fn: the plain key');
  fn.click();
  assert.ok(fn.classList.contains('armed'));
  assert.equal(fn.getAttribute('aria-pressed'), 'true');
  f24.click();
  assert.equal(demo.leds(), 1n << 7n, 'with Fn: the LED switches');
  assert.equal(fn.classList.contains('armed'), false, 'and Fn let go');
  assert.match(document.getElementById('mockstatus')?.textContent ?? '', /Do Not Disturb is on/u);
  demo.go(LOCKS);                                                 // the Locks page: Fn cannot be armed
  fn.click();
  assert.equal(fn.classList.contains('armed'), false);
});
