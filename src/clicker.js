// The Core2 clicker in the browser: two screenshots of the real board with click areas on them. A tap writes the HID report that the
// board would send into a log; nothing is sent. The keys are those of src/Presenter.cpp; the keyboard reports come from the same
// description as on the device page (keylog.js), the click is a mouse report (report ID 12: buttons, dx, dy, wheel).
import { bytes, describe, hex } from './keylog.js';
import { createShell } from './shell.js';
import { attachShell } from './shellui.js';

/**
 * @typedef {import('./keylog.js').Binding} Binding
 * @typedef {import('./keylog.js').Description} Description
 */

/**
 * One tile of the clicker, on the screen of the board.
 * @typedef {object} Tile
 * @property {string} name the label on the tile
 * @property {[number, number, number, number]} rect x, y, width and height on the 320 x 240 screen
 * @property {Binding | 'click' | 'rclick' | 'mode' | 'laser'} action the key it types, the left or right mouse click, the switch of the page, or the laser latch
 */

const PAGE_UP = /** @type {Binding} */ ([7, 0x4b, 0, 'PAGEUP', null]);
const PAGE_DOWN = /** @type {Binding} */ ([7, 0x4e, 0, 'PAGEDOWN', null]);

/** The tiles of the clicker page and of the pointer page (src/Presenter.cpp; the rectangles are those of the shell command `tiles`). @type {Record<'clicker' | 'pointer', Tile[]>} */
export const PAGES = {
  clicker: [
    { name: 'Next', rect: [161, 23, 156, 214], action: PAGE_DOWN },
    { name: 'Previous', rect: [3, 23, 155, 85], action: PAGE_UP },
    { name: 'Start', rect: [3, 111, 76, 61], action: [7, 0x3e, 0, 'F5', null] },
    { name: 'Blank', rect: [82, 111, 76, 61], action: [7, 0x05, 0, 'B', null] },
    { name: 'End', rect: [3, 175, 76, 61], action: [7, 0x29, 0, 'ESCAPE', null] },
    { name: 'Pointer mode', rect: [82, 175, 76, 61], action: 'mode' },
  ],
  pointer: [
    { name: 'Click', rect: [3, 23, 155, 89], action: 'click' },
    { name: 'Laser', rect: [161, 23, 156, 89], action: 'laser' },
    { name: 'Right click', rect: [3, 115, 155, 55], action: 'rclick' },
    { name: 'Clicker mode', rect: [161, 115, 156, 55], action: 'mode' },
    { name: 'Previous', rect: [3, 173, 155, 64], action: PAGE_UP },
    { name: 'Next', rect: [161, 173, 156, 64], action: PAGE_DOWN },
  ],
};

/** The three buttons under the screen: A is Previous, B switches the air mouse, C is Next. */
export const BUTTONS = /** @type {const} */ ({ A: 'Previous', B: 'Pointer mode', C: 'Next' });

/** The left mouse button as the board sends it: report ID 12 with the buttons, dx, dy and the wheel. @type {Description} */
export const CLICK = {
  text: 'Left mouse button', kind: 'mouse', down: [12, [1, 0, 0, 0]], up: [12, [0, 0, 0, 0]], detail: 'buttons 0x01, no movement', label: null,
};

/**
 * A touch target of the screen that is shown now: its name as the shell command `tiles` says it on the board, a label for the page and what it does.
 * @typedef {object} Target
 * @property {string} name
 * @property {string} label
 * @property {[number, number, number, number]} rect
 * @property {() => void} act
 * @property {boolean} [extra] a target of the page that the board has no tile for (the shell command tiles does not list it)
 */

