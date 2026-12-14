// The CoreS3 or the Core2 in the browser (the profile of a firmware image, keylog.js): the screenshots of the real board stitched into a page that can be paged and clicked.
// The arrows and the title (which opens and closes the Locks page) work as on the device; on the Locks page the Caps, Num and Scroll tiles switch
// between eight real screenshots and the two LED bars follow the rule of the firmware; on every key page a tapped tile writes the HID report that
// the device would send into a log. Nothing is sent and nothing here simulates the firmware: the reports come from the keymap it is built from.
import { attachShell } from './shellui.js';
import { createShell } from './shell.js';
import { BAR_H, BAR_SLOTS, BAR_ZONE, LAMP_STATE_TITLES, LAYER_NAMES, DEMO_PROFILE, STRIP_H, TOUR_BAR_BUTTONS, TOUR_DEFAULT_MS, hoverText, tourSteps, layerNameOf, stripNameColour, LOCK_NAMES, MOD_BUTTONS, MOD_H, MOD_ZONE, ONCE_MS, SCREEN_H, SCREEN_W, LayerLatch, barColours, breathLevel, statusColours, bytes, canArm, cell, vivid, describe, hasModRow, chooserEntries, layerOfPage, ringPage, hex, lockText, pageImage, parseColor, slotPage, slotShown, tileLamps, tileRects, typedTile } from './keylog.js';

/**
 * @typedef {import('./keylog.js').Binding} Binding
 * @typedef {import('./keylog.js').Description} Description
 * @typedef {import('./keylog.js').Layer} Layer
 */

/**
 * What the page needs from outside, so that a test can give it a page of its own.
 * @typedef {object} Environment
 * @property {Document} document
 * @property {Window & typeof globalThis} window
 * @property {Layer[]} keymap
 * @property {Binding[]} lockKeys
 * @property {Array<[number, number, number, string, string, number]>} [ledMap] the keys that have a LED (NG_LEDS of keymap.js): HID page, usage id, LED number, colour, name of the LED, 1 if the tile shows the function next to the LED
 * @property {number[][]} lockColors
 * @property {() => Date} [now]
 * @property {import('./shell.js').Help[]} [help] the manual of the shell; without it the page has no shell
 * @property {((command: string, args: string[]) => string[] | null) | undefined} [extra] the commands of optional components that this page has
 * @property {import('./keylog.js').Profile | undefined} [profile] the firmware image the board shows (the demo when absent)
 * @property {Record<number, string>} [charNames] the Unicode names of the characters of the keymap (NG_CHARNAMES of keymap.js), for the tooltip of a tile
 */

const MAX_LOG_LINES = 200;
const FLASH_MS = 160;
const SWIPE_PX = 50;

/**
 * The click areas of the chrome of the screen (the layer bar, the modifier row) and the buttons outside it (A, B and C of the Core2; previous, Locks and
 * next for the CoreS3, which has no buttons: the pages of the choosers are reached page by page here).
 * @param {Document} document
 * @param {HTMLElement} mock
 * @param {HTMLElement} screen
 * @param {import('./keylog.js').Profile} profile
 */
function addNavigation(document, mock, screen, profile) {
  /**
   * @param {string} attribute the data attribute that names the button
   * @param {string} value
   * @param {string} label
   * @param {number} y
   * @param {number} h
   * @returns {HTMLButtonElement}
   */
  const hit = (attribute, value, label, y, h) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hit';
    b.setAttribute(attribute, value);
    b.setAttribute('data-y', String(y));
    b.setAttribute('data-h', String(h));
    b.setAttribute('data-x', '0');
    b.setAttribute('data-w', '0');
    b.setAttribute('aria-label', label);
    screen.appendChild(b);
    return b;
  };
  // on the screen of both boards (docs/plans/lower-raise.md): the layer bar at the bottom, Lower, three page buttons and Raise, and on Nav, Num and Digits the
  // modifier row above it
  if (!screen.querySelector('[data-slot]')) {
    const bar = (/** @type {string} */ attribute, /** @type {string} */ value, /** @type {string} */ label, /** @type {number} */ i) => {
      const c = cell(SCREEN_W, 5, i);
      const b = hit(attribute, value, label, SCREEN_H - 2 - BAR_H, BAR_H);
      b.setAttribute('data-x', String(c.pos));
      b.setAttribute('data-w', String(c.size));
      return b;
    };
    bar('data-layer', 'lower', 'Lower: one tap for the next tile (the brown corner, bottom right), two quick taps lock it', 0).setAttribute('aria-pressed', 'false');
    for (let k = 0; k < 3; k++) bar('data-slot', String(k), '', k + 1);
    bar('data-layer', 'raise', 'Raise: one tap for the next tile (the blue corner, top right), two quick taps lock it; Lower and Raise together are Adjust (the green corner, bottom left)', 4).setAttribute('aria-pressed', 'false');
    for (const [mask, label] of MOD_BUTTONS) {
      const b = hit('data-mod', String(mask), `${label}: armed for the next key, a second tap undoes it`, SCREEN_H - BAR_ZONE - MOD_ZONE, MOD_H);
      b.hidden = true;
    }
  }
  // outside the screen: the way to every page, as the serial command layer does it (the pages of the choosers are not on the screen of this demo)
  if (mock.querySelector('.abc, .paging')) return;
  const group = document.createElement('div');
  group.setAttribute('role', 'group');
  if (profile.board === 'C2') {
    group.className = 'abc';
    group.setAttribute('aria-label', 'The three buttons under the screen: A previous page of the lit layer button, B the Locks page (held: the chooser), C next page of it');
    for (const name of ['A', 'B', 'C']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-button', name);
      b.textContent = name;
      group.appendChild(b);
    }
  } else {
    group.className = 'abc paging';
    group.setAttribute('aria-label', 'Page by page: previous page, the Locks page, next page');
    for (const [act, text, label] of /** @type {Array<[string, string, string]>} */ ([['prev', '\u2039', 'Previous page'], ['locks', 'Locks', 'Open or close the Locks page'], ['next', '\u203A', 'Next page']])) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-act', act);
      b.setAttribute('aria-label', label);
      b.textContent = text;
      group.appendChild(b);
    }
  }
  mock.appendChild(group);
}

/**
 * The click areas of the lock tiles, for a page whose markup has none: the layout of the Locks page of src/ui.cpp (Caps, Num and Scroll in one row over the
 * full height of the body in the normal images; the demo adds Compose and Kana in a second row, and its page has them in the markup).
 * @param {Document} document
 * @param {HTMLElement} screen
 * @param {import('./keylog.js').Profile} profile
 */
