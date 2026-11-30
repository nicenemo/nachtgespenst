import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { start } from '../src/mock.js';
import { C2_PAD_PROFILE, S3_PAD_PROFILE, barColours, pageImage, tileRects, vivid } from '../src/keylog.js';

// The macropad page (device.html): the normal image of the Core2 and of the CoreS3 (docs/plans/normal-and-demo-build.md of the firmware).
const data = vm.runInNewContext(`${readFileSync(new URL('../keymap.js', import.meta.url), 'utf8')}; ({NG_KEYMAP, NG_LOCKKEYS, NG_LEDS, NG_LOCKCOLORS: typeof NG_LOCKCOLORS === 'undefined' ? [] : NG_LOCKCOLORS})`);
const html = readFileSync(new URL('../device.html', import.meta.url), 'utf8');
const LOCK_COLOURS = [[255, 214, 140], [224, 255, 191], [150, 210, 255]];

/** @param {import('../src/keylog.js').Profile} profile */
function pad(profile) {
  const dom = new JSDOM(html, { url: 'http://localhost/device.html' });
  const { document } = dom.window;
  const board = start({ document, window: /** @type {any} */ (dom.window), keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, ledMap: data.NG_LEDS, lockColors: LOCK_COLOURS, profile });
  assert.ok(board);
  return { document, board };
}

test('the Core2 macropad: 28 pages, the buttons A, B and C, three locks and their screenshots', () => {
  const { document, board } = pad(C2_PAD_PROFILE);
  assert.equal(board.pages, 28);
  const press = (/** @type {string} */ name) => /** @type {HTMLElement} */ (document.querySelector(`.abc [data-button="${name}"]`)).click();
  press('C');
  assert.equal(board.state().page, 1);
  press('A');
  press('A');
  assert.equal(board.state().page, 27, 'before the first page comes the Locks page, the last of 28');
  press('B');
  assert.equal(board.state().page, 0, 'B leaves the Locks page');
  press('B');
  assert.equal(board.state().page, 27);
  assert.equal(document.querySelectorAll('.hit.tile').length, 3, 'Caps, Num and Scroll only');
  /** @type {HTMLElement} */ (document.querySelector('[data-lock="2"]')).click();
  assert.equal(board.state().mask, 4);
  assert.match(/** @type {HTMLImageElement} */ (document.getElementById('mockimg')).src, /img\/pad\/c2-27-001\.png$/u);
  assert.equal(document.querySelector('[data-act="fn"]'), null, 'no Fn on the normal image');
});

test('the CoreS3 macropad: the bottom bar without Fn, its own screenshots', () => {
  const { document, board } = pad(S3_PAD_PROFILE);
  assert.equal(board.pages, 28);
  assert.equal(document.querySelector('.abc'), null);
  assert.equal(document.querySelector('[data-act="fn"]'), null);
  /** @type {HTMLElement} */ (document.querySelector('[data-act="next"]')).click();
  assert.match(/** @type {HTMLImageElement} */ (document.getElementById('mockimg')).src, /img\/pad\/s3-01\.png$/u);
});

test('the tiles of a Core2 page start below its top bar, those of a CoreS3 page at the top', () => {
  const layer = data.NG_KEYMAP[0];
  assert.equal(tileRects(layer, C2_PAD_PROFILE)[0]?.y, 24 + 3);
  assert.equal(tileRects(layer, S3_PAD_PROFILE)[0]?.y, 3);
  const last = tileRects(layer, C2_PAD_PROFILE).at(-1);
  assert.ok(last && last.y + last.h <= 240, 'inside the screen');
});

test('the LED bar of a normal image spreads three locks over the ten lamps', () => {
  const bar = barColours(27, 1, '#000000', LOCK_COLOURS, C2_PAD_PROFILE);
  assert.deepEqual(bar.slice(0, 3), [LOCK_COLOURS[0], LOCK_COLOURS[0], LOCK_COLOURS[0]]);
  assert.deepEqual(bar[3], [0, 0, 0]);
});

test('a LED on a tile is the vivid version of its pastel bar colour; white stays white', () => {
  assert.equal(vivid('#ffaa64'), '#ff7300', 'Caps: orange');
  assert.equal(vivid('#e0ffbf'), '#83ff00', 'Num: green');
  assert.equal(vivid('#ffffff'), '#ffffff');
});

test('every screenshot the macropad page asks for exists, for both boards', () => {
  for (const profile of [C2_PAD_PROFILE, S3_PAD_PROFILE]) {
    const wanted = [...Array.from({ length: profile.locks }, (_, page) => pageImage(page, 0, profile)), ...Array.from({ length: 8 }, (_, mask) => pageImage(profile.locks, mask, profile))];
    const missing = wanted.filter((file) => !existsSync(new URL(`../${file}`, import.meta.url)));
    assert.deepEqual(missing, [], profile.id);
  }
});