/** The steps of the calibration wizard, with the screenshot of each (src/Presenter.cpp). */
export const WIZARD = [
  { step: 'intro', image: 'wizard-1-intro', note: 'Take it in your hand.' },
  { step: 'table', image: 'wizard-2-table', note: 'On the table or the floor, screen up: the zero point of the gyroscope.' },
  { step: 'hold', image: 'wizard-3-hold', note: 'Hold it the way you use it: flat or upright.' },
  { step: 'turnright', image: 'wizard-4-turn', note: 'Turn it to the right (clockwise).' },
  { step: 'turnleft', image: 'wizard-4b-turn-left', note: 'Turn it to the left (counter-clockwise).' },
  { step: 'tiltup', image: 'wizard-5-tilt', note: 'Tilt it back: the top goes away from you.' },
  { step: 'tiltdown', image: 'wizard-5b-tilt-forward', note: 'Tilt it forward: the top comes towards you.' },
  { step: 'done', image: 'wizard-6-done', note: 'Press the disk (Save) to keep it.' },
];

/** The tiles of the settings, as the shell command `tiles` reports them on the board (the pictures are real screenshots: a check box cannot change here). @type {Record<'list' | 'pointer' | 'talk', {image: string, tiles: [string, string, [number, number, number, number]][]}>} */
export const SETTINGS = {
  list: {
    image: 'settings',
    tiles: [['Close', 'Close the settings', [3, 201, 314, 36]], ['Open_bluetooth', 'Bluetooth', [3, 23, 155, 52]], ['Open_leds', 'LED bar', [161, 23, 155, 52]], ['Open_screen', 'Screen', [3, 78, 155, 52]], ['Open_pointer', 'Pointer', [161, 78, 155, 52]], ['Open_talk', 'Talk', [3, 133, 155, 52]]],
  },
  pointer: {
    image: 'settings-pointer',
    tiles: [['Back', 'Back to the list', [3, 201, 314, 36]], ['Gain', 'Speed', [3, 23, 155, 40]], ['Sleep', 'Sleep time', [161, 23, 155, 40]], ['FlipX', 'Flip X (a check box)', [3, 66, 155, 40]], ['FlipY', 'Flip Y (a check box)', [161, 66, 155, 40]], ['Fusion', 'Fusion (a check box)', [3, 109, 155, 40]], ['Calibrate', 'Calibrate', [161, 109, 155, 40]], ['Rezero', 'Re-zero', [3, 152, 155, 40]]],
  },
  talk: {
    image: 'settings-talk',
    tiles: [['Back', 'Back to the list', [3, 201, 314, 36]], ['Timer', 'Timer (a check box)', [3, 23, 155, 52]], ['Talk', 'Minutes', [161, 23, 155, 52]], ['Mode', 'Mode', [3, 78, 155, 52]], ['Haptics', 'Haptics (a check box)', [161, 78, 155, 52]], ['Flash', 'Click flash (a check box)', [3, 133, 155, 52]]],
  },
};

/** Previous (narrow) and Next (wide) of the wizard: the row of buttons at the bottom, both icons on the board. */
const SIDE_BACK = /** @type {[number, number, number, number]} */ ([3, 201, 78, 36]);
const SIDE_NEXT = /** @type {[number, number, number, number]} */ ([84, 201, 233, 36]);
const LASER_MS = 30000;
const SWIPE_FRACTION = 0.15;
const W = 320;
const H = 240;
const MAX_LOG_LINES = 200;

/**
 * Puts the clicker demo on the page.
 * @param {{document: Document, window: Window & typeof globalThis, now?: () => Date, help?: import('./shell.js').Help[]}} env
 * @returns {{mode: () => string, screen: () => import('./shell.js').ScreenState} | null} null when the page has no demo
 */