function addLockTiles(document, screen, profile) {
  const gap = 3;
  const names = ['Caps Lock', 'Num Lock', 'Scroll Lock', 'Compose', 'Kana'];
  const w3 = Math.floor((SCREEN_W - 4 * gap) / 3);
  const w2 = Math.floor((SCREEN_W - 3 * gap) / 2);
  const h = profile.lockCount > 3 ? Math.floor((profile.bodyH - 3 * gap) / 2) : profile.bodyH - 2 * gap;
  for (let i = 0; i < profile.lockCount; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hit tile';
    b.hidden = true;
    b.setAttribute('data-lock', String(i));
    b.setAttribute('data-x', String(i < 3 ? gap + i * (w3 + gap) : gap + (i - 3) * (w2 + gap)));
    b.setAttribute('data-y', String(profile.bodyY + (i < 3 ? gap : 2 * gap + h)));
    b.setAttribute('data-w', String(i < 3 ? w3 : w2));
    b.setAttribute('data-h', String(h));
    b.setAttribute('aria-label', names[i] ?? '');
    screen.appendChild(b);
  }
}

/**
 * Puts the demo on the page.
 * @param {Environment} env
 * @returns {{go: (page: number) => void, state: () => {page: number, mask: number}, leds: () => bigint, setLeds: (mask: bigint) => void, ledMode: (mode: string) => void, bar: (rgb: number[] | null) => void, pages: number, tour: import('./keylog.js').TourControl, currentBar: () => number[], onBar: (listener: (rgb: number[]) => void) => void, onPage: (listener: (page: number) => void) => void, onSmooth: (listener: (on: boolean) => void) => void} | null} null when the page has no demo
 */
