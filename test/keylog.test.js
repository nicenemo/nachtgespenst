import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { LOCKS, barColours, bytes, describe, modText, pageImage, pretty, tileLamps, tileRects } from '../src/keylog.js';

// keymap.js is generated from include/Keymap.h (scripts/dump_keymap.sh).
const data = vm.runInNewContext(`${readFileSync(new URL('../keymap.js', import.meta.url), 'utf8')}; ({NG_KEYMAP})`);

test('hex bytes', () => assert.equal(bytes([1, 255, 0]), '01 FF 00'));
test('pretty names', () => {
  assert.equal(pretty('KP_NUM_LOCK_AND_CLEAR'), 'Keypad Num Lock / Clear');
  assert.equal(pretty('ID_7_AND_AMPERSAND'), '7 / &');
});
test('Meh and Hyper', () => {
  assert.equal(modText(0x07), 'Meh');
  assert.equal(modText(0x0f), 'Hyper');
  assert.equal(modText(0x03), 'Ctrl+Shift');
});
test('a keyboard chord is report 1', () => {
  const d = describe([7, 5, 3, 'B', null]);
  assert.equal(d?.text, 'Ctrl+Shift+B');
  assert.deepEqual(d?.down, [1, [3, 0, 5, 0, 0, 0, 0, 0]]);
});
test('Power Down and Sleep are blocked, Wake Up is not', () => {
  assert.equal(describe([1, 0x81, 0, 'SYS_POWER_DOWN', null])?.blocked, true);
  assert.equal(describe([1, 0x82, 0, 'SYS_SLEEP', null])?.blocked, true);
  assert.equal(describe([1, 0x83, 0, 'SYS_WAKE_UP', null])?.blocked, false);
});
test('tiles stay inside the screen and do not overlap', () => {
  const layer = { title: 't', rows: 3, cols: 4, color: '#112233', tiles: Array.from({ length: 12 }, () => /** @type {any} */ ([7, 4, 0, 'A', null])) };
  const rects = tileRects(layer);
  assert.equal(rects.length, 12);
  for (const r of rects) assert.ok(r.x + r.w <= 320 && r.y + r.h <= 240 - 34);
  for (const a of rects) {for (const b of rects) {
    if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  }}
});
test('LED bar follows the rule of the firmware', () => {
  const colours = [[255, 80, 0], [0, 220, 60], [40, 80, 255]];
  assert.deepEqual(barColours(3, 0, '#102030', colours)[7], [16, 32, 48]);
  assert.deepEqual(barColours(LOCKS, 0, '#000000', colours).flat().filter(Boolean), []);
  const caps = barColours(LOCKS, 1, '#000000', colours);
  assert.deepEqual([caps[0], caps[1], caps[2]], [[255, 80, 0], [255, 80, 0], [0, 0, 0]]);
  assert.deepEqual(barColours(LOCKS, 5, '#000000', colours)[9], [255, 160, 255]);
});
test('page images', () => {
  assert.equal(pageImage(3, 0), 'img/lvgl/s3-03.png');
  assert.equal(pageImage(LOCKS, 5), `img/lvgl/s3-${LOCKS}-101.png`);
});

test('the lit LED of a tile lights the lamps beside its row (overlayTileLeds in src/ui.cpp)', () => {
  const red = [255, 0, 0];
  const blue = [0, 0, 255];
  // 3 x 3: the rows are at lamps 0, 2 and 4 of a side; the right side runs down (lamp r), the left side up (lamp 9 - r)
  assert.deepEqual(tileLamps(3, 3, [{ index: 0, colour: red }]).map((c) => c !== null), [false, false, false, false, false, false, false, false, false, true], 'top left: lamp 9');
  assert.deepEqual(tileLamps(3, 3, [{ index: 5, colour: red }]).map((c) => c !== null), [false, false, true, false, false, false, false, false, false, false], 'middle right: lamp 2');
  const middle = tileLamps(3, 3, [{ index: 7, colour: red }]).map((c) => c !== null);
  assert.deepEqual(middle, [false, false, false, false, true, true, false, false, false, false], 'bottom middle: lamps 4 and 5, on both sides');
  // 5 x 3: one row per lamp of a side
  assert.deepEqual(tileLamps(5, 3, [{ index: 13, colour: red }]).map((c) => c !== null), [false, false, false, false, true, true, false, false, false, false], 'row 4, middle column: lamps 4 and 5');
  assert.deepEqual(tileLamps(5, 3, [{ index: 12, colour: red }]).map((c) => c !== null), [false, false, false, false, false, true, false, false, false, false], 'row 4, left column: lamp 5 only');
  // 4 x 3 and 2 x 2 spread over the five
  assert.deepEqual(tileLamps(4, 3, [{ index: 9, colour: red }]).map((c) => c !== null), [false, false, false, false, false, true, false, false, false, false], 'row 3 of 4 is at 4: the left column lights lamp 9 - 4');
  assert.equal(tileLamps(2, 2, [{ index: 0, colour: red }])[9 - 1] !== null, true, 'a 2 x 2 page: row 0 of 2 is at 1, the left column lights lamp 8');
  // two LEDs on one lamp add up, and the sum saturates
  assert.deepEqual(tileLamps(3, 3, [{ index: 0, colour: red }, { index: 3, colour: blue }])[9], [255, 0, 0], 'rows 0 and 1 are at lamps 0 and 2: no overlap');
  assert.deepEqual(tileLamps(1, 1, [{ index: 0, colour: [200, 0, 0] }, { index: 0, colour: [100, 0, 50] }])[2], [255, 0, 50]);
  assert.deepEqual(tileLamps(3, 3, []).filter((c) => c !== null), []);
});

test('a Unicode tile has a code point and no HID page; a pair tile describes its second character with Shift', () => {
  const rare = data.NG_KEYMAP.find((/** @type {{title: string}} */ l) => l.title === 'Rare marks');
  assert.ok(rare);
  const doubleBang = rare.tiles[0];                      // double exclamation mark, and with Shift the interrobang
  assert.deepEqual([doubleBang[0], doubleBang[5], doubleBang[6]], [0, 0x203c, 0x203d]);
  const plain = describe(doubleBang);
  assert.equal(plain?.kind, 'unicode');
  assert.equal(plain?.text, 'U+203C');
  assert.equal(plain?.up, null);
  assert.equal(describe(doubleBang, true)?.text, 'U+203D');
  assert.equal(tileRects(rare).length, rare.tiles.filter((/** @type {any[]} */ t) => t[0] !== 0 || (t[5] ?? 0) !== 0).length);
  assert.equal(tileRects(rare).length, 8);
  const logic = data.NG_KEYMAP.find((/** @type {{title: string}} */ l) => l.title === 'Logic');
  assert.ok(logic);
  assert.equal(describe(logic.tiles[0], true)?.text, 'U+2200 U+0338', 'not for all: the character and the combining slash');
});
