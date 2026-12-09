import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { start } from '../src/mock.js';
import { C2_PAD_PROFILE, PAD_LOCKS, S3_PAD_PROFILE, barColours, bodyOf, pageImage, tileRects, vivid } from '../src/keylog.js';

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

test('the Core2 macropad: its pages, the buttons A, B and C, three locks and their screenshots', () => {
  const { document, board } = pad(C2_PAD_PROFILE);
  assert.equal(board.pages, PAD_LOCKS + 1);
  const press = (/** @type {string} */ name) => /** @type {HTMLElement} */ (document.querySelector(`.abc [data-button="${name}"]`)).click();
  press('C');
  assert.equal(board.state().page, 1);
  press('A');
  press('A');
  assert.equal(board.state().page, PAD_LOCKS, 'before the first page comes the Locks page, the last one');
  press('B');
  assert.equal(board.state().page, 0, 'B leaves the Locks page');
  press('B');
  assert.equal(board.state().page, PAD_LOCKS);
  assert.equal(document.querySelectorAll('.hit.tile').length, 3, 'Caps, Num and Scroll only');
  /** @type {HTMLElement} */ (document.querySelector('[data-lock="2"]')).click();
  assert.equal(board.state().mask, 4);
  assert.match(/** @type {HTMLImageElement} */ (document.getElementById('mockimg')).src, new RegExp(`img/pad/c2-${PAD_LOCKS}-001\\.png$`, 'u'));
  assert.equal(document.querySelector('[data-act="fn"]'), null, 'no Fn on the normal image');
});

test('the CoreS3 macropad: the layer bar and the page by page buttons, no Fn, its own screenshots', () => {
  const { document, board } = pad(S3_PAD_PROFILE);
  assert.equal(board.pages, PAD_LOCKS + 1);
  assert.equal(document.querySelectorAll('[data-group]').length, 4, 'the layer bar is on the screen of both boards');
  assert.equal(document.querySelector('[data-act="fn"]'), null, 'no Fn on the normal image');
  /** @type {HTMLElement} */ (document.querySelector('[data-act="next"]')).click();
  assert.match(/** @type {HTMLImageElement} */ (document.getElementById('mockimg')).src, /img\/pad\/s3-01\.png$/u);
});

test('both boards draw the same bands: the tiles start below the strip and end one gap above the layer bar or the modifier row', () => {
  for (const layer of data.NG_KEYMAP.slice(0, PAD_LOCKS)) {
    const body = bodyOf(layer);
    for (const profile of [C2_PAD_PROFILE, S3_PAD_PROFILE]) {
      const rects = tileRects(layer, profile);
      assert.equal(rects[0]?.y, 20 + 3, `${layer.title}: the first row is a gap below the strip`);
      assert.equal(Math.max(...rects.map((r) => r.y + r.h)), body.y + body.h - 3, `${layer.title}: the last row ends one gap above the next band`);
      assert.equal(Math.max(...rects.map((r) => r.x + r.w)), 320 - 3, `${layer.title}: the last column ends one gap from the right edge`);
    }
  }
});

test('the LED bar of a normal image spreads three locks over the ten lamps', () => {
  const bar = barColours(PAD_LOCKS, 1, '#000000', LOCK_COLOURS, C2_PAD_PROFILE);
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

test('the Core2 buttons A and C stay inside the lit layer button, and B held opens its chooser', async () => {
  const { document, board } = pad(C2_PAD_PROFILE);
  const press = (/** @type {string} */ name) => /** @type {HTMLElement} */ (document.querySelector(`.abc [data-button="${name}"]`)).click();
  const groupOf = (/** @type {number} */ page) => (page === PAD_LOCKS ? 'apps' : data.NG_KEYMAP[page].group);
  const num = data.NG_KEYMAP.findIndex((/** @type {{group: string, level: number}} */ l) => l.group === 'num' && l.level === 1);
  board.go(num);
  const ring = data.NG_KEYMAP.filter((/** @type {{group: string}} */ l) => l.group === 'num').length;
  const visited = [];
  for (let i = 0; i < ring; i++) {
    visited.push(board.state().page);
    press('C');
    assert.equal(groupOf(board.state().page), 'num', 'C does not leave the Num button');
  }
  assert.equal(board.state().page, num, 'after one round C is back at the start');
  assert.equal(new Set(visited).size, ring, 'every page of the button once');
  press('A');
  assert.equal(board.state().page, visited.at(-1), 'A goes back one page of the button');
  const b = /** @type {HTMLElement} */ (document.querySelector('.abc [data-button="B"]'));
  b.dispatchEvent(new /** @type {any} */ (document.defaultView).Event('pointerdown', { bubbles: true }));
  await new Promise((resolve) => { setTimeout(resolve, 750); });
  assert.ok(document.querySelector('.chooser[data-for=num]'), 'B held for 0.6 s opens the chooser of the lit button');
  b.click();
  assert.notEqual(board.state().page, PAD_LOCKS, 'the release of the hold is not a short press');
});