export function start(env) {
  const { document, window, keymap, lockKeys, lockColors } = env;
  const profile = env.profile ?? DEMO_PROFILE;
  const PAGES = profile.pages;
  const LOCKS = profile.locks;
  const LAMP_PAGES = profile.lampPages;
  // the normal images have the LEDs of Num, Caps and Scroll only (LEDs 0 to 2); the demo has all of LED_ASSOC
  const ledMap = (env.ledMap ?? []).filter((entry) => profile.keyLeds || entry[2] < 3);
  const now = env.now ?? (() => new Date());
  const mock = document.getElementById('mock');
  if (!mock || !document.getElementById('mockimg')) return null;

  /**
   * @param {string} id
   * @returns {HTMLElement}
   */
  const byId = (id) => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`the page has no element #${id}`);
    return el;
  };
  /**
   * @param {string} selector
   * @returns {HTMLElement}
   */
  const inMock = (selector) => {
    const el = /** @type {HTMLElement | null} */ (mock.querySelector(selector));
    if (!el) throw new Error(`the demo has no element ${selector}`);
    return el;
  };
  const img = /** @type {HTMLImageElement} */ (byId('mockimg'));
  const status = byId('mockstatus');
  const logEl = document.getElementById('keylog');
  const clearButton = document.getElementById('keylog-clear');
  const screen = inMock('.screen');

  /** @type {Record<string, HTMLElement>} */
  const leds = {};
  mock.querySelectorAll('.bar .led').forEach((el) => {
    leds[el.getAttribute('data-lamp') ?? ''] = /** @type {HTMLElement} */ (el);
  });
  addNavigation(document, mock, screen, profile);
  if (!mock.querySelector('.hit.tile')) addLockTiles(document, screen, profile);
  const lockTiles = /** @type {HTMLElement[]} */ ([...mock.querySelectorAll('.hit.tile')]);

  let page = 0;
  /** Lower and Raise (include/Layers.h): armed once for the next tile, or locked. */
  const latch = new LayerLatch();
  /** The layer whose page buttons the bar shows: the layer of the page, flipped by the armed buttons (barLayer in src/ui.cpp). */
  const barLayer = () => shownLayer() ^ latch.armed(Date.now());
  /** The layer of the screen (shownLayer in src/ui.cpp): an open chooser of a set is the set's layer, Media's chooser Lower's, the others Base's; else the page's. */
  const shownLayer = () => {
    if (chooserAt) return chooserAt.set ? (chooserAt.set === 'Letters' ? 3 : 2) : chooserAt.group === 'media' ? 1 : 0;
    return layerOfPage(keymap, page, LOCKS);
  };
  const charNames = env.charNames ?? {};
  // The page's name of the armed layer in the strip ("Num · Super"; refreshStrip in src/ui.cpp): the screenshot has the strip of Base, so while a layer
  // with a name is armed the title and the name are drawn over the right part of it.
  const stripName = document.createElement('span');
  stripName.className = 'strip-name';
  stripName.setAttribute('aria-live', 'polite');
  stripName.setAttribute('data-x', '120');
  stripName.setAttribute('data-y', '0');
  stripName.setAttribute('data-w', String(SCREEN_W - 126));
  stripName.setAttribute('data-h', String(STRIP_H));
  stripName.hidden = true;
  screen.appendChild(stripName);
  /** The name of a keyboard usage, from a tile of the keymap that sends it. @param {number} usage @returns {string} */
  const nameOf = (usage) => keymap.flatMap((l) => l.tiles).find((t) => t[0] === 7 && t[1] === usage)?.[3] ?? `KEY_0x${hex(usage, 2)}`;
  let presses = 0;
  let last = '';
  let ledMode = 'on';
  /** @type {number[] | null} colours of the ten lamps that a demo sets; null shows the colour of the page */
  let barOverride = null;
  let back = 0;
  let mask = 0;
  /** The LEDs other than Num, Caps and Scroll that are lit, by LED number (bit n of the LED mask is usage n+1 of the HID LED page). */
  const litLeds = new Set();
  /** @type {Array<{el: HTMLElement, led: number}>} the LEDs drawn on the tiles of the current page */
  let tileDots = [];
  /** @type {HTMLElement[]} */
  let keyTiles = [];
  /** @type {Record<string, HTMLImageElement>} */
  const preloaded = {};

  /**
   * Places a click area on the screen from its data attributes, in percent so that it scales with the picture.
   * @param {HTMLElement} el
   */
  function place(el) {
    const n = (/** @type {string} */ name) => Number(el.getAttribute(name));
    el.style.left = `${n('data-x') / SCREEN_W * 100}%`;
    el.style.top = `${n('data-y') / SCREEN_H * 100}%`;
    el.style.width = `${n('data-w') / SCREEN_W * 100}%`;
    el.style.height = `${n('data-h') / SCREEN_H * 100}%`;
  }
  mock.querySelectorAll('.hit').forEach((el) => place(/** @type {HTMLElement} */ (el)));
  place(stripName);

  /** @type {Array<(rgb: number[]) => void>} */
  const barListeners = [];
  /** @type {Array<(page: number) => void>} */
  const pageListeners = [];
  /** @type {Array<(on: boolean) => void>} */
  const smoothListeners = [];
  /** @type {number[]} what the ten LEDs show now, as 0xRRGGBB */
  let barNow = new Array(10).fill(0);

  /**
   * The LED of a key, if it has one (LED_ASSOC in include/Keymap.h).
   * @param {Binding | undefined} tile
   * @returns {{led: number, colour: string, name: string, differs: boolean} | null}
   */
  function ledOfTile(tile) {
    if (!tile) return null;
    const found = ledMap.find((entry) => entry[0] === tile[0] && entry[1] === tile[1]);
    return found ? { led: found[2], colour: found[3], name: found[4], differs: found[5] === 1 } : null;
  }

  /**
   * Whether a LED is lit. Num, Caps and Scroll are the locks of the Locks page (mask: Caps 1, Num 2, Scroll 4).
   * @param {number} led
   */
  function ledOn(led) {
    return led === 1 ? (mask & 1) !== 0 : led === 0 ? (mask & 2) !== 0 : led === 2 ? (mask & 4) !== 0 : litLeds.has(led);
  }

  /**
   * @param {number} led
   * @param {boolean} on
   */
  function setLed(led, on) {
    if (led === 1 || led === 0 || led === 2) {
      const bit = led === 1 ? 1 : led === 0 ? 2 : 4;
      mask = on ? mask | bit : mask & ~bit;
    } else if (on) litLeds.add(led);
    else litLeds.delete(led);
  }

  /** All lit LEDs as the mask of the keyboard output report. */
  function ledMask() {
    let m = 0n;
    for (let led = 0; led < 56; led++) if (ledOn(led)) m |= 1n << BigInt(led);
    return m;
  }

  /**
   * Shows a LED state as the shell command hostleds does.
   * @param {bigint} m
   */
  function setLedMask(m) {
    mask = (m >> 1n & 1n ? 1 : 0) | (m & 1n ? 2 : 0) | (m >> 2n & 1n ? 4 : 0);
    litLeds.clear();
    for (let led = 3; led < 56; led++) if ((m >> BigInt(led)) & 1n) litLeds.add(led);
    refreshLeds();
  }

  /** The LEDs on the tiles and on the LED bar follow the state. */
  function refreshLeds() {
    for (const { el, led } of tileDots) el.hidden = !ledOn(led);
    drawBar();
  }

  /**
   * What the program on the host does with a key that has a LED (the HID-BPF program, docs/plans/hid-ebpf-leds.md): the LED switches with every press, except
   * for a key whose LED means something other than the key (F13 to F24): that one only switches when Lower or Raise was armed, because the firmware then puts a
   * marker in the report (src/ui.cpp, ui_press; it was the Fn button until 2026-12-14). A Shift is a single shot: the next key that is not a modifier switches it
   * off again. Nothing here is sent to a computer.
   * @param {Binding | undefined} tile
   * @param {boolean} layered whether Lower or Raise was armed for this press
   */
  function pressedLed(tile, layered) {
    const isModifier = tile !== undefined && tile[0] === 7 && tile[1] >= 0xE0 && tile[1] <= 0xE7;
    if (!isModifier) litLeds.delete(6);
    const own = ledOfTile(tile);
    if (own && (!own.differs || layered)) setLed(own.led, !ledOn(own.led));
    refreshLeds();
  }

  /** Whether a press now switches the LED of F13 to F24 as well: Lower or Raise armed, in the demo image (the others have no such LEDs). */
  const layeredNow = () => profile.keyLeds && latch.armed(Date.now()) !== 0;
  /** The modifiers of the modifier row that are armed for the next key tile (KeyLatch of include/HidReports.h): nothing is sent before that key. @type {Set<number>} */
  const armedMods = new Set();
  const modButtons = /** @type {HTMLElement[]} */ ([...mock.querySelectorAll('[data-mod]')]);
  const slotButtons = /** @type {HTMLElement[]} */ ([...mock.querySelectorAll('[data-slot]')]);
  const layerButtons = /** @type {HTMLElement[]} */ ([...mock.querySelectorAll('[data-layer]')]);
  /** @type {HTMLElement[]} the small buttons at the corner of the page buttons that open their choosers */
  const openers = [];

  /**
   * The modifiers go out with the next key tile and are done then, as in the firmware (a modifier key itself is not a key tile of this kind).
   * @param {Binding} tile
   * @returns {Binding} the tile with the armed modifiers added
   */
  function withArmedMods(tile) {
    let extra = 0;
    for (const armed of armedMods) extra |= armed;
    const isKeyboardKey = tile[0] === 7 && !(tile[1] >= 0xE0 && tile[1] <= 0xE7);
    if (extra === 0 || !isKeyboardKey) return tile;
    armedMods.clear();
    refreshChrome();
    return [tile[0], tile[1], tile[2] | extra, tile[3], tile[4]];
  }

  /**
   * The chrome follows the page: the modifier row only on Nav, Num and Digits; the buttons share the width like the tiles above them; armed ones are amber, the ones that Meh, Hyper or a single modifier exclude are greyed.
   */
  function refreshChrome() {
    const layer = page < LOCKS ? keymap[page] : undefined;
    const armedNow = latch.armed(Date.now());
    // with a layer armed the strip leads with it (the screenshot has the page's own layer): drawn over the picture, with the page's name of the layer
    const showStrip = layer !== undefined && !chooserAt && armedNow > 0;
    stripName.hidden = !showStrip;
    if (layer && showStrip) {
      const layerName = layerNameOf(layer, armedNow);
      const name = document.createElement('b');
      name.textContent = layerName ?? '';
      name.style.color = stripNameColour(armedNow);
      stripName.replaceChildren(`${LAYER_NAMES[armedNow]} \u00B7 ${layer.title}${layerName ? ' \u00B7 ' : ''}`, name);
    }
    const row = layer !== undefined && hasModRow(layer);
    const count = MOD_BUTTONS.length;
    modButtons.forEach((el, i) => {
      const bit = Number(el.getAttribute('data-mod'));
      const c = cell(SCREEN_W, count, i);
      el.setAttribute('data-x', String(c.pos));
      el.setAttribute('data-w', String(c.size));
      place(el);
      el.hidden = !row;
      const usable = canArm(armedMods, bit);
      el.classList.toggle('armed', armedMods.has(bit));
      el.classList.toggle('greyed', !usable);
      /** @type {HTMLButtonElement} */ (el).disabled = !usable;
      el.setAttribute('aria-pressed', String(armedMods.has(bit)));
    });
    // The page buttons show the pages of the bar's layer; the screenshot shows those of the page's own layer, so while Lower or Raise changes them the
    // buttons carry their names over the picture.
    const shown = shownLayer();
    const bl = barLayer();
    slotButtons.forEach((el, k) => {
      const slot = BAR_SLOTS[bl]?.[k];
      if (!slot) return;
      el.setAttribute('aria-label', `${slot.name} (${LAYER_NAMES[bl]})`);
      el.classList.toggle('current', slotShown(keymap, page, LOCKS, slot));
      el.classList.toggle('relabel', bl !== shown);
      el.textContent = bl !== shown ? slot.name : '';
    });
    layerButtons.forEach((el, k) => {
      const hold = latch.hold(k === 0 ? 0 : 1);
      el.classList.toggle('once', hold === 'once');
      el.classList.toggle('locked', hold === 'lock');
      el.setAttribute('aria-pressed', String(hold !== 'off'));
    });
    openers.forEach((el, k) => {
      const which = chooserOfSlot(BAR_SLOTS[bl]?.[k]);
      el.hidden = which === undefined;
      if (which) el.setAttribute('data-chooser', which.set ?? which.group);
    });
    drawBar();                                            // the status display shows the armed modifiers and the layers
  }
  /** The title of the current page: a key layer, the Locks page or one of the three pages of the lamps. */
  function pageTitle() {
    return page < LOCKS ? keymap[page]?.title ?? '' : page === LOCKS ? 'Locks' : LAMP_PAGES[page - LOCKS - 1] ?? '';
  }

  /**
   * The lit LEDs of the tiles of a key page light the lamps beside their rows (overlayTileLeds in src/ui.cpp).
   * @param {number[][]} colours the ten colours before
   * @returns {number[][]}
   */
  function tileOverlay(colours) {
    const layer = keymap[page];
    if (page >= LOCKS || !layer) return colours;
    /** @type {Array<{index: number, colour: number[]}>} */
    const lit = [];
    layer.tiles.forEach((tile, index) => {
      const own = ledOfTile(tile);
      if (own && ledOn(own.led)) lit.push({ index, colour: parseColor(own.colour) });
    });
    const lamps = tileLamps(layer.rows, layer.cols, lit);
    return colours.map((c, lamp) => lamps[lamp] ?? c);
  }

  /** @type {number | undefined} */
  let breathTimer;
  /** The status display now (barStatus in src/ui.cpp); a layer armed once breathes, so the bar is painted again while it is. */
  function statusNow() {
    latch.expire(Date.now());
    const layers = { lower: latch.hold(0), raise: latch.hold(1) };
    let mods = 0;
    for (const armed of armedMods) mods |= armed;
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const breathing = layers.lower === 'once' || layers.raise === 'once';
    if (breathing && !still && breathTimer === undefined) breathTimer = window.setTimeout(() => { breathTimer = undefined; drawBar(); }, 40);
    return statusColours(mask, keymap[page]?.color ?? '#000000', lockColors, mods, layers, still ? 160 : breathLevel(performance.now()));
  }
  /** @type {number | undefined} */
  let onceTimer;
  /** The layers armed once end after ONCE_MS unused: the chrome follows. */
  function watchOnce() {
    if (onceTimer !== undefined) window.clearTimeout(onceTimer);
    onceTimer = latch.hold(0) === 'once' || latch.hold(1) === 'once' ? window.setTimeout(() => { onceTimer = undefined; refreshChrome(); }, ONCE_MS + 10) : undefined;
  }
  /**
   * What a tap on a tile sends now: the corner of the armed layer (typedTile), or with an armed Shift of the modifier row the Lower character of a Unicode pair
   * (HIDManager::send); the armed modifiers go out with a key. The layers armed once are used up.
   * @param {Binding} tile
   * @param {number} [on] the key layer the tile is on (the shell command key presses a tile of any page)
   * @returns {Description | null}
   */
  function sendTile(tile, on = page) {
    const layer = latch.armed(Date.now());
    const sent = typedTile(tile, layer, keymap[on]?.pad === 'numlock', (mask & 2) !== 0, nameOf);
    const unicode = (sent[5] ?? 0) > 0;
    const d = unicode ? describe(sent, layer === 0 && armedMods.has(2)) : describe(withArmedMods(sent));
    if (unicode && armedMods.size > 0) armedMods.clear();     // used up, never sent to the host
    latch.used();
    refreshChrome();
    return d;
  }

  function drawBar() {
    const dark = ledMode === 'off' || (ledMode === 'locks' && page < LOCKS);
    const colours = barOverride ? barOverride.map((rgb) => [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255]) : dark ? Array.from({ length: 10 }, () => [0, 0, 0]) : ledMode === 'on' && page < LOCKS ? statusNow() : tileOverlay(barColours(page, mask, keymap[page]?.color ?? '#000000', lockColors, profile));
    colours.forEach((c, lamp) => {
      const led = leds[String(lamp)];
      if (!led) return;
      const lit = c.some((v) => v > 0);
      led.style.background = lit ? `rgb(${c.join(',')})` : '';
      led.style.boxShadow = lit ? `0 0 10px 2px rgba(${c.join(',')},.55)` : '';
    });
    barNow = colours.map((c) => ((c[0] ?? 0) << 16) | ((c[1] ?? 0) << 8) | (c[2] ?? 0));
    barListeners.forEach((listener) => listener(barNow));
  }

  /**
   * @param {string} className
   * @param {string[]} parts
   * @returns {HTMLElement}
   */
  function line(className, parts) {
    const el = document.createElement('div');
    el.className = `kl ${className}`;
    el.textContent = parts.join('  ');
    return el;
  }

  /** What a tap would send, written into the log. Nothing is sent. @param {Description} d */
  function log(d) {
    if (!logEl) return;
    logEl.querySelector('.keylog-empty')?.remove();
    const d2 = now();
    const time = [d2.getHours(), d2.getMinutes(), d2.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
    const name = d.text + (d.label ? `  (tile "${d.label.replace(/^\+/u, '')}")` : '');
    if (d.blocked) {
      logEl.append(line('blocked', [time, '⛔', name, d.kind, d.detail, '— shown, never sent: on the device this tile powers down or suspends the computer']));
    } else {
      presses++;
      last = d.text.replace(/\s+/gu, '_');
      logEl.append(line('down', [time, '▼', name, d.kind, `report ${hex(d.down[0], 2)}: ${bytes(d.down[1])}`, `(${d.detail})`]));
      if (d.up) logEl.append(line('up', [time, '▲', 'release', d.kind, `report ${hex(d.up[0], 2)}: ${bytes(d.up[1])}`]));
    }
    while (logEl.children.length > MAX_LOG_LINES) logEl.firstElementChild?.remove();
    logEl.scrollTop = logEl.scrollHeight;
  }
  clearButton?.addEventListener('click', () => logEl?.replaceChildren());

  /** @param {HTMLElement} el */
  function flash(el) {
    el.classList.add('pressed');
    window.setTimeout(() => el.classList.remove('pressed'), FLASH_MS);
  }

  /** The tiles of the current key page as click areas, from the keymap that the firmware is built from. */
  function buildTiles() {
    keyTiles.forEach((el) => el.remove());
    keyTiles = [];
    tileDots = [];
    const layer = keymap[page];
    if (page >= LOCKS || !layer) return;
    for (const rect of tileRects(layer, profile)) {
      const tile = layer.tiles[rect.index];
      const description = tile ? describe(tile) : null;
      if (!description) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hit ktile';
      button.setAttribute('data-x', String(rect.x));
      button.setAttribute('data-y', String(rect.y));
      button.setAttribute('data-w', String(rect.w));
      button.setAttribute('data-h', String(rect.h));
      button.setAttribute('aria-label', description.text);
      // the tooltip says what a tap sends now: the corner of the armed layer with its name on this page, a character with its Unicode name
      const tell = () => { if (tile) button.title = hoverText(layer, tile, latch.armed(Date.now()), (mask & 2) !== 0, nameOf, charNames); };
      button.addEventListener('pointerenter', tell);
      button.addEventListener('focus', tell);
      if (description.blocked) button.setAttribute('data-blocked', 'true');
      place(button);
      const own = ledOfTile(tile);
      if (own) {
        // The screenshot shows the LED dark (the board draws it in the top right corner of the tile): this one lights it.
        const dot = document.createElement('span');
        dot.className = 'kled';
        dot.title = `LED: ${own.name}`;
        dot.setAttribute('aria-hidden', 'true');
        const tint = vivid(own.colour);       // vivid on the tile; the pastel tint is for the LED bar
        dot.style.background = tint;
        dot.style.boxShadow = `0 0 6px 1px ${tint}`;
        dot.style.width = `${8 / rect.w * 100}%`;
        dot.style.height = `${8 / rect.h * 100}%`;
        dot.style.top = `${3 / rect.h * 100}%`;
        dot.style.right = `${3 / rect.w * 100}%`;
        dot.hidden = !ledOn(own.led);
        button.append(dot);
        tileDots.push({ el: dot, led: own.led });
      }
      button.addEventListener('click', () => {
        flash(button);
        const layered = layeredNow();                     // before the press: a layer armed once is used up by it
        const sent = tile && !description.blocked ? sendTile(tile) ?? description : description;
        log(sent);
        if (!description.blocked) pressedLed(tile, layered);
        const led = ledOfTile(tile);
        const marker = layered && led?.differs ? ` Lower or Raise was on: the report carries the marker ${led.led + 1} for the LED, so the host program switched it.` : '';
        status.textContent = `Tile: ${sent.text}. The report is in the log; nothing was sent.${led ? ` LED ${led.name} is ${ledOn(led.led) ? 'on' : 'off'}.` : ''}${marker}`;
      });
      screen.append(button);
      keyTiles.push(button);
    }
  }

  /** Loads the pictures that the next tap is likely to need. */
  function preload() {
    const want = [pageImage((page + 1) % PAGES, mask, profile), pageImage((page + PAGES - 1) % PAGES, mask, profile), pageImage(LOCKS, 0, profile)];
    if (page === LOCKS) for (let m = 0; m < 8; m++) want.push(pageImage(LOCKS, m, profile));
    for (const src of want) {
      if (!src || preloaded[src]) continue;
      const image = new window.Image();
      image.src = src;
      preloaded[src] = image;
    }
  }

  function render() {
    const title = pageTitle();
    if (page <= LOCKS) img.src = pageImage(page, mask, profile);
    img.alt = page < LOCKS ? `${profile.boardName} screenshot of the page ${title}` : page === LOCKS ? `${profile.boardName} screenshot of the Locks page` : `The ${title} page of the ${profile.boardName}`;
    img.style.visibility = page > LOCKS ? 'hidden' : '';
    lockTiles.forEach((tile) => { tile.hidden = page !== LOCKS; });
    status.textContent = page < LOCKS
      ? `Page ${page + 1} of ${PAGES}: ${title}. The LED bars show its colour, ${keymap[page]?.color ?? ''}.`
      : page === LOCKS ? `Locks page: ${lockText(mask)}. Tap a tile to switch it, tap the title to go back.`
        : `Page ${page + 1} of ${PAGES}: ${title}. The lamps are drawn by the PC: start a demo to see them.`;
    drawBar();
    buildTiles();
    refreshChrome();
    pageListeners.forEach((listener) => listener(page));
    try {
      window.history.replaceState(null, '', `#${page}`);
    } catch {
      // a page opened from a file may refuse to change its address
    }
    preload();
  }

  /** @param {number} p */
  function go(p) {
    closeChooser();
    page = (p + PAGES) % PAGES;
    render();
  }
  const next = () => go(page + 1);
  const prev = () => go(page - 1);
  const title = () => {
    if (page === LOCKS) {
      go(back);
    } else {
      back = page;
      go(LOCKS);
    }
  };

  // The CoreS3 has the bottom bar on the screen; the Core2 has the buttons A (previous), B (Locks) and C (next) under it.
  mock.querySelector('[data-act="prev"]')?.addEventListener('click', prev);
  mock.querySelector('[data-act="next"]')?.addEventListener('click', next);
  mock.querySelector('[data-act="locks"]')?.addEventListener('click', title);
  modButtons.forEach((el) => {
    el.addEventListener('click', () => {
      const bit = Number(el.getAttribute('data-mod'));
      if (!canArm(armedMods, bit)) return;
      if (armedMods.has(bit)) armedMods.delete(bit);
      else armedMods.add(bit);
      refreshChrome();
      const names = MOD_BUTTONS.filter(([m]) => armedMods.has(m)).map(([, name]) => name);
      status.textContent = names.length ? `Armed for the next key: ${names.join(', ')}. Nothing is sent before that key; a second tap undoes it.` : 'No modifier is armed.';
    });
  });
  /**
   * A tap on Lower (0) or Raise (1).
   * @param {0 | 1} k
   * @returns {'off' | 'once' | 'lock'}
   */
  function tapLayer(k) {
    const hold = latch.tap(k, Date.now());
    watchOnce();
    refreshChrome();
    const armed = latch.armed(Date.now());
    status.textContent = armed === 0 ? 'No layer is armed.'
      : `${LAYER_NAMES[armed]} ${hold === 'lock' ? 'locked' : 'armed'}: ${armed === 3 ? 'the green corner (bottom left)' : armed === 2 ? 'the blue corner (top right)' : 'the brown corner (bottom right)'} of a tile, and the page buttons of ${LAYER_NAMES[barLayer()]}.${hold === 'once' ? ' For the next tile; tap again quickly to lock it.' : ''}`;
    return hold;
  }
  layerButtons.forEach((el, k) => { el.addEventListener('click', () => { tapLayer(k === 0 ? 0 : 1); }); });
  /**
   * A page button (ui_slot in src/ui.cpp): it ends the armed layers and goes to its page; a long press opens the chooser of a group or a set (Locks and Settings treat it as a tap).
   * @param {number} k 0 to 2
   * @param {boolean} long
   * @returns {string | null} the name of the button, or null when it does nothing
   */
  function pressSlot(k, long) {
    const slot = BAR_SLOTS[barLayer()]?.[k];
    if (!slot) return null;
    latch.clear();
    if (long && slot.kind !== 'locks' && slot.kind !== 'settings') {     // Locks and Settings ignore a long press, as on the board
      const which = chooserOfSlot(slot);
      if (!which || !openChooser(which.group, which.set)) { refreshChrome(); return null; }
      refreshChrome();
      return slot.name;
    }
    const target = slotPage(keymap, page, LOCKS, slot);
    if (target < 0) {
      refreshChrome();
      status.textContent = slot.kind === 'settings' ? 'Settings: the screen of the board has its settings here; this web page does not draw them.' : `${slot.name}: no page.`;
      return slot.kind === 'settings' ? slot.name : null;
    }
    go(target);
    return slot.name;
  }
  slotButtons.forEach((el, k) => { el.addEventListener('click', () => { pressSlot(k, false); }); });
  // The choosers: on the board a long press on a layer button opens a screen with the other pages of its group (Apps: the apps, Locks and Settings; Num: four groups of Unicode
  // pages, then the pages of one group; Media: its pages). A long press does not work on a web page, so a small button at the corner of the layer button opens the same screen.
  // Like on the board it covers the page and the layer bar, and Back goes up one level.
  /** @type {HTMLElement | undefined} */
  let chooser;
  /** @type {{group: string, set: string | undefined} | undefined} */
  let chooserAt;
  const closeChooser = () => {
    const was = chooserAt !== undefined;
    chooser?.remove(); chooser = undefined; chooserAt = undefined;
    if (was) refreshChrome();
    document.querySelectorAll('.chooser-open').forEach((el) => el.setAttribute('aria-expanded', 'false'));
  };
  const screenEl = /** @type {HTMLElement | null} */ (mock.querySelector('.screen'));
  const groupLabels = /** @type {Record<string, string>} */ ({ apps: 'Apps', nav: 'Navigation', num: 'Numbers and symbols', media: 'Media' });
  /**
   * The chooser that a long press on a page button opens: a group's (Apps, Num; Media's from its levels), or the pages of a set; none for Nav, Locks and Settings.
   * @param {import('./keylog.js').BarSlot | undefined} slot
   * @returns {{group: string, set: string | undefined} | undefined}
   */
  function chooserOfSlot(slot) {
    if (!slot) return undefined;
    const which = slot.kind === 'group' || slot.kind === 'level' ? { group: slot.group, set: undefined } : slot.kind === 'set' ? { group: 'num', set: slot.set } : undefined;
    if (!which || which.group === 'nav') return undefined;
    const entries = entriesOf(which.group, which.set);
    return entries.length > 0 ? which : undefined;
  }
  const entriesOf = (/** @type {string} */ name, /** @type {string | undefined} */ set) => chooserEntries(keymap, name, set, LOCKS, profile.lampPages);
  /**
   * Draws the chooser of a layer button (at its first level, or inside a group of Num).
   * @param {string} name
   * @param {string | undefined} set
   * @returns {boolean} false when the button has no chooser
   */
  function openChooser(name, set) {
    const entries = entriesOf(name, set);
    if (!screenEl || entries.length === 0 || (set !== undefined && !entries.some((e) => e.kind === 'page'))) return false;
    chooser?.remove();
    chooserAt = { group: name, set };
    chooser = document.createElement('div');
    chooser.className = 'chooser';
    chooser.setAttribute('role', 'menu');
    chooser.setAttribute('data-for', name);
    chooser.setAttribute('aria-label', `${groupLabels[name] ?? name}${set ? `, ${set}` : ''}: pages`);
    for (const entry of entries) {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.className = 'chooser-item';
      item.textContent = entry.title;
      if (entry.kind === 'set') {                               // a group tile: the number of its pages on a line of its own
        const count = document.createElement('small');
        count.textContent = `${entry.count} pages`;
        item.appendChild(count);
        item.addEventListener('click', () => { openChooser(name, entry.set); });
      } else {
        item.addEventListener('click', () => { closeChooser(); go(entry.index); });
      }
      chooser.appendChild(item);
    }
    const goBack = document.createElement('button');
    goBack.type = 'button';
    goBack.setAttribute('role', 'menuitem');
    goBack.className = 'chooser-item chooser-back';
    goBack.textContent = '\u2190 Back';
    goBack.addEventListener('click', () => { if (set === undefined) closeChooser(); else openChooser(name, undefined); });
    chooser.appendChild(goBack);
    screenEl.appendChild(chooser);
    refreshChrome();
    document.querySelectorAll('.chooser-open').forEach((el) => el.setAttribute('aria-expanded', String(el.getAttribute('data-chooser') === (set ?? name))));
    status.textContent = set ? `${groupLabels[name] ?? name}, ${set}: the pages of the group. Back goes up one level.` : `${groupLabels[name] ?? name}: the pages of the button. Back closes it.`;
    return true;
  }
  if (screenEl) {
    for (let k = 0; k < 3; k++) {
      const c = cell(SCREEN_W, 5, k + 1);
      const opener = document.createElement('button');
      opener.type = 'button';
      opener.className = 'hit chooser-open';
      opener.textContent = '\u22EF';
      opener.setAttribute('aria-label', 'Chooser: the other pages of the button (on the board a long press on the page button)');
      opener.setAttribute('aria-expanded', 'false');
      opener.style.left = `${(c.pos + c.size - 26) / SCREEN_W * 100}%`;
      opener.style.top = `${(SCREEN_H - 2 - BAR_H) / SCREEN_H * 100}%`;
      opener.style.width = `${24 / SCREEN_W * 100}%`;
      opener.style.height = `${BAR_H / SCREEN_H * 100}%`;
      opener.hidden = true;
      opener.addEventListener('click', () => {
        const which = chooserOfSlot(BAR_SLOTS[barLayer()]?.[k]);
        if (!which) return;
        if (chooserAt?.group === which.group && chooserAt.set === which.set) closeChooser();
        else pressSlot(k, true);
      });
      screenEl.appendChild(opener);
      openers.push(opener);
    }
  }
  // The Core2 buttons (docs/plans/page-navigation.md, section 5): A and C go to the previous and the next page of the lit layer button, going round; a short B is the Locks page
  // and back; B held for 0.6 s opens the chooser of the lit button.
  const groupsOfPages = () => [...keymap.slice(0, LOCKS).map((l) => l.group ?? 'other'), 'apps', ...profile.lampPages.map(() => 'media')];
  const prevInButton = () => go(ringPage(groupsOfPages(), page, -1));
  const nextInButton = () => go(ringPage(groupsOfPages(), page, +1));
  /** @type {Record<string, () => void>} */
  const buttonActions = { A: prevInButton, B: title, C: nextInButton };
  let heldB = false;
  /** @type {number | undefined} */
  let heldTimer;
  mock.querySelector('.abc [data-button="B"]')?.addEventListener('pointerdown', () => {
    heldB = false;
    heldTimer = window.setTimeout(() => { heldB = openChooser(groupsOfPages()[page] ?? '', undefined); }, 600);
  });
  for (const stop of ['pointerup', 'pointerleave', 'pointercancel']) mock.querySelector('.abc [data-button="B"]')?.addEventListener(stop, () => { window.clearTimeout(heldTimer); });
  mock.querySelectorAll('.abc [data-button]').forEach((el) => {
    el.addEventListener('click', () => {
      if (heldB) { heldB = false; return; }                     // the hold opened the chooser: the release is not a press
      buttonActions[el.getAttribute('data-button') ?? '']?.();
    });
  });

  lockTiles.forEach((tile) => {
    tile.addEventListener('click', () => {
      const k = Number(tile.getAttribute('data-lock'));
      const label = tile.getAttribute('aria-label') ?? LOCK_NAMES[k] ?? '';
      const key = lockKeys[k] ? describe(lockKeys[k]) : null;
      if (key) {
        key.text = `${label} key (${key.text})`;
        flash(tile);
        log(key);
      }
      if (k < LOCK_NAMES.length) {
        mask ^= 1 << k;
        render();
      } else {
        status.textContent = `${label}: its key is in the log. On Linux nothing lights this LED, so the tile stays off.`;
      }
    });
  });

  // The arrow keys of the keyboard, and a swipe on a touch screen.
  mock.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      prev();
      event.preventDefault();
    } else if (event.key === 'ArrowRight') {
      next();
      event.preventDefault();
    }
  });
  /** @type {{x: number, y: number} | null} */
  let touchStart = null;
  screen.addEventListener('touchstart', (event) => {
    const t = event.changedTouches[0];
    if (t) touchStart = { x: t.clientX, y: t.clientY };
  }, { passive: true });
  screen.addEventListener('touchend', (event) => {
    const t = event.changedTouches[0];
    if (!touchStart || !t) return;
    const dx = t.clientX - touchStart.x;
    const dy = t.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) {
      if (dx < 0) next(); else prev();
    }
  }, { passive: true });

  /**
   * What a touch at a point of the screen does. A point on, or within 2 pixels of, a tile that powers the computer down is refused.
   * @param {number} x
   * @param {number} y
   * @param {boolean} touch whether to touch; false only asks
   * @returns {'ok' | 'refused' | 'none'}
   */
  function tapAt(x, y, touch) {
    const candidates = page === LOCKS ? lockTiles : keyTiles;
    /** @param {HTMLElement} el @param {number} margin */
    const inside = (el, margin) => {
      const n = (/** @type {string} */ name) => Number(el.getAttribute(name));
      return x >= n('data-x') - margin && x < n('data-x') + n('data-w') + margin && y >= n('data-y') - margin && y < n('data-y') + n('data-h') + margin;
    };
    if (candidates.some((el) => el.getAttribute('data-blocked') === 'true' && inside(el, 2))) return 'refused';
    const hit = candidates.find((el) => inside(el, 0));
    if (!hit) return 'none';
    if (touch) hit.click();
    return 'ok';
  }

  /**
   * Presses a tile as the shell command key does, without showing its page.
   * @param {number} layer
   * @param {number} tile
   * @returns {boolean}
   */
  function pressTile(layer, tile) {
    if (layer === LOCKS) {
      const el = lockTiles[tile];
      if (!el) return false;
      el.click();
      return true;
    }
    const binding = keymap[layer]?.tiles[tile];
    const probe = binding ? describe(binding) : null;
    if (!binding || !probe || probe.blocked) return false;
    const layered = layeredNow();
    const d = sendTile(binding, layer) ?? probe;
    log(d);
    pressedLed(binding, layered);
    return true;
  }

  /** @returns {import('./shell.js').Rect[]} */
  function rects() {
    if (page === LOCKS) {
      return lockTiles.map((el, index) => ({ index, x: Number(el.getAttribute('data-x')), y: Number(el.getAttribute('data-y')), w: Number(el.getAttribute('data-w')), h: Number(el.getAttribute('data-h')), name: el.getAttribute('aria-label') ?? '' }));
    }
    const layer = keymap[page];
    if (!layer) return [];
    return tileRects(layer, profile).map((r) => ({ ...r, name: layer.tiles[r.index]?.[4]?.replace(/^\+/u, '') ?? layer.tiles[r.index]?.[3] ?? '' }));
  }

  // The tour of every key (shell command tour, src/DemoTour.cpp): every key page of the image in Base and in each layer it names, each tile, the layer bar and
  // the modifier row framed one by one, then the Locks page with its lock states; the page, the layers and the LEDs come back at the end. A touch stops it.
  /** @typedef {import('./keylog.js').TourStep} TourStep */
  /** @type {{steps: TourStep[], at: number, ms: number, started: number, timer: number | undefined, lit: HTMLElement | null, from: number, leds: bigint} | null} */
  let tour = null;
  let lastTour = { ms: TOUR_DEFAULT_MS, steps: 0, elapsed: 0 };
  function tourUnlight() {
    tour?.lit?.classList.remove('tour-lit');
    if (tour) tour.lit = null;
  }
  function tourStep() {
    if (!tour) return;
    tourUnlight();
    const step = tour.steps[tour.at];
    if (!step) {
      endTour();
      return;
    }
    tour.at++;
    switch (step.kind) {
      case 'show':
        if (page !== step.page) go(step.page);
        latch.lock(step.layer);
        refreshChrome();
        break;
      case 'tile': tour.lit = (step.page === LOCKS ? lockTiles : keyTiles)[step.index] ?? null; break;
      case 'bar': tour.lit = (step.index === 0 ? layerButtons[0] : step.index === TOUR_BAR_BUTTONS - 1 ? layerButtons[1] : slotButtons[step.index - 1]) ?? null; break;
      case 'mod': tour.lit = modButtons[step.index] ?? null; break;
      case 'leds': setLedMask(BigInt(step.index)); break;
    }
    tour.lit?.classList.add('tour-lit');
    tour.timer = window.setTimeout(tourStep, tour.ms);
  }
  function endTour() {
    if (!tour) return;
    window.clearTimeout(tour.timer);
    tourUnlight();
    const { from, leds: ledsBefore, ms, at, started } = tour;
    tour = null;
    lastTour = { ms, steps: at, elapsed: Date.now() - started };
    setLedMask(ledsBefore);
    latch.clear();
    go(from);
    refreshChrome();
  }
  /** @param {number} ms the pace @returns {number} the stops: the key pages of the image and the Locks page */
  function startTour(ms) {
    endTour();
    tour = { steps: tourSteps(keymap, profile, lockTiles.length), at: 0, ms, started: Date.now(), timer: undefined, lit: null, from: page, leds: ledMask() };
    tourStep();
    return keymap.filter((l) => !l.demo).length + 1;
  }
  screen.addEventListener('pointerdown', (e) => { if (tour && e.isTrusted) endTour(); });
  const tourApi = {
    start: startTour,
    stop: endTour,
    status: () => (tour ? { running: true, ms: tour.ms, steps: tour.at, elapsed: Date.now() - tour.started } : { running: false, ...lastTour }),
  };

  if (env.help) {
    const shell = createShell({
      board: profile.board,
      image: profile.id === 'demo' ? 'demo' : 'pad',
      help: env.help,
      api: {
        pages: PAGES,
        page: () => page,
        title: () => (page > LOCKS ? LAMP_STATE_TITLES[page - LOCKS - 1] ?? '' : pageTitle()),
        layout: () => [
          ...keymap.slice(0, LOCKS).map((l) => ({ group: l.group ?? 'other', title: l.title, ...(l.level ? { level: l.level } : {}), ...(l.set ? { set: l.set } : {}), ...(l.names ? { names: l.names } : {}) })),
          { group: 'apps', title: 'Locks' },
          ...Array.from({ length: PAGES - LOCKS - 1 }, (_, i) => ({ group: 'media', title: LAMP_PAGES[i] ?? '' })),
        ],
        chooser: { open: openChooser, at: () => chooserAt },
        layers: {
          tap: (/** @type {0 | 1} */ k) => tapLayer(k),
          hold: (/** @type {0 | 1} */ k) => latch.hold(k),
          bar: barLayer,
          slot: (/** @type {number} */ k, /** @type {boolean} */ long) => pressSlot(k, long),
        },
        go,
        mask: () => mask,
        ledMask,
        setLedMask,
        stats: () => ({ presses, last }),
        rects,
        tap: tapAt,
        press: pressTile,
        leds: (mode) => { ledMode = mode; drawBar(); },
        smooth: (on) => smoothListeners.forEach((listener) => listener(on)),
        extra: env.extra,
        ...(profile.id === 'demo' ? { tour: tourApi } : {}),
      },
    });
    attachShell(document, shell);
  }

  const fromHash = parseInt(window.location.hash.replace('#', ''), 10);
  if (fromHash >= 0 && fromHash < PAGES) page = fromHash;
  render();
  return {
    go,
    state: () => ({ page, mask }),
    /** The lit LEDs as the mask of the keyboard output report, and a way to set them as the shell command hostleds does. */
    leds: () => ledMask(),
    setLeds: setLedMask,
    /** The mode of the LED bar, as set led does: off, locks, on (the status display) or layer. */
    ledMode: (/** @type {string} */ mode) => { ledMode = mode; drawBar(); },
    /** A demo sets the ten lamps of the bar; null gives the bar back to the page. */
    bar: (/** @type {number[] | null} */ rgb) => { barOverride = rgb; drawBar(); },
    pages: PAGES,
    /** The tour of every key (the demo image only): start with a pace in ms, stop, and its state, as the shell command tour. */
    tour: tourApi,
    /** What the ten LEDs of the fake board show now: the colour of the page, the locks, a demo or an effect. */
    currentBar: () => [...barNow],
    /** Tells the listener whenever the LEDs change. */
    onBar: (/** @type {(rgb: number[]) => void} */ listener) => { barListeners.push(listener); },
    /** Tells the listener whenever another page is shown. */
    onPage: (/** @type {(page: number) => void} */ listener) => { pageListeners.push(listener); },
    /** Tells the listener when `set smooth on|off` is typed in the shell. */
    onSmooth: (/** @type {(on: boolean) => void} */ listener) => { smoothListeners.push(listener); },
  };
}
