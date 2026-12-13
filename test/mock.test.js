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
  const status = demo.currentBar();
  mute.click();
  assert.equal(dot.hidden, false);
  assert.equal(demo.leds(), 1n << 8n, 'Mute is the LED of usage 9 of the LED page: bit 8');
  assert.deepEqual(demo.currentBar(), status, 'the status display leaves the LEDs of the keys to the dots of their tiles');
  demo.ledMode('layer');                                          // the whole bar in the layer colour, with the LEDs of the keys beside their rows
  assert.equal(demo.currentBar()[1], 0xff9e9e, 'row 1 of 5, middle column: lamp 1 on the right, in the pastel colour of the Mute LED');
  assert.equal(demo.currentBar()[8], 0xff9e9e, 'and lamp 8 on the left');
  mute.click();
  assert.equal(dot.hidden, true);
  assert.equal(demo.leds(), 0n);
});
test('the Unicode Shift lights the Lower lamp, not the Shift lamp', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  const shift = () => /** @type {HTMLElement} */ ([...document.querySelectorAll('[data-pairshift]')].find((el) => !(/** @type {HTMLElement} */ (el)).hidden));
  demo.go(pageOf('Logic'));                                       // a sticky set: the Unicode Shift is a lock, the lamp is steady
  assert.equal(demo.currentBar()[4], 0);
  shift().click();
  assert.equal(demo.currentBar()[4], 0xc83200, 'Lower locked: the brown of the bottom right corner');
  assert.equal(demo.currentBar()[2], 0, 'Shift never goes to the host here, so its lamp stays dark');
  shift().click();
  assert.equal(demo.currentBar()[4], 0);
  demo.go(pageOf('Greek'));                                       // letters: a single shot, the lamp breathes
  shift().click();
  const once = demo.currentBar()[4] ?? 0;
  assert.ok(once !== 0 && once >> 16 <= 200, 'Lower armed once: a share of the brown');
  assert.equal(demo.currentBar()[2], 0);
  shift().click();                                                // undone: the breathing stops
  assert.equal(demo.currentBar()[4], 0);
  dom.window.close();
});

/** The demo on its own page, as the first tests start it. @returns {{document: Document, demo: NonNullable<ReturnType<typeof start>>}} */
function startDemo() {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  return { document, demo };
}

test('the layer bar: a tap goes to the first level of a group, a second tap turns its levels', () => {
  const { document, demo } = startDemo();
  const click = (/** @type {string} */ group) => /** @type {HTMLElement} */ (document.querySelector(`[data-group=${group}]`)).click();
  click('nav');
  assert.equal(demo.state().page, pageOf('Nav'));
  click('num');
  assert.equal(demo.state().page, pageOf('Num'));
  click('num');
  assert.equal(demo.state().page, pageOf('Digits'), 'a second tap on the active button: the next level');
  click('num');
  assert.equal(demo.state().page, pageOf('Fun'));
  click('num');
  assert.equal(demo.state().page, pageOf('Num'), 'and round again');
  click('apps');
  assert.equal(demo.state().page, 0, 'Apps: the Office page, the home of the pad');
  assert.equal(document.querySelectorAll('[data-group]').length, 4);
});

test('the modifier row is on Nav, Num, Digits and Fun only; a tap arms a modifier for the next key and a second tap undoes it', () => {
  const { document, demo } = startDemo();
  const mod = (/** @type {number} */ mask) => /** @type {HTMLButtonElement} */ (document.querySelector(`[data-mod="${mask}"]`));
  demo.go(0);                                                      // Office: no modifier row
  assert.ok(mod(2).hidden);
  demo.go(pageOf('Nav'));
  assert.equal(mod(2).hidden, false);
  mod(2).click();                                                  // Shift
  assert.ok(mod(2).classList.contains('armed'));
  assert.equal(document.querySelectorAll('#keylog .kl').length, 0, 'nothing is sent by arming it');
  mod(2).click();
  assert.equal(mod(2).classList.contains('armed'), false, 'a second tap undoes it, quickly or slowly');
  mod(2).click();
  /** @type {HTMLElement} */ (document.querySelectorAll('.ktile')[0]).click();      // the Esc tile of Nav
  assert.match(document.getElementById('keylog')?.textContent ?? '', /Shift\+/u, 'the next key tile goes out with the armed modifier');
  assert.equal(mod(2).classList.contains('armed'), false, 'and the single shot is done');
});

test('Meh and Hyper exclude the other modifiers and each other, in both directions', () => {
  const { document, demo } = startDemo();
  demo.go(pageOf('Num'));
  const mod = (/** @type {number} */ mask) => /** @type {HTMLButtonElement} */ (document.querySelector(`[data-mod="${mask}"]`));
  mod(15).click();                                                 // Hyper
  for (const other of [1, 2, 4, 8, 7]) {
    assert.ok(mod(other).classList.contains('greyed'), `${other} is greyed while Hyper is armed`);
    assert.ok(mod(other).disabled);
  }
  mod(15).click();                                                 // undone: everything usable again
  for (const m of [1, 2, 4, 8, 7, 15]) assert.equal(mod(m).classList.contains('greyed'), false);
  mod(1).click();                                                  // Ctrl: Meh and Hyper are greyed, the other single modifiers are not
  assert.ok(mod(7).classList.contains('greyed'));
  assert.ok(mod(15).classList.contains('greyed'));
  assert.equal(mod(2).classList.contains('greyed'), false);
});

test('the Fn button is in the row only on a page that has keys with a Fn function', () => {
  const { document, demo } = startDemo();
  const fn = /** @type {HTMLElement} */ (document.querySelector('[data-act=fn]'));
  demo.go(pageOf('Nav'));
  assert.ok(fn.hidden, 'no F keys on Nav: the six modifiers take the width');
  demo.go(pageOf('Fun'));
  assert.equal(fn.hidden, false);
  const widths = [...document.querySelectorAll('[data-mod]')].map((el) => Number(el.getAttribute('data-w')));
  assert.ok(widths.every((w) => w >= 40 && w <= 47), 'seven buttons of 40 to 47 px on Fun');
  demo.go(pageOf('Num'));
  const six = [...document.querySelectorAll('[data-mod]')].map((el) => Number(el.getAttribute('data-w')));
  assert.ok(six.every((w) => w >= 49 && w <= 52), `six buttons of 49 to 52 px: ${six.join(' ')}`);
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
