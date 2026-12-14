import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { start } from '../src/mock.js';
import { LOCKS, PAD_LOCKS, PAGES } from '../src/keylog.js';

// keymap.js is generated and defines var NG_KEYMAP, NG_LOCKKEYS and NG_LOCKCOLORS.
const data = vm.runInNewContext(`${readFileSync(new URL('../keymap.js', import.meta.url), 'utf8')}; ({NG_KEYMAP, NG_LOCKKEYS, NG_LEDS, NG_CHARNAMES, NG_LOCKCOLORS: typeof NG_LOCKCOLORS === 'undefined' ? [] : NG_LOCKCOLORS})`);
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
test('Lower and Raise: once for the next tile (the lamp breathes), two quick taps lock it, both together are Adjust', () => {
  const { document, demo } = startDemo();
  const layer = (/** @type {string} */ k) => /** @type {HTMLElement} */ (document.querySelector(`[data-layer=${k}]`)).click();
  const tile = (/** @type {number} */ i) => /** @type {HTMLElement} */ (document.querySelectorAll('.ktile')[i]).click();
  const lastLine = () => [...document.querySelectorAll('#keylog .kl.down')].at(-1)?.textContent ?? '';
  demo.go(pageOf('Logic'));
  assert.equal(demo.currentBar()[4], 0);
  layer('lower');
  const once = demo.currentBar()[4] ?? 0;
  assert.ok(once !== 0 && once >> 16 <= 200, 'Lower armed once: a share of the brown of its corner');
  assert.ok(document.querySelector('[data-layer=lower]')?.classList.contains('once'));
  tile(1);                                                         // there exists; with Lower: there does not exist
  assert.match(lastLine(), /U\+2204/u);
  assert.equal(demo.currentBar()[4], 0, 'the tile used it up');
  tile(1);
  assert.match(lastLine(), /U\+2203/u, 'and the next tile is plain again');
  layer('lower');
  layer('lower');                                                  // two quick taps: locked, steady
  assert.equal(demo.currentBar()[4], 0xc83200);
  tile(1);
  tile(1);
  assert.match(lastLine(), /U\+2204/u, 'locked: every tile');
  layer('lower');
  assert.equal(demo.currentBar()[4], 0, 'a third tap ends it');
  demo.go(pageOf('Digits'));
  layer('raise');
  assert.ok((demo.currentBar()[0] ?? 0) !== 0, 'Raise: lamp 0');
  tile(1);
  assert.match(lastLine(), /U\+2077/u, 'the 7 with Raise: the superscript seven');
  layer('lower');
  layer('raise');
  assert.equal(demo.currentBar()[4], 0, 'Lower and Raise together light Adjust alone');
  assert.ok((demo.currentBar()[5] ?? 0) !== 0);
  tile(1);
  assert.match(lastLine(), /U\+2087/u, 'Adjust: the subscript seven');
  demo.go(pageOf('Num'));                                          // the host's NumLock is off (no LED lit): the tile sends Home itself
  tile(1);
  assert.match(lastLine(), /Home/iu);
  layer('lower');
  tile(1);
  assert.match(lastLine(), /key 0x24/u, 'Lower with NumLock off: the 7 of the number row');
});

/** The demo on its own page, as the first tests start it. @returns {{document: Document, demo: NonNullable<ReturnType<typeof start>>}} */
function startDemo() {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  return { document, demo };
}

