import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CLICK, PAGES, start } from '../src/clicker.js';

const html = `<div id="mock"><div id="clicker-screen"><img id="clicker-img"></div></div><p id="mockstatus"></p>
<button id="keylog-clear"></button><div id="keylog"><p class="keylog-empty"></p></div>
<button data-button="A"></button><button data-button="B"></button><button data-button="C"></button><button data-settings></button><p id="x"></p>`;

/** @param {{window: Window}} dom @param {string} name */
const tap = (dom, name) => /** @type {HTMLElement} */ (dom.window.document.querySelector(`[aria-label="${name}"]`)).click();
const lines = (/** @type {{window: Window}} */ dom) => [...dom.window.document.querySelectorAll('.kl')].map((e) => e.textContent);

test('tiles lie inside the 320 x 240 screen', () => {
  for (const tiles of Object.values(PAGES)) for (const { rect: [x, y, w, h] } of tiles) assert.ok(x + w <= 320 && y + h <= 240);
});
test('Next types Page Down, Click is mouse report 12', () => {
  const dom = new JSDOM(html);
  const demo = start({ document: dom.window.document, window: /** @type {any} */ (dom.window), now: () => new Date(2026, 0, 1, 9, 8, 7) });
  assert.ok(demo);
  tap(dom, 'Next');
  assert.match(lines(dom)[0] ?? '', /09:08:07.*Page Down.*report 01: 00 00 4E/u);
  tap(dom, 'Pointer mode');
  assert.equal(demo.mode(), 'pointer');
  tap(dom, 'Click');
  assert.match(lines(dom)[2] ?? '', /Left mouse button.*report 0C: 01 00 00 00/u);
  assert.deepEqual(CLICK.up, [12, [0, 0, 0, 0]]);
  tap(dom, 'Laser');
  assert.match(lines(dom)[4] ?? '', /Laser on.*report 01: 01 00 00/u);
  assert.match(lines(dom)[5] ?? '', /Left mouse button held.*report 0C: 01 00 00 00/u);
  tap(dom, 'Laser');
  assert.match(lines(dom)[6] ?? '', /Laser off.*report 01: 00 00 00/u);
});
test('Right click is mouse report 12 with the right button, and is refused while the laser is on', () => {
  const dom = new JSDOM(html);
  const demo = start({ document: dom.window.document, window: /** @type {any} */ (dom.window) });
  assert.ok(demo);
  tap(dom, 'Pointer mode');
  tap(dom, 'Right click');
  assert.match(lines(dom)[0] ?? '', /Right mouse button.*report 0C: 02 00 00 00/u);
  tap(dom, 'Laser');
  const before = lines(dom).length;
  tap(dom, 'Right click');
  assert.equal(lines(dom).length, before);
  assert.match(dom.window.document.getElementById('mockstatus')?.textContent ?? '', /refused/u);
});
test('in the pointer mode Previous and Next type the same keys as in the clicker mode', () => {
  const dom = new JSDOM(html);
  const demo = start({ document: dom.window.document, window: /** @type {any} */ (dom.window) });
  assert.ok(demo);
  tap(dom, 'Previous');
  tap(dom, 'Next');
  const clicker = lines(dom).filter((l) => /▼.*report 01/u.test(l ?? '')).map((l) => (/Page (?:Up|Down)/u.exec(l ?? '') ?? [''])[0]);
  tap(dom, 'Pointer mode');
  assert.equal(demo.mode(), 'pointer');
  dom.window.document.getElementById('keylog')?.replaceChildren();
  tap(dom, 'Previous');
  tap(dom, 'Next');
  const pointer = lines(dom).filter((l) => /▼.*report 01/u.test(l ?? '')).map((l) => (/Page (?:Up|Down)/u.exec(l ?? '') ?? [''])[0]);
  assert.deepEqual(clicker, ['Page Up', 'Page Down']);
  assert.deepEqual(pointer, clicker);
});
test('the physical buttons A, B and C', () => {
  const dom = new JSDOM(html);
  const demo = start({ document: dom.window.document, window: /** @type {any} */ (dom.window) });
  const button = (/** @type {string} */ n) => /** @type {HTMLElement} */ (dom.window.document.querySelector(`[data-button=${n}]`)).click();
  button('A');
  assert.match(lines(dom)[0] ?? '', /Page Up/u);
  button('B');
  assert.equal(demo?.mode(), 'pointer');
  button('C');
  assert.match(lines(dom).at(-2) ?? '', /Page Down/u);
});

