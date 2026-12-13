import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

// keymap.js is generated from include/Keymap.h and include/LedColors.h (scripts/dump_keymap.sh).
const data = vm.runInNewContext(`${readFileSync(new URL('../keymap.js', import.meta.url), 'utf8')}; ({NG_KEYMAP, NG_LEDS, NG_LOCKCOLORS, NG_PAGECOLORS, NG_CORNERLAMPS})`);

/** The colour distance of two #RRGGBB colours in OKLab, which follows how different they look. @param {string} a @param {string} b */
function distance(a, b) {
  /** @param {string} hex */
  const lab = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * (r ?? 0) + 0.5363325363 * (g ?? 0) + 0.0514459929 * (bl ?? 0));
    const m = Math.cbrt(0.2119034982 * (r ?? 0) + 0.6806995451 * (g ?? 0) + 0.1073969566 * (bl ?? 0));
    const s = Math.cbrt(0.0883024619 * (r ?? 0) + 0.2817188376 * (g ?? 0) + 0.6299787005 * (bl ?? 0));
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot((x[0] ?? 0) - (y[0] ?? 0), (x[1] ?? 0) - (y[1] ?? 0), (x[2] ?? 0) - (y[2] ?? 0));
}

const MIN = 0.22;
const ledColours = [...new Set(/** @type {string[]} */ (data.NG_LEDS.map((/** @type {[number, number, number, string]} */ e) => e[3])))];
const toHex = (/** @type {number[]} */ c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();

test('no layer colour of the LED bar is the colour of a LED of a key, or near it', () => {
  assert.ok(ledColours.length > 10);
  for (const layer of data.NG_KEYMAP) {
    for (const led of ledColours) assert.ok(distance(layer.color, led) >= MIN, `${layer.title} ${layer.color} is too close to the LED colour ${led} (${distance(layer.color, led).toFixed(3)})`);
  }
});

test('the corner lamps of the status display are not near a lock colour or white', () => {
  assert.equal(data.NG_CORNERLAMPS.length, 3);
  const neighbours = [...data.NG_LOCKCOLORS.map(toHex), '#FFFFFF'];
  for (const lamp of data.NG_CORNERLAMPS) {
    for (const other of neighbours) assert.ok(distance(lamp, other) >= MIN, `${lamp} is too close to ${other} (${distance(lamp, other).toFixed(3)})`);
  }
});

test('the colours of the Disk page are not near a LED colour either', () => {
  assert.equal(data.NG_PAGECOLORS.length, 3);
  for (const page of data.NG_PAGECOLORS) {
    for (const led of ledColours) assert.ok(distance(page, led) >= MIN, `${page} is too close to the LED colour ${led} (${distance(page, led).toFixed(3)})`);
  }
});

test('the lock colours are LED colours of the table', () => {
  for (const lock of data.NG_LOCKCOLORS) assert.ok(ledColours.includes(toHex(lock)), `${toHex(lock)} is a lock colour that LED_ASSOC does not have`);
});

test('a LED that means something other than its key says so on the tile (F13 to F24), the others do not', () => {
  const differs = data.NG_LEDS.filter((/** @type {[number, number, number, string, string, number]} */ e) => e[5] === 1).map((/** @type {[number, number, number, string, string, number]} */ e) => e[1]);
  assert.deepEqual([...differs].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => 104 + i), 'the usages of F13 to F24 (0x68 to 0x73)');
});
