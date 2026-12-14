import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { BREATH_LOW, BREATH_MS, LOCKS, barColours, hoverText, layerNameOf, stripNameColour, tourSteps, DEMO_PROFILE, breathLevel, statusColours, bytes, describe, modText, pageImage, pretty, tileLamps, tileRects } from '../src/keylog.js';

// keymap.js is generated from include/Keymap.h (scripts/dump_keymap.sh).
const data = vm.runInNewContext(`${readFileSync(new URL('../keymap.js', import.meta.url), 'utf8')}; ({NG_KEYMAP, NG_CHARNAMES})`);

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
test('the status display gives every lamp its place', () => {
  const colours = [[255, 80, 0], [0, 220, 60], [40, 80, 255]];
  const plain = statusColours(0, '#102030', colours);
  assert.deepEqual(plain[9], [16, 32, 48]);
  assert.deepEqual(plain.slice(0, 9).flat().filter(Boolean), []);
  const busy = statusColours(1 | 4, '#102030', colours, 2 | 8);
  assert.deepEqual([busy[8], busy[7], busy[6]], [[255, 80, 0], [0, 0, 0], [40, 80, 255]]);
  assert.deepEqual([busy[1], busy[2], busy[3]], [[0, 0, 0], [255, 255, 255], [0, 0, 0]]);
  assert.deepEqual(busy[9], [255, 255, 255]);   // Win overrules the page lamp
});
test('the Lower lamp is steady when locked and breathes when armed once', () => {
  const colours = [[255, 80, 0], [0, 220, 60], [40, 80, 255]];
  assert.deepEqual(statusColours(0, '#102030', colours, 0, { lower: 'lock', raise: 'off' }, 51)[4], [200, 50, 0]);
  assert.deepEqual(statusColours(0, '#102030', colours, 0, { lower: 'once', raise: 'off' }, 51)[4], [40, 10, 0]);
  assert.deepEqual(statusColours(0, '#102030', colours)[4], [0, 0, 0]);
  assert.equal(breathLevel(0), BREATH_LOW);
  assert.equal(breathLevel(BREATH_MS / 2), 255);
  assert.equal(breathLevel(BREATH_MS / 4), breathLevel(BREATH_MS * 3 / 4));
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
  const dashes = data.NG_KEYMAP.find((/** @type {{title: string}} */ l) => l.title === 'Dashes');
  assert.ok(dashes);
  const doubleBang = dashes.tiles[12];                   // the first rare mark: double exclamation mark, and with Shift the interrobang
  assert.deepEqual([doubleBang[0], doubleBang[5], doubleBang[6]], [0, 0x203c, 0x203d]);
  const plain = describe(doubleBang);
  assert.equal(plain?.kind, 'unicode');
  assert.equal(plain?.text, 'U+203C');
  assert.equal(plain?.up, null);
  assert.equal(describe(doubleBang, true)?.text, 'U+203D');
  assert.equal(tileRects(dashes).length, dashes.tiles.filter((/** @type {any[]} */ t) => t[0] !== 0 || (t[5] ?? 0) !== 0).length);
  assert.equal(tileRects(dashes).length, 20, 'the dashes and spaces, then the rare marks');
  const logic = data.NG_KEYMAP.find((/** @type {{title: string}} */ l) => l.title === 'Logic');
  assert.ok(logic);
  assert.equal(describe(logic.tiles[0], true)?.text, 'U+2200 U+0338', 'not for all: the character and the combining slash');
});

test('the Unicode pages have no modifier row, the pages of Nav, Num, Digits and Fun do', async () => {
  const { hasModRow } = await import('../src/keylog.js');
  assert.equal(hasModRow({ title: 'Num', group: 'num', level: 1, rows: 1, cols: 1, color: '', tiles: [] }), true);
  assert.equal(hasModRow({ title: 'Logic', group: 'num', level: 0, set: 'Maths', rows: 1, cols: 1, color: '', tiles: [] }), false);
  assert.equal(hasModRow({ title: 'Office', group: 'apps', level: 1, rows: 1, cols: 1, color: '', tiles: [] }), false);
});