test('the layer bar: Lower, three page buttons and Raise; the page buttons follow the layer, a second tap turns the levels of a group', () => {
  const { document, demo } = startDemo();
  const slot = (/** @type {number} */ k) => /** @type {HTMLElement} */ (document.querySelector(`[data-slot="${k}"]`));
  const layer = (/** @type {string} */ k) => /** @type {HTMLElement} */ (document.querySelector(`[data-layer=${k}]`)).click();
  assert.equal(document.querySelectorAll('[data-slot]').length, 3);
  assert.equal(document.querySelectorAll('[data-layer]').length, 2);
  slot(1).click();
  assert.equal(demo.state().page, pageOf('Nav'));
  slot(2).click();
  assert.equal(demo.state().page, pageOf('Num'));
  slot(2).click();
  assert.equal(demo.state().page, pageOf('Digits'), 'a second tap on the active button: the next level');
  slot(2).click();
  assert.equal(demo.state().page, pageOf('Num'), 'and round again');
  slot(0).click();
  assert.equal(demo.state().page, 0, 'Apps: the Office page, the home of the pad');
  layer('lower');
  assert.equal(slot(1).textContent, 'Media', 'Lower shows its page buttons over the picture');
  slot(1).click();
  assert.equal(demo.state().page, pageOf('Media'));
  assert.equal(slot(1).textContent, '', 'a page button ends the armed layer; on Media the picture shows the buttons of Lower');
  assert.ok(slot(1).classList.contains('current'));
  layer('raise');
  slot(1).click();
  assert.equal(demo.state().page, LOCKS, 'on a page of Lower, Raise shows the buttons of Adjust (the layers add up): the middle one is Locks');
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

test('the modifier row has six buttons and no Fn; Fun is on Lower and has no row', () => {
  const { document, demo } = startDemo();
  assert.equal(document.querySelector('[data-act=fn]'), null, 'Lower and Raise took the place of Fn (2026-12-14)');
  demo.go(pageOf('Fun'));
  assert.ok([...document.querySelectorAll('[data-mod]')].every((el) => /** @type {HTMLElement} */ (el).hidden), 'Fun has no modifier row (src/ui.cpp, hasModRow)');
  demo.go(pageOf('Num'));
  const six = [...document.querySelectorAll('[data-mod]')].map((el) => Number(el.getAttribute('data-w')));
  assert.ok(six.every((w) => w >= 49 && w <= 52), `six buttons of 49 to 52 px: ${six.join(' ')}`);
});

test('Lower or Raise armed: an F key switches its LED as well, and the layer is used up', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  demo.go(pageOf('Fun'));                                         // Fun: tile 23 is F24 with the Do Not Disturb LED
  const lower = /** @type {HTMLElement} */ (document.querySelector('[data-layer=lower]'));
  const raise = /** @type {HTMLElement} */ (document.querySelector('[data-layer=raise]'));
  const f24 = /** @type {HTMLElement} */ (document.querySelectorAll('.ktile')[23]);
  f24.click();
  assert.equal(demo.leds(), 0n, 'without a layer: the plain key');
  lower.click();
  assert.ok(lower.classList.contains('once'));
  f24.click();
  assert.equal(demo.leds(), 1n << 7n, 'with Lower: the LED switches');
  assert.equal(lower.classList.contains('once'), false, 'and Lower is used up');
  assert.match(document.getElementById('mockstatus')?.textContent ?? '', /Do Not Disturb is on/u);
  raise.click();
  f24.click();
  assert.equal(demo.leds(), 0n, 'with Raise: it switches back');
});

test('an armed layer shows its name in the strip, and a tile tells what it types now', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]], charNames: data.NG_CHARNAMES });
  assert.ok(demo);
  demo.go(pageOf('Num'));
  const strip = /** @type {HTMLElement} */ (document.querySelector('.strip-name'));
  assert.ok(strip.hidden, 'no name in Base');
  /** @type {HTMLElement} */ (document.querySelector('.hit[data-layer="raise"]')).click();
  assert.ok(!strip.hidden);
  assert.equal(strip.textContent, 'Raise \u00B7 Num \u00B7 Super');
  const seven = /** @type {HTMLElement} */ (document.querySelectorAll('.hit.ktile')[1]);
  seven.dispatchEvent(new dom.window.Event('focus'));
  assert.equal(seven.title, 'Raise \u00B7 Super: \u2077 SUPERSCRIPT SEVEN (U+2077)');
  demo.go(pageOf('Fun'));
  assert.equal(strip.textContent, 'Raise \u00B7 Fun', 'Fun has no corners: the layer and the title, no name');

});

test('the tour frames the keys one by one and gives the page, the layers and the LEDs back', async () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  demo.go(3);
  const stops = demo.tour.start(1);
  assert.equal(stops, PAD_LOCKS + 1);
  assert.equal(document.querySelectorAll('.tour-lit').length, 0, 'the first step shows a page');
  await new Promise((resolve) => { dom.window.setTimeout(resolve, 30); });
  assert.ok(demo.tour.status().running);
  assert.ok(document.querySelectorAll('.tour-lit').length <= 1, 'one thing framed at a time');
  demo.tour.stop();
  assert.equal(demo.state().page, 3);
  assert.equal(document.querySelectorAll('.tour-lit').length, 0);
  assert.ok(!demo.tour.status().running);
  assert.ok(demo.tour.status().steps > 0);
});

test('on a page of Raise with Lower armed the strip says Lower, as the lit button', () => {
  const dom = new JSDOM(device, { url: 'http://localhost/demo.html' });
  const { document } = dom.window;
  const demo = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: [[255, 80, 0], [0, 220, 60], [40, 80, 255]] });
  assert.ok(demo);
  demo.go(pageOf('Quotes'));
  /** @type {HTMLElement} */ (document.querySelector('.hit[data-layer="lower"]')).click();
  assert.equal(/** @type {HTMLElement} */ (document.querySelector('.strip-name')).textContent, 'Lower \u00B7 Quotes \u00B7 Pair');
});
