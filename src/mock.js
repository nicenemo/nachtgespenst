// The CoreS3 or the Core2 in the browser (the profile of a firmware image, keylog.js): the screenshots of the real board stitched into a page that can be paged and clicked.
// The arrows and the title (which opens and closes the Locks page) work as on the device; on the Locks page the Caps, Num and Scroll tiles switch
// between eight real screenshots and the two LED bars follow the rule of the firmware; on every key page a tapped tile writes the HID report that
// the device would send into a log. Nothing is sent and nothing here simulates the firmware: the reports come from the keymap it is built from.
import { attachShell } from './shellui.js';
import { createShell } from './shell.js';
import { BAR_H, BAR_ZONE, GROUP_NAMES, LAMP_STATE_TITLES, DEMO_PROFILE, LOCK_NAMES, MOD_BUTTONS, MOD_H, MOD_ZONE, SCREEN_H, SCREEN_W, barColours, breathLevel, statusColours, bytes, canArm, cell, vivid, describe, groupPage, hasModRow, chooserEntries, ringPage, hex, lockText, pageImage, parseColor, tileLamps, tileRects } from './keylog.js';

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
 */

const MAX_LOG_LINES = 200;
const FLASH_MS = 160;
const SWIPE_PX = 50;

/**
 * The click areas of the chrome of the screen (the layer bar, the modifier row, Fn) and the buttons outside it (A, B and C of the Core2; previous, Locks and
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
  // on the screen of both boards (Calm Franken): the layer bar at the bottom and, on Nav, Num, Digits and Fun, the modifier row above it
  if (!screen.querySelector('[data-group]')) {
    const names = { apps: 'Apps', nav: 'Navigation', num: 'Numbers and symbols', media: 'Media' };
    GROUP_NAMES.forEach((name, i) => {
      const c = cell(SCREEN_W, GROUP_NAMES.length, i);
      const b = hit('data-group', name, names[name], SCREEN_H - 2 - BAR_H, BAR_H);
      b.setAttribute('data-x', String(c.pos));
      b.setAttribute('data-w', String(c.size));
    });
    for (const side of ['left']) {                           // the virtual Shift at the left end of the bar, on the pages with pair tiles
      const b = hit('data-pairshift', side, 'Unicode Shift: the tiles type their second character (a pair, as in the ZMK keymap); on letters for the next tile only, on symbols locked until a second tap or another page', SCREEN_H - 2 - BAR_H, BAR_H);
      b.hidden = true;
    }
    for (const [mask, label] of MOD_BUTTONS) {
      const b = hit('data-mod', String(mask), `${label}: armed for the next key, a second tap undoes it`, SCREEN_H - BAR_ZONE - MOD_ZONE, MOD_H);
      b.hidden = true;
    }
    if (profile.keyLeds) {
      const b = hit('data-act', 'fn', 'Fn: the next key with a LED switches that LED too', SCREEN_H - BAR_ZONE - MOD_ZONE, MOD_H);
      b.setAttribute('aria-pressed', 'false');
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
 * @returns {{go: (page: number) => void, state: () => {page: number, mask: number}, leds: () => bigint, setLeds: (mask: bigint) => void, ledMode: (mode: string) => void, bar: (rgb: number[] | null) => void, pages: number, currentBar: () => number[], onBar: (listener: (rgb: number[]) => void) => void, onPage: (listener: (page: number) => void) => void, onSmooth: (listener: (on: boolean) => void) => void} | null} null when the page has no demo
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
  /** the Unicode Shift locked: on a page of symbols, typography or maths it is a lock that ends with the page (src/ui.cpp, uniShiftSticky) */
  let uniLock = false;
  /** On the letters (Greek, Coptic, Letters) the Unicode Shift is a single shot, elsewhere a lock. */
  const uniSticky = () => {
    const set = keymap[page]?.set;
    return set !== undefined && set !== 'Letters';
  };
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
   * for a key whose LED means something other than the key (the F keys): that one only switches when Fn was on, because the firmware then puts a marker in the
   * report. A Shift is a single shot: the next key that is not a modifier switches it off again. Nothing here is sent to a computer.
   * @param {Binding | undefined} tile
   * @param {boolean} fn whether Fn was armed for this press
   */
  function pressedLed(tile, fn) {
    const isModifier = tile !== undefined && tile[0] === 7 && tile[1] >= 0xE0 && tile[1] <= 0xE7;
    if (!isModifier) litLeds.delete(6);
    const own = ledOfTile(tile);
    if (own && (!own.differs || fn)) setLed(own.led, !ledOn(own.led));
    refreshLeds();
  }

  /** Fn of the bottom bar: a single shot for the next key tile; it lets go after the tile, after five seconds or when the page changes. */
  let fnArmed = false;
  /** @type {number | undefined} */
  let fnTimer;
  const fnButton = /** @type {HTMLElement | null} */ (mock.querySelector('[data-act="fn"]'));
  /** The modifiers of the modifier row that are armed for the next key tile (KeyLatch of include/HidReports.h): nothing is sent before that key. @type {Set<number>} */
  const armedMods = new Set();
  const modButtons = /** @type {HTMLElement[]} */ ([...mock.querySelectorAll('[data-mod]')]);
  const groupButtons = /** @type {HTMLElement[]} */ ([...mock.querySelectorAll('[data-group]')]);
  const pairShifts = /** @type {HTMLElement[]} */ ([...mock.querySelectorAll('[data-pairshift]')]);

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
   * The chrome follows the page: the modifier row only on Nav, Num, Digits and Fun, with an Fn button only where a key has a Fn function (the F keys); the
   * buttons share the width like the tiles above them; armed ones are amber, the ones that Meh, Hyper or a single modifier exclude are greyed.
   */
  function refreshChrome() {
    const layer = page < LOCKS ? keymap[page] : undefined;
    const row = layer !== undefined && hasModRow(layer);
    const withFn = row && fnButton !== null && (layer?.tiles ?? []).some((tile) => ledOfTile(tile)?.differs);
    const count = MOD_BUTTONS.length + (withFn ? 1 : 0);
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
    if (fnButton) {
      const c = cell(SCREEN_W, count, count - 1);
      fnButton.setAttribute('data-x', String(c.pos));
      fnButton.setAttribute('data-w', String(c.size));
      place(fnButton);
      fnButton.hidden = !withFn;
    }
    const here = layer?.group;
    groupButtons.forEach((el) => { el.classList.toggle('current', el.getAttribute('data-group') === here); });
    // A page with pair tiles: the layer bar has five cells, a Shift button at the left end (src/ui.cpp, refreshBar); the buttons of the four groups move to the right four.
    const pairs = layer !== undefined && layer.tiles.some((tile) => (tile[6] ?? 0) > 0);
    const cells = pairs ? GROUP_NAMES.length + 1 : GROUP_NAMES.length;
    groupButtons.forEach((el) => {
      const c = cell(SCREEN_W, cells, GROUP_NAMES.indexOf(/** @type {'apps' | 'nav' | 'num' | 'media'} */ (el.getAttribute('data-group') ?? '')) + (pairs ? 1 : 0));
      el.setAttribute('data-x', String(c.pos));
      el.setAttribute('data-w', String(c.size));
      place(el);
    });
    pairShifts.forEach((el) => {
      const c = cell(SCREEN_W, cells, 0);
      el.setAttribute('data-x', String(c.pos));
      el.setAttribute('data-w', String(c.size));
      place(el);
      el.hidden = !pairs;
      el.classList.toggle('armed', armedMods.has(2) || uniLock);
      el.setAttribute('aria-pressed', String(armedMods.has(2) || uniLock));
    });
    mock?.querySelectorAll('.chooser-open').forEach((el) => {
      const c = cell(SCREEN_W, cells, GROUP_NAMES.indexOf(/** @type {'apps' | 'nav' | 'num' | 'media'} */ (el.getAttribute('data-chooser') ?? '')) + (pairs ? 1 : 0));
      /** @type {HTMLElement} */ (el).style.left = `${(c.pos + c.size - 26) / SCREEN_W * 100}%`;
    });
    drawBar();                                            // the status display shows the armed modifiers and the Lower lamp
  }
  /**
   * @param {boolean} on
   * @returns {boolean} false when this page has no key tiles to use it
   */
  function setFn(on) {
    if (on && (!profile.keyLeds || page >= LOCKS)) return false;      // Fn is in the demo image only (the board arms it on any key page; its button is only in the row of a page with F keys)
    fnArmed = on;
    fnButton?.classList.toggle('armed', on);
    fnButton?.setAttribute('aria-pressed', String(on));
    if (fnTimer !== undefined) window.clearTimeout(fnTimer);
    fnTimer = on ? window.setTimeout(() => setFn(false), 5000) : undefined;
    return true;
  }
  /** Uses up the single shot and says whether it was armed. */
  function takeFn() {
    const was = fnArmed;
    if (was) setFn(false);
    return was;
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

  /** Whether the current page has pair tiles (a Shift button at the left end of the layer bar). */
  function onPairPage() {
    const layer = page < LOCKS ? keymap[page] : undefined;
    return layer !== undefined && layer.tiles.some((tile) => (tile[6] ?? 0) > 0);
  }
  /** @returns {'off' | 'once' | 'locked'} the Lower lamp: the Unicode Shift locked, or armed once on a pair page (lowerLamp in src/ui.cpp) */
  function lowerLamp() {
    if (uniLock) return 'locked';
    return onPairPage() && armedMods.has(2) ? 'once' : 'off';
  }
  /** @type {number | undefined} */
  let breathTimer;
  /** The status display now (barStatus in src/ui.cpp); a layer armed once breathes, so the bar is painted again while it is. */
  function statusNow() {
    const lower = lowerLamp();
    let mods = 0;
    for (const armed of armedMods) mods |= armed;
    if (lower !== 'off') mods &= ~2;
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (lower === 'once' && !still && breathTimer === undefined) breathTimer = window.setTimeout(() => { breathTimer = undefined; drawBar(); }, 40);
    return statusColours(mask, keymap[page]?.color ?? '#000000', lockColors, mods, lower, still ? 160 : breathLevel(performance.now()));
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
        const sent = tile ? describe(withArmedMods(tile)) ?? description : description;
        log(sent);
        const fn = takeFn();
        if (!description.blocked) pressedLed(tile, fn);
        const led = ledOfTile(tile);
        const marker = fn && led?.differs ? ` Fn was on: the report carries the marker ${led.led + 1} for the LED, so the host program switched it.` : '';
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
    uniLock = false;
    setFn(false);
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
  fnButton?.addEventListener('click', () => { setFn(!fnArmed); });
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
  pairShifts.forEach((el) => {
    el.addEventListener('click', () => {
      if (uniSticky()) uniLock = !uniLock;
      else if (armedMods.has(2)) armedMods.delete(2);
      else armedMods.add(2);
      refreshChrome();
      status.textContent = uniLock
        ? 'The Unicode Shift is locked: every tile types its second character until a second tap or another page.'
        : armedMods.has(2) ? 'Shift is armed: the next Unicode tile types its second character. A second tap undoes it.' : 'Shift is not armed.';
    });
  });
  groupButtons.forEach((el) => {
    el.addEventListener('click', () => {
      const target = groupPage(keymap, page, el.getAttribute('data-group') ?? '');
      if (target >= 0) go(target);
    });
  });
  // The choosers: on the board a long press on a layer button opens a screen with the other pages of its group (Apps: the apps, Locks and Settings; Num: four groups of Unicode
  // pages, then the pages of one group; Media: its pages). A long press does not work on a web page, so a small button at the corner of the layer button opens the same screen.
  // Like on the board it covers the page and the layer bar, and Back goes up one level.
  /** @type {HTMLElement | undefined} */
  let chooser;
  /** @type {{group: string, set: string | undefined} | undefined} */
  let chooserAt;
  const closeChooser = () => {
    chooser?.remove(); chooser = undefined; chooserAt = undefined;
    document.querySelectorAll('.chooser-open').forEach((el) => el.setAttribute('aria-expanded', 'false'));
  };
  const screenEl = /** @type {HTMLElement | null} */ (mock.querySelector('.screen'));
  const groupLabels = /** @type {Record<string, string>} */ ({ apps: 'Apps', nav: 'Navigation', num: 'Numbers and symbols', media: 'Media' });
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
    document.querySelectorAll('.chooser-open').forEach((el) => el.setAttribute('aria-expanded', String(el.getAttribute('data-chooser') === name)));
    status.textContent = set ? `${groupLabels[name] ?? name}, ${set}: the pages of the group. Back goes up one level.` : `${groupLabels[name] ?? name}: the pages of the button. Back closes it.`;
    return true;
  }
  if (screenEl) {
    GROUP_NAMES.forEach((name, i) => {
      if (entriesOf(name, undefined).length === 0) return;
      const c = cell(SCREEN_W, GROUP_NAMES.length, i);
      const opener = document.createElement('button');
      opener.type = 'button';
      opener.className = 'hit chooser-open';
      opener.setAttribute('data-chooser', name);
      opener.textContent = '\u22EF';
      opener.setAttribute('aria-label', `${groupLabels[name] ?? name} chooser: the other pages of the button (on the board a long press on the layer button)`);
      opener.setAttribute('aria-expanded', 'false');
      opener.style.left = `${(c.pos + c.size - 26) / SCREEN_W * 100}%`;
      opener.style.top = `${(SCREEN_H - 2 - BAR_H) / SCREEN_H * 100}%`;
      opener.style.width = `${24 / SCREEN_W * 100}%`;
      opener.style.height = `${BAR_H / SCREEN_H * 100}%`;
      opener.addEventListener('click', () => { if (chooserAt?.group === name) closeChooser(); else openChooser(name, undefined); });
      screenEl.appendChild(opener);
    });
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
    const unicode = (binding[5] ?? 0) > 0;
    const d = describe(unicode ? binding : withArmedMods(binding), unicode && (armedMods.has(2) || uniLock)) ?? probe;
    if (unicode) {                                        // the armed Shift picks the second character of a pair and is used up (HIDManager::send); the lock stays
      armedMods.clear();
      refreshChrome();
    }
    log(d);
    pressedLed(binding, takeFn());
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
          ...keymap.slice(0, LOCKS).map((l) => ({ group: l.group ?? 'other', title: l.title, ...(l.set ? { set: l.set } : {}) })),
          { group: 'apps', title: 'Locks' },
          ...Array.from({ length: PAGES - LOCKS - 1 }, (_, i) => ({ group: 'media', title: LAMP_PAGES[i] ?? '' })),
        ],
        chooser: { open: openChooser, at: () => chooserAt },
        go,
        mask: () => mask,
        ledMask,
        setLedMask,
        fn: () => fnArmed,
        setFn,
        stats: () => ({ presses, last }),
        rects,
        tap: tapAt,
        press: pressTile,
        leds: (mode) => { ledMode = mode; drawBar(); },
        smooth: (on) => smoothListeners.forEach((listener) => listener(on)),
        extra: env.extra,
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