export function start(env) {
  const { document, window } = env;
  const now = env.now ?? (() => new Date());
  const found = ['clicker-screen', 'clicker-img', 'keylog', 'mockstatus'].map((id) => document.getElementById(id));
  if (found.some((el) => el === null)) return null;
  const [screen, img, logEl, status] = /** @type {[HTMLElement, HTMLImageElement, HTMLElement, HTMLElement]} */ (found);
  /** @type {'clicker' | 'pointer'} */
  let mode = 'clicker';
  /** The settings and the wizard: the shell changes the same object (the shell commands settings, calibrate and swipe). @type {import('./shell.js').ScreenState} */
  const ui = { settingsOn: false, tab: 'bluetooth', wizard: { active: false, step: 0 } };
  /** @type {HTMLElement[]} */
  let areas = [];
  let swiped = false;
  let presses = 0;
  let last = '';

  /** @param {string} className @param {string[]} parts */
  function line(className, parts) {
    const el = document.createElement('div');
    el.className = `kl ${className}`;
    el.textContent = parts.join('  ');
    return el;
  }

  /** @param {Description} d */
  function log(d) {
    logEl.querySelector('.keylog-empty')?.remove();
    const t = now();
    const time = [t.getHours(), t.getMinutes(), t.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
    presses++;
    last = d.text.replace(/\s+/gu, '_');
    logEl.append(line('down', [time, '▼', d.text, d.kind, `report ${hex(d.down[0], 2)}: ${bytes(d.down[1])}`, `(${d.detail})`]));
    if (d.up) logEl.append(line('up', [time, '▲', 'release', d.kind, `report ${hex(d.up[0], 2)}: ${bytes(d.up[1])}`]));
    while ((logEl.children.length ?? 0) > MAX_LOG_LINES) logEl.firstElementChild?.remove();
    logEl.scrollTop = logEl.scrollHeight;
  }

  let laserOn = false;
  /** @type {number | undefined} */
  let laserTimer;
  /** @param {boolean} on */
  function laserSet(on) {
    laserOn = on;
    if (laserTimer !== undefined) { window.clearTimeout(laserTimer); laserTimer = undefined; }
    if (on) laserTimer = window.setTimeout(() => laserSet(false), LASER_MS);
    log({ text: on ? 'Laser on: Ctrl and the left button held' : 'Laser off: released', kind: 'keyboard', down: [1, [on ? 1 : 0, 0, 0, 0, 0, 0, 0, 0]], up: null, detail: `modifiers 0x${hex(on ? 1 : 0, 2)}`, label: null });
    log({ text: on ? 'Left mouse button held' : 'Left mouse button released', kind: 'mouse', down: [12, [on ? 1 : 0, 0, 0, 0]], up: null, detail: `buttons 0x${hex(on ? 1 : 0, 2)}`, label: null });
    say(on ? 'Laser on for 30 seconds (or tap again): Ctrl and the left button are held while the pointer moves.' : 'Laser off.');
    render();                                                  // the other tiles are greyed while the laser is on, and come back when it ends
  }

  /** @param {Tile['action']} action */
  function press(action) {
    if (laserOn && action !== 'laser') {                       // as on the board: while the laser is on only the Laser tile works
      status.textContent = 'The laser is on: only Laser works. Tap it to switch it off first.';
      return;
    }
    if (action === 'mode') {
      mode = mode === 'clicker' ? 'pointer' : 'clicker';
      render();
      status.textContent = mode === 'pointer'
        ? 'Air mouse on: turning the board moves the pointer. Nothing is sent from this page.'
        : 'Air mouse off: back on the clicker page.';
      return;
    }
    if (action === 'laser') {                                  // a latch: Ctrl and the left button held for 30 s, or until the next tap
      laserSet(!laserOn);
      return;
    }
    if (action === 'click') {
      mouse(1, 0, 0, 0);
      status.textContent = `${CLICK.text}: the report is in the log; nothing was sent.`;
      return;
    }
    if (action === 'rclick') {
      mouse(2, 0, 0, 0);
      status.textContent = 'Right mouse button: the report is in the log; nothing was sent.';
      return;
    }
    const d = describe(action);
    if (!d) return;
    log(d);
    status.textContent = `${d.text}: the report is in the log; nothing was sent.`;
  }

  /** @param {string} text */
  function say(text) { status.textContent = text; }

  /** Saves or leaves the wizard (the board stores the zero point, the flips and the way of holding it; here nothing is stored). */
  function wizardNext() {
    const w = ui.wizard;
    if (w.rezero && w.step < WIZARD.length - 1) {                  // a re-zero: the table, then the summary
      w.step = WIZARD.length - 1;
      say('Zero point measured. On the board Next waits until the table step is done.');
    } else if (w.step >= WIZARD.length - 1) {
      w.active = false;
      say('Saved. On the board this stores the zero point, how you hold it and the two flips; here nothing is stored.');
    } else {
      w.step += 1;
      say(`${WIZARD[w.step]?.note ?? ''} On the board Next waits until the step is done; here every step is done at once.`);
    }
    render();
  }
  function wizardBack() {
    const w = ui.wizard;
    if (w.rezero) {
      if (w.step >= WIZARD.length - 1) w.step = 1; else { w.active = false; say('Left the re-zero; nothing was stored.'); }
    } else if (w.step === 0) { w.active = false; say('Left the wizard; nothing was stored.'); } else { w.step -= 1; say(WIZARD[w.step]?.note ?? ''); }
    render();
  }
  function wizardStart() {
    Object.assign(ui.wizard, { active: true, step: 0, rezero: false });
    ui.settingsOn = true; ui.tab = 'pointer';
    say('The calibration wizard. The arrows at the sides, or a swipe, go on and back.');
    render();
  }
  /** The short wizard for a chip that has warmed up: the table, then the summary; saving keeps the rest as it was. */
  function wizardRezero() {
    Object.assign(ui.wizard, { active: true, step: 1, rezero: true });
    ui.settingsOn = true; ui.tab = 'pointer';
    say('Re-zero: put it on the table, then save. Only the zero point changes.');
    render();
  }
  /** The back arrow, button A in the settings: one step back, or out of the settings. */
  function settingsBack() {
    if (ui.wizard.active) ui.wizard.active = false;
    else if (ui.tab === 'pointer' || ui.tab === 'talk') ui.tab = 'bluetooth';
    else ui.settingsOn = false;
    render();
  }
  function openSettings() {
    ui.settingsOn = true; ui.tab = 'bluetooth';
    say('The settings. Only the list, Pointer (with Calibrate) and Talk are drawn in this mock; the others answer with this line.');
    render();
  }

  /** What can be touched on the screen now. @returns {Target[]} */
  function targets() {
    if (ui.wizard.active) {
      return [
        { name: 'Wizard_back', label: ui.wizard.step === (ui.wizard.rezero ? 1 : 0) ? 'Leave the wizard' : 'Previous', rect: SIDE_BACK, act: wizardBack },
        { name: 'Wizard_next', label: ui.wizard.step >= WIZARD.length - 1 ? 'Save' : 'Next', rect: SIDE_NEXT, act: wizardNext },
      ];
    }
    if (ui.settingsOn) {
      const level = ui.tab === 'pointer' || ui.tab === 'talk' ? ui.tab : 'list';
      return SETTINGS[level].tiles.map(([name, label, rect]) => ({
        name, label, rect,
        act: () => {
          if (name === 'Close' || name === 'Back') settingsBack();
          else if (name === 'Open_pointer' || name === 'Open_talk') { ui.tab = name === 'Open_talk' ? 'talk' : 'pointer'; render(); } else if (name === 'Calibrate') wizardStart();
          else if (name === 'Rezero') wizardRezero();
          else say(`${label}: not drawn in this mock (Pointer, then Calibrate, is).`);
        },
      }));
    }
    const gear = /** @type {[number, number, number, number]} */ (mode === 'clicker' ? [84, 177, 22, 22] : [163, 117, 22, 22]);
    if (laserOn) {                                            // only the Laser tile works: the other tiles and the gear are greyed on the screenshot
      return PAGES[mode].filter((tile) => tile.action === 'laser').map((tile) => ({ name: tile.name.replace(/ /gu, '_'), label: tile.name, rect: tile.rect, act: () => press(tile.action) }));
    }
    return [
      ...PAGES[mode].map((tile) => ({ name: tile.name.replace(/ /gu, '_'), label: tile.name, rect: tile.rect, act: () => press(tile.action) })),
      // On the board a hold of two seconds on the mode tile (or on B) opens the settings; a hold does not work on a page, so the gear in the corner of the tile is a tap here
      { name: 'Settings', label: 'Settings (on the board: hold the mode tile for two seconds)', rect: gear, act: openSettings, extra: true },
    ];
  }

  function render() {
    const image = ui.wizard.active ? (ui.wizard.rezero ? (ui.wizard.step >= WIZARD.length - 1 ? 'wizard-rezero-done' : 'wizard-rezero-table') : WIZARD[ui.wizard.step]?.image ?? WIZARD[0]?.image)
      : ui.settingsOn ? SETTINGS[ui.tab === 'pointer' || ui.tab === 'talk' ? ui.tab : 'list'].image : laserOn ? 'pointer-laser' : mode;
    img.src = `img/clicker/${image}.png`;
    img.alt = ui.wizard.active ? `Core2 screenshot of the calibration wizard, step ${WIZARD[ui.wizard.step]?.step ?? ''}`
      : ui.settingsOn ? 'Core2 screenshot of the settings' : mode === 'clicker' ? 'Core2 screenshot of the clicker page' : 'Core2 screenshot of the pointer page';
    areas.forEach((el) => el.remove());
    areas = targets().map((target) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hit ktile';
      button.setAttribute('aria-label', target.label);
      const [x, y, w, h] = target.rect;
      button.style.left = `${x / W * 100}%`;
      button.style.top = `${y / H * 100}%`;
      button.style.width = `${w / W * 100}%`;
      button.style.height = `${h / H * 100}%`;
      button.addEventListener('click', () => {
        if (swiped) return;                                   // the end of a swipe or of a hold is not a press
        button.classList.add('pressed');
        window.setTimeout(() => button.classList.remove('pressed'), 160);
        target.act();
      });
      if (laserOn && target.name === 'Laser') button.classList.add('latched');
      screen.append(button);
      return button;
    });
  }

  // A swipe across the wizard turns the page like the side buttons: left goes on, right goes back; the ends stay deliberate taps.
  /** @type {{x: number, y: number} | null} */
  let from = null;
  screen.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; });
  screen.addEventListener('pointerup', (e) => {
    const origin = from;
    from = null;
    if (!origin || !ui.wizard.active) return;
    const width = screen.getBoundingClientRect().width || W;
    const dx = e.clientX - origin.x;
    if (Math.abs(dx) < width * SWIPE_FRACTION || Math.abs(e.clientY - origin.y) > Math.abs(dx)) return;
    swiped = true;
    window.setTimeout(() => { swiped = false; }, 400);
    if (dx < 0 && ui.wizard.step < WIZARD.length - 1) wizardNext();
    else if (dx > 0 && ui.wizard.step > (ui.wizard.rezero ? 1 : 0)) wizardBack();
  });

  // The physical buttons under the screen do what the tile of the same name does on the current page.
  document.querySelectorAll('[data-button]').forEach((el) => {
    el.addEventListener('click', () => {
      if (swiped) return;
      const letter = el.getAttribute('data-button');
      if (laserOn) { press('mode'); return; }                   // the laser is on: A, B and C do nothing (press says why)
      if (ui.settingsOn || ui.wizard.active) {                // in the settings A is the back arrow (the board), B and C do nothing there
        if (letter === 'A') settingsBack();
        return;
      }
      const name = BUTTONS[/** @type {keyof typeof BUTTONS} */ (letter)];
      const tile = PAGES[mode].find((t) => t.name === name || (name === 'Pointer mode' && t.action === 'mode'));
      if (tile) press(tile.action);
    });
  });
  document.querySelector('[data-settings]')?.addEventListener('click', () => { if (laserOn) press('mode'); else openSettings(); });
  document.getElementById('keylog-clear')?.addEventListener('click', () => logEl.replaceChildren());

  /** @param {boolean} on */
  function setPointer(on) {
    const wanted = on ? 'pointer' : 'clicker';
    if (mode !== wanted) press('mode');
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {boolean} touch
   * @returns {'ok' | 'none'}
   */
  function tapAt(x, y, touch) {
    const tile = targets().filter((t) => !t.extra).find(({ rect: [rx, ry, rw, rh] }) => x >= rx && x < rx + rw && y >= ry && y < ry + rh);
    if (!tile) return 'none';
    if (touch) tile.act();
    return 'ok';
  }

  /** The mouse report of the board: buttons, dx, dy and the wheel as signed bytes. @param {number} buttons @param {number} dx @param {number} dy @param {number} wheel */
  function mouse(buttons, dx, dy, wheel) {
    const moved = dx !== 0 || dy !== 0 || wheel !== 0;
    const byte = (/** @type {number} */ v) => v & 255;
    const text = buttons ? `${{ 1: 'Left', 2: 'Right', 4: 'Middle' }[buttons] ?? 'Mouse'} mouse button` : wheel ? `Mouse wheel ${wheel > 0 ? 'up' : 'down'}` : 'Mouse move';
    log({
      text, kind: 'mouse', down: [12, [buttons, byte(dx), byte(dy), byte(wheel)]], up: buttons || wheel ? [12, [0, 0, 0, 0]] : null,
      detail: moved ? `buttons 0x${hex(buttons, 2)}, dx ${dx}, dy ${dy}, wheel ${wheel}` : `buttons 0x${hex(buttons, 2)}`, label: null,
    });
  }

  /** @param {string} action @returns {boolean} */
  function clicker(action) {
    const binding = { prev: PAGE_UP, next: PAGE_DOWN, start: PAGES.clicker[2]?.action, blank: PAGES.clicker[3]?.action, end: PAGES.clicker[4]?.action, laser: 'laser' }[action];
    if (binding === 'laser') { press('laser'); return true; }
    if (!binding || typeof binding === 'string' || laserOn) return false;   // the laser is on: no slide change, as on the board
    press(binding);
    return true;
  }

  if (env.help) {
    const shell = createShell({
      board: 'C2',
      help: env.help,
      api: {
        pages: 1,
        page: () => 0,
        title: () => 'Presenter',
        layout: () => [{ group: 'apps', title: 'Presenter' }],
        go: () => undefined,
        mask: () => 0,
        stats: () => ({ presses, last }),
        rects: () => targets().filter((t) => !t.extra).map((t, index) => ({ index, x: t.rect[0], y: t.rect[1], w: t.rect[2], h: t.rect[3], name: t.name })),
        screen: ui,
        refresh: render,
        tap: tapAt,
        press: (layer, tile) => {
          const t = layer === 0 ? PAGES[mode][tile] : undefined;
          if (t) press(t.action);
          return t !== undefined;
        },
        leds: () => undefined,
        button: (index, down) => {
          if (down) document.querySelector(`[data-button="${'ABC'[index]}"]`)?.dispatchEvent(new window.Event('click'));
          return true;
        },
        clicker,
        pointer: setPointer,
        pointerOn: () => mode === 'pointer',
        mouse,
        mods: (mask) => log({ text: mask ? `Modifiers held: ${hex(mask, 2)}` : 'Modifiers released', kind: 'keyboard', down: [1, [mask, 0, 0, 0, 0, 0, 0, 0]], up: null, detail: `modifiers 0x${hex(mask, 2)}`, label: null }),
      },
    });
    attachShell(document, shell);
  }

  render();
  return { mode: () => mode, screen: () => ui };
}