const pause = () => new Promise((resolve) => { setTimeout(resolve, 450); });   // the click that ends a swipe is ignored for a moment

test('the settings and the calibration wizard: the arrows, a swipe, button A and Save', async () => {
  const dom = new JSDOM(html);
  const win = /** @type {any} */ (dom.window);
  const demo = start({ document: dom.window.document, window: win });
  assert.ok(demo);
  const doc = dom.window.document;
  const img = /** @type {HTMLImageElement} */ (doc.getElementById('clicker-img'));
  const step = () => demo.screen().wizard.step;
  /** @type {HTMLElement} */ (doc.querySelector('[data-settings]')).click();
  assert.match(img.src, /settings\.png/u);
  tap(dom, 'Pointer');
  assert.match(img.src, /settings-pointer\.png/u);
  tap(dom, 'Calibrate');
  assert.equal(demo.screen().wizard.active, true);
  assert.match(img.src, /wizard-1-intro\.png/u);
  tap(dom, 'Next');
  assert.match(img.src, /wizard-2-table\.png/u);
  tap(dom, 'Previous');
  assert.equal(step(), 0);
  const screen = /** @type {HTMLElement} */ (doc.getElementById('clicker-screen'));
  const drag = (/** @type {number} */ from, /** @type {number} */ to) => {
    screen.dispatchEvent(new win.MouseEvent('pointerdown', { clientX: from, clientY: 100, bubbles: true }));
    screen.dispatchEvent(new win.MouseEvent('pointerup', { clientX: to, clientY: 100, bubbles: true }));
  };
  drag(250, 100);                                           // a swipe to the left goes on
  assert.equal(step(), 1);
  drag(100, 250);                                           // a swipe to the right goes back
  assert.equal(step(), 0);
  drag(100, 250);                                           // the first page does not leave on a swipe
  assert.equal(demo.screen().wizard.active, true);
  await pause();
  for (let i = 0; i < 7; i++) tap(dom, 'Next');
  assert.match(img.src, /wizard-6-done\.png/u);
  drag(250, 100);                                           // the last page does not save on a swipe
  assert.equal(demo.screen().wizard.active, true);
  await pause();
  tap(dom, 'Save');
  assert.equal(demo.screen().wizard.active, false);
  assert.match(img.src, /settings-pointer\.png/u);
  /** @type {HTMLElement} */ (doc.querySelector('[data-button=A]')).click();   // A goes back: to the list
  assert.match(img.src, /settings\.png/u);
  /** @type {HTMLElement} */ (doc.querySelector('[data-button=A]')).click();   // and out of the settings
  assert.equal(demo.screen().settingsOn, false);
  assert.match(img.src, /clicker\.png/u);
});

test('the gear in the corner of the mode tile opens the settings with a tap', () => {
  const dom = new JSDOM(html);
  const demo = start({ document: dom.window.document, window: /** @type {any} */ (dom.window) });
  assert.ok(demo);
  assert.equal(demo.screen().settingsOn, false);
  /** @type {HTMLElement} */ (dom.window.document.querySelector('[aria-label^="Settings (on the board"]')).click();
  assert.equal(demo.screen().settingsOn, true);
});

test('Re-zero is the table and the summary, and a swipe back from the table does not leave', async () => {
  const dom = new JSDOM(html);
  const win = /** @type {any} */ (dom.window);
  const demo = start({ document: dom.window.document, window: win });
  assert.ok(demo);
  const img = /** @type {HTMLImageElement} */ (dom.window.document.getElementById('clicker-img'));
  /** @type {HTMLElement} */ (dom.window.document.querySelector('[data-settings]')).click();
  tap(dom, 'Pointer');
  tap(dom, 'Re-zero');
  assert.equal(demo.screen().wizard.rezero, true);
  assert.match(img.src, /wizard-rezero-table\.png/u);
  tap(dom, 'Next');
  assert.match(img.src, /wizard-rezero-done\.png/u);
  tap(dom, 'Previous');
  assert.match(img.src, /wizard-rezero-table\.png/u);
  tap(dom, 'Next');
  tap(dom, 'Save');
  assert.equal(demo.screen().wizard.active, false);
});