test('chooserEntries and crumbOf follow the choosers of the board', async () => {
  const { chooserEntries, crumbOf, LOCKS: locks } = await import('../src/keylog.js');
  /** @type {import('../src/keylog.js').Layer[]} */
  const keymap = [
    { title: 'Office', group: 'apps', level: 1, rows: 1, cols: 1, color: '', tiles: [] },
    { title: 'Slides', group: 'apps', level: 0, rows: 1, cols: 1, color: '', tiles: [] },
    { title: 'Logic', group: 'num', level: 0, set: 'Maths', rows: 1, cols: 1, color: '', tiles: [] },
    { title: 'Greek', group: 'num', level: 0, set: 'Letters', rows: 1, cols: 1, color: '', tiles: [] },
    { title: 'Rare marks', group: 'num', level: 0, set: 'Typography', rows: 1, cols: 1, color: '', tiles: [] },
  ];
  assert.deepEqual(chooserEntries(keymap, 'apps', undefined, locks, []).map((e) => e.title), ['Slides', 'Locks']);
  assert.deepEqual(chooserEntries(keymap, 'num', undefined, locks, []), [{ kind: 'set', title: 'Typography', set: 'Typography', count: 1 }, { kind: 'set', title: 'Maths', set: 'Maths', count: 1 }, { kind: 'set', title: 'Letters', set: 'Letters', count: 1 }]);
  assert.deepEqual(chooserEntries(keymap, 'num', 'Maths', locks, []).map((e) => e.title), ['Logic']);
  assert.deepEqual(chooserEntries(keymap, 'nav', undefined, locks, []), []);
  assert.equal(crumbOf(/** @type {import('../src/keylog.js').Layer} */ (keymap[2])), 'Raise · Maths · Logic');
  assert.equal(crumbOf(/** @type {import('../src/keylog.js').Layer} */ (keymap[4])), 'Raise · Typography · Rare marks', 'in full, as state says it');
  assert.equal(crumbOf(/** @type {import('../src/keylog.js').Layer} */ (keymap[0])), 'Office');
  for (const layer of keymap) {
    for (const armed of [1, 2, 3]) {
      const crumb = crumbOf(/** @type {import('../src/keylog.js').Layer} */ (layer), armed);
      assert.ok(crumb.startsWith(`${['', 'Lower', 'Raise', 'Adjust'][armed]} \u00B7 ${layer.title}`), `the armed layer leads: ${crumb}`);
    }
  }
});

test('every page with corners names its layers, and only those', () => {
  for (const layer of data.NG_KEYMAP) {
    for (const k of [1, 2, 3]) {
      const corner = layer.tiles.some((/** @type {number[]} */ t) => (k === 1 ? (t[6] ?? 0) > 0 || (t[8] ?? 0) > 0 : (t[k === 2 ? 10 : 11] ?? 0) > 0));
      assert.equal(layerNameOf(layer, k) !== null, corner, `${layer.title}, layer ${k}`);
    }
    assert.equal(layerNameOf(layer, 0), null);
  }
});

test('the tooltip of a tile names the armed layer and the character', () => {
  const num = data.NG_KEYMAP.find((/** @type {{title: string}} */ l) => l.title === 'Num');
  const seven = num.tiles[1];
  const nameOf = () => 'KEY';
  assert.equal(hoverText(num, seven, 2, true, nameOf, data.NG_CHARNAMES), 'Raise \u00B7 Super: \u2077 SUPERSCRIPT SEVEN (U+2077)');
  assert.equal(hoverText(num, seven, 3, true, nameOf, data.NG_CHARNAMES), 'Adjust \u00B7 Sub: \u2087 SUBSCRIPT SEVEN (U+2087)');
  const greek = data.NG_KEYMAP.find((/** @type {{title: string}} */ l) => l.title === 'Greek');
  assert.equal(hoverText(greek, greek.tiles[0], 1, true, nameOf, data.NG_CHARNAMES), 'Lower \u00B7 Capital: \u0391 GREEK CAPITAL LETTER ALPHA (U+0391)');
  assert.equal(hoverText(greek, greek.tiles[0], 0, true, nameOf, data.NG_CHARNAMES), '\u03B1 GREEK SMALL LETTER ALPHA (U+03B1)');
});

test('the name in the strip has the corner colour lightened like its sign', () => {
  assert.equal(stripNameColour(2), '#719BC8');
  assert.match(stripNameColour(1), /^#[0-9A-F]{6}$/);
});

test('the tour shows every key page in Base and its named layers, then the Locks page with its lock states', () => {
  const steps = tourSteps(data.NG_KEYMAP, DEMO_PROFILE, 5);
  const shows = steps.filter((s) => s.kind === 'show');
  const num = data.NG_KEYMAP.findIndex((/** @type {{title: string}} */ l) => l.title === 'Num');
  assert.deepEqual(shows.filter((s) => s.page === num).map((s) => s.layer), [0, 1, 2, 3]);
  assert.ok(shows.every((s) => !data.NG_KEYMAP[s.page]?.demo), 'no demo-only page');
  assert.equal(new Set(shows.map((s) => s.page)).size, data.NG_KEYMAP.filter((/** @type {{demo?: boolean}} */ l) => !l.demo).length + 1);
  assert.deepEqual(steps.slice(-5).map((s) => [s.kind, s.index]), [['leds', 1], ['leds', 2], ['leds', 4], ['leds', 7], ['leds', 0]]);
  assert.ok(steps.filter((s) => s.kind === 'mod').every((s) => s.layer === 0));
});
