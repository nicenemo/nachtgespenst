// The fake shell of the web demos: the serial shell of the boards (docs/shell/commands.txt) answered by the demo on the page.
// Commands, arguments and replies follow src/SerialCmd.cpp. Whatever needs a real board (heap, stack, crash, the SD card) answers with plausible
// fixed values, and the optional components that the standard firmware lacks (lamps, disk, mic, ...) answer ERR unknown, as a standard board does.

import { LAYER_NAMES, TOUR_DEFAULT_MS, TOUR_MAX_MS, TOUR_MIN_MS, crumbOf } from './keylog.js';

/**
 * What the shell needs from the demo it belongs to.
 * @typedef {object} Api
 * @property {number} pages the number of pages: the key layers, the Locks page, then three pages of the lamps (so the Locks page is pages - 4)
 * @property {() => number} page the current page
 * @property {() => string} title the title of the current page
 * @property {() => {group: string, title: string, level?: number, set?: string, names?: Array<string | null>}[]} [layout] every page with its group, title, level and (a Unicode page) set, in the order of layer (the shell command layers)
 * @property {{open: (group: string, set?: string) => boolean, at: () => ({group: string, set: string | undefined} | undefined)}} [chooser] the chooser screen of the page: open it on a layer button (and on a group of Num), and where it is open now
 * @property {{tap: (k: 0 | 1) => string, hold: (k: 0 | 1) => string, bar: () => number, slot: (k: number, long: boolean) => string | null}} [layers] Lower and Raise of the page and its page buttons: a tap on Lower (0) or Raise (1), their state, the layer whose page buttons the bar shows, and a press of a page button (its name, or null when it does nothing)
 * @property {(page: number) => void} go shows a page
 * @property {() => number} mask the locks that are on: Caps 1, Num 2, Scroll 4
 * @property {() => bigint} [ledMask] all lit LEDs as the mask of the keyboard output report (bit n is usage n+1 of the HID LED page)
 * @property {(mask: bigint) => void} [setLedMask] shows a LED state as the host would send it
 * @property {() => {presses: number, last: string}} stats the number of key presses and the last key
 * @property {() => Rect[]} rects the tiles of the current page that can be pressed
 * @property {(x: number, y: number, touch: boolean) => 'ok' | 'refused' | 'none'} tap what a touch at the point does; with touch false nothing is touched
 * @property {(layer: number, tile: number) => boolean} press presses a tile as if it was touched
 * @property {(leds: string) => void} leds the mode of the LED bar: off, locks, on (the status display) or layer
 * @property {((on: boolean) => void) | undefined} [smooth] switches the smooth drawing of the lamp grid
 * @property {(button: number, down: boolean) => boolean} [button] a physical button (A, B, C) of the presenter
 * @property {(name: string) => boolean} [clicker] a clicker action: prev, next, start, blank, end, laser
 * @property {(on: boolean) => void} [pointer] switches the air mouse page
 * @property {() => boolean} [pointerOn] whether the air mouse is on
 * @property {(buttons: number, dx: number, dy: number, wheel: number) => void} [mouse] writes a mouse report
 * @property {(mods: number) => void} [mods] writes the report of the held modifiers
 * @property {ScreenState} [screen] the state of the settings and of the calibration wizard when the page draws them (the clicker): the shell changes it and calls refresh
 * @property {() => void} [refresh] the page redraws after a command
 * @property {import('./keylog.js').TourControl} [tour] the tour of every key (the demo image): start it at a pace and say its stops, stop it, its state
 * @property {((command: string, args: string[]) => string[] | null) | undefined} [extra] the commands of optional components that the page has; null when the command is not one of them
 */

/** @typedef {{index: number, x: number, y: number, w: number, h: number, name: string}} Rect */
/** @typedef {{settingsOn: boolean, tab: string, wizard: {active: boolean, step: number, rezero?: boolean}}} ScreenState */
/** @typedef {{name: string, usage: string, summary: string, text: string[], replies: string[], examples: string[]}} Help */

const EFFECTS = ['none', 'nightrider', 'breath', 'rainbow', 'comet', 'sparkle', 'vu'];
const MODIFIER_MASKS = /** @type {Record<string, number>} */ ({ ctrl: 1, shift: 2, alt: 4, win: 8, cs: 3, as: 6, meh: 7, hyper: 15 });
const CLICKER_ACTIONS = ['prev', 'next', 'start', 'blank', 'end', 'laser'];
const MOUSE_BUTTONS = /** @type {Record<string, number>} */ ({ left: 1, right: 2, middle: 4 });
const PREFER = ['USB', 'BLE', 'BOTH', 'USB_ONLY', 'BLE_ONLY'];

/**
 * A whole number from a word, or null.
 * @param {string | undefined} text
 * @returns {number | null}
 */
function whole(text) {
  return text !== undefined && /^-?\d+$/u.test(text) ? Number(text) : null;
}

/**
 * A number from a word, or null.
 * @param {string | undefined} text
 * @returns {number | null}
 */
function decimal(text) {
  const n = Number(text);
  return text !== undefined && text.trim() !== '' && Number.isFinite(n) ? n : null;
}

/**
 * The shell of one board.
 * @param {{board: 'S3' | 'C2', help: Help[], api: Api, image?: 'demo' | 'pad'}} options the board; image says which firmware image it shows (the demo when absent; a Core2 without it is the clicker)
 * @returns {{run: (line: string) => string[], commands: () => string[], prompt: string}}
 */
export function createShell({ board, help, api, image }) {
  // the Core2 is the clicker unless the page says it is the normal macropad (image 'pad')
  const presenter = board === 'C2' && image !== 'pad';
  const build = presenter ? 'clicker' : image ?? 'demo';
  const features = presenter ? 'pointer' : build === 'demo' ? 'barlamps,lamps,disk,locks5,fnleds,telemetry' : 'barlamps';
  const locksPage = presenter ? 255 : build === 'demo' ? api.pages - 4 : api.pages - 1;
  const settings = { led: 'on', bright: 40, ledidle: 0, bl: 128, dim: 60, off: 300, prefer: 'usb', effect: 'none', smooth: 'off' };
  const pointer = { gain: 20, idle: 2, upright: 0, flipx: 0, flipy: 0, fusion: 1, reports: 0, clicks: 0, scrolls: 0, mods: 0, state: 'still' };
  /** The talk timer of the clicker (src/Presenter.cpp): the page has no vibration motor and no LED bar to show it, the shell keeps the numbers. */
  const talk = { minutes: 0, startedAt: 0, haptics: 0, flash: 0, bar: 'auto', mode: 'stage' };
  /** The pace per slide of a rehearsal (include/PaceLog.h): milliseconds per slide of this run and of the last finished one. @type {{run: boolean, slide: number, since: number, cur: Map<number, number>, ref: Map<number, number>}} */
  const pace = { run: false, slide: 1, since: 0, cur: new Map(), ref: new Map() };
  const paceClose = () => { pace.cur.set(pace.slide, (pace.cur.get(pace.slide) ?? 0) + Date.now() - pace.since); pace.since = Date.now(); };
  const paceSeconds = (/** @type {number} */ n) => Math.floor(((pace.cur.get(n) ?? 0) + (pace.run && n === pace.slide ? Date.now() - pace.since : 0)) / 1000);
  const paceRun = (/** @type {string} */ what) => {
    if (talk.mode !== 'rehearse') return;
    if (what === 's') { pace.cur = new Map(); pace.run = true; pace.slide = 1; pace.since = Date.now(); return; }
    if (!pace.run) return;
    paceClose();
    if (what === 'n') pace.slide = Math.min(100, pace.slide + 1);
    else if (what === 'p') pace.slide = Math.max(1, pace.slide - 1);
    else if (what === 'e') { pace.run = false; if ([...pace.cur.values()].some((v) => v > 0)) pace.ref = new Map(pace.cur); }
  };
  const talkLeft = () => (talk.startedAt ? talk.minutes * 60 - Math.floor((Date.now() - talk.startedAt) / 1000) : talk.minutes * 60);
  const talkBar = () => (talk.bar !== 'auto' ? talk.bar : talk.startedAt ? 'timer' : api.pointerOn?.() ? 'pointer' : 'off');
  const talkStatus = () => `OK TALK minutes=${talk.minutes} running=${talk.startedAt ? 1 : 0} left_s=${talkLeft()} total_s=${talk.minutes * 60} over=${talk.startedAt && talkLeft() < 0 ? 1 : 0} haptics=${talk.haptics} flash=${talk.flash} bar=${talkBar()} mode=${talk.mode} slide=${pace.run ? pace.slide : 0}`;
  /** The method of the host per place that has one: USB (the CoreS3) and the three Bluetooth slots (src/HIDManager.cpp). @type {Record<string, string>} */
  const unicodePlaces = { usb: 'linux', slot1: 'linux', slot2: 'linux', slot3: 'linux' };
  /** The place that carries the keys now: USB on the CoreS3 (prefer usb), the first slot on the Core2. */
  const unicodeHere = () => (board === 'S3' ? 'usb' : 'slot1');
  let preferred = 0;
  let touching = false;
  let started = Date.now();
  let reason = 'poweron';

  const usb = presenter ? 0 : 1;
  /** The modifiers of the modifier row that are armed for the next key (Calm Franken): the masks. @type {Set<number>} */
  const mods = new Set();
  /** Lower and Raise and the page buttons belong to the page (api.layers); a page without them (the clicker) answers off and Base. */
  const holdOf = (/** @type {0 | 1} */ k) => api.layers?.hold(k) ?? 'off';
  const barLayer = () => api.layers?.bar() ?? 0;
  /** The calibration wizard of the clicker (src/Presenter.cpp): a browser has no gyroscope, so every step is complete at once. */
  const ui = api.screen ?? { settingsOn: false, tab: 'bluetooth', wizard: { active: false, step: 0 } };
  const wizard = ui.wizard;
  const WIZARD_STEPS = ['intro', 'table', 'hold', 'turnright', 'turnleft', 'tiltup', 'tiltdown', 'done'];
  /** The settings that the clicker lacks: it has no bar effects, no lamp grid and Bluetooth is its only link. */
  const lacks = (/** @type {string} */ key) => presenter && ['prefer', 'effect', 'smooth'].includes(key);
  const summary = () => Object.entries(settings).filter(([k]) => !lacks(k)).map(([k, v]) => `${k}=${v}`).join(' ');
  const flag = (/** @type {number} */ v) => (v ? 1 : 0);

  /** @param {string} name @returns {Help | undefined} */
  const helpFor = (name) => help.find((h) => h.name === name);

  /** @param {string | undefined} name @returns {string[]} */
  function helpText(name) {
    if (name === undefined) {
      return ['OK HELP', ...help.map((h) => `${h.name.padEnd(8)} ${h.summary}`), 'help <command> explains one command'];
    }
    const h = helpFor(name);
    if (!h) return ['ERR help unknown'];
    return [`OK HELP ${name}`, `usage: ${h.usage}`, `summary: ${h.summary}`, ...h.text, ...h.replies.map((r) => `reply: ${r}`), ...h.examples.map((e) => `example: ${e}`)];
  }

  function state() {
    const { presses, last } = api.stats();
    const mask = api.mask();
    const ptr = presenter ? (api.pointerOn?.() ? pointer.state : 'off') : '-';
    const open = api.chooser?.at();
    const entry = api.layout?.()[api.page()];
    const names = /** @type {Record<string, string>} */ ({ apps: 'Apps', nav: 'Nav', num: 'Num', media: 'Media' });
    const crumb = open
      ? open.set ? `${open.set === 'Letters' ? 'Adjust' : 'Raise'} \u00B7 ${open.set}` : `${names[open.group] ?? open.group} \u00B7 choose`
      : entry && api.page() === locksPage ? `Adjust \u00B7 ${entry.title}`
        : entry ? crumbOf({ title: entry.title, ...(entry.group ? { group: entry.group } : {}), ...(entry.level ? { level: entry.level } : {}), ...(entry.set ? { set: entry.set } : {}), ...(entry.names ? { names: entry.names } : {}), rows: 0, cols: 0, color: '', tiles: [] },
          api.page() < locksPage ? (holdOf(0) === 'off' ? 0 : 1) | (holdOf(1) === 'off' ? 0 : 2) : 0) : api.title();
    const group = presenter ? '-' : open ? open.group : entry?.group ?? '-';
    return `OK STATE page=${api.page()}/${api.pages} title=${open ? 'Choose' : api.title()} caps=${mask & 1 ? 1 : 0} num=${mask & 2 ? 1 : 0} scroll=${mask & 4 ? 1 : 0} compose=0 kana=0 leds=0x${(api.ledMask ? api.ledMask() : BigInt((mask & 2 ? 1 : 0) | (mask & 1 ? 2 : 0) | (mask & 4 ? 4 : 0))).toString(16)} held=0x0 last=${last || '-'} presses=${presses} conn=1 usb=${usb} ble=1 touch=${flag(touching ? 1 : 0)} btn=0 ptr=${ptr} clicks=${pointer.clicks} bar=${presenter ? talkBar() : '-'} group=${group} numlocal=0 local=0x0 lower=${holdOf(0)} raise=${holdOf(1)} layer=${presenter ? '-' : (LAYER_NAMES[barLayer()] ?? 'Base')} dropped=0 stalled=0 crumb=${crumb}`;
  }

  const pointerStatus = () => `OK PRESENTER pointer=${api.pointerOn?.() ? pointer.state : 'off'} gain=${pointer.gain} idle=${pointer.idle.toFixed(Math.round(pointer.idle * 1000) % 100 ? 3 : 1)} upright=${pointer.upright} flipx=${pointer.flipx} flipy=${pointer.flipy} reports=${pointer.reports} clicks=${pointer.clicks} scrolls=${pointer.scrolls} mods=${pointer.mods} ble=1 laser=0 bias=0.00,0.00,0.00 fusion=${pointer.fusion} moved=0,0 path=0,0`;

  /**
   * The reply for one setting: its field of the long reply, so that the two cannot differ.
   * @param {string} command the command, in capitals
   * @param {string} fields the fields of the long reply that are settings
   * @param {string | undefined} key the setting asked for
   * @returns {string} the reply line
   */
  function answerOne(command, fields, key) {
    const field = fields.split(' ').find((f) => f.startsWith(`${key}=`));
    return field ? `OK ${command} ${field}` : `ERR ${command.toLowerCase()}`;
  }

  /** @param {string[]} a @returns {string[]} */
  function set(a) {
    if (a.length === 0) return [`OK SET ${summary()}`];
    const [key, value] = a;
    if (a.length === 1) return [answerOne('SET', summary(), key)];
    if (a.length !== 2 || key === undefined || value === undefined) return ['ERR unknown'];
    if (lacks(key)) return ['ERR set'];
    const n = whole(value);
    /** @param {number} lo @param {number} hi */
    const within = (lo, hi) => n !== null && n >= lo && n <= hi;
    switch (key) {
      case 'led':
        if (!['off', 'locks', 'on', 'layer', 'layers'].includes(value)) return ['ERR set'];
        settings.led = value === 'layers' ? 'layer' : value;
        api.leds(settings.led);
        break;
      case 'effect':
        if (!EFFECTS.includes(value)) return ['ERR set'];
        settings.effect = value;
        break;
      case 'smooth':
        if (value !== 'on' && value !== 'off') return ['ERR set'];
        settings.smooth = value;
        api.smooth?.(value === 'on');
        break;
      case 'prefer':
        if (!['usb', 'ble', 'both'].includes(value)) return ['ERR set'];
        settings.prefer = value;
        preferred = ['usb', 'ble', 'both'].indexOf(value);
        break;
      case 'bright': if (!within(1, 120) || n === null) return ['ERR set']; settings.bright = n; break;
      case 'ledidle': if (!within(0, 1440) || n === null) return ['ERR set']; settings.ledidle = n; break;
      case 'bl': if (!within(16, 255) || n === null) return ['ERR set']; settings.bl = n; break;
      case 'dim':
        if (!within(5, 3600) || n === null) return ['ERR set'];
        settings.dim = n;
        if (settings.off <= n) settings.off = n + 10;
        break;
      case 'off': if (!within(15, 65535) || n === null || n <= settings.dim) return ['ERR set']; settings.off = n; break;
      case 'defaults':
        Object.assign(settings, { led: 'on', bright: 40, ledidle: 0, bl: 128, dim: 60, off: 300, prefer: 'usb', effect: 'none', smooth: 'off' });
        preferred = 0;
        api.leds('on');
        api.smooth?.(false);
        break;
      default: return ['ERR set'];
    }
    return [`OK SET ${summary()}`];
  }

  /** @param {string[]} a @returns {string[]} */
  function pointerCommand(a) {
    const [first, second, third] = a;
    if (first === undefined) return [pointerStatus()];
    const setter = api.pointer;
    if (a.length === 1 && setter && (first === 'on' || first === 'off' || first === 'toggle')) {
      setter(first === 'toggle' ? !api.pointerOn?.() : first === 'on');
      return [pointerStatus()];
    }
    if (first === 'click' && a.length <= 2 && (second === undefined || second in MOUSE_BUTTONS)) {
      pointer.clicks++;
      api.mouse?.(MOUSE_BUTTONS[second ?? 'left'] ?? 1, 0, 0, 0);
      return ['OK POINTER CLICK'];
    }
    if (a.length === 1 && setter) return [answerOne('POINTER', ['gain', 'idle', 'upright', 'flipx', 'flipy', 'fusion'].includes(first) ? pointerStatus() : '', first)];
    const ticks = whole(second);
    if (first === 'scroll' && a.length === 2 && ticks !== null && ticks >= -127 && ticks <= 127) {
      if (ticks !== 0) {
        pointer.scrolls++;
        api.mouse?.(0, 0, 0, ticks);
      }
      return ['OK POINTER SCROLL'];
    }
    if (first === 'feed' && a.length === 3) {
      moveBy(Number(second), Number(third));
      return ['OK POINTER FEED'];
    }
    if (a.length === 2 && second !== undefined && third === undefined) {
      return [tune(first, second) ? 'OK POINTER SET' : 'ERR pointer'];
    }
    return ['ERR unknown'];
  }

  /**
   * One 0.6 s turn: while the air mouse is on, the reports of the pointer.
   * @param {number} yaw degrees per second
   * @param {number} pitch degrees per second
   */
  function moveBy(yaw, pitch) {
    if (!api.pointerOn?.()) return;
    const sign = (/** @type {number} */ flip) => (flip ? -1 : 1);
    const dx = Math.max(-127, Math.min(127, Math.round(yaw * 0.6 * pointer.gain / 10 * sign(pointer.flipx))));
    const dy = Math.max(-127, Math.min(127, Math.round(-pitch * 0.6 * pointer.gain / 10 * sign(pointer.flipy))));
    if (dx === 0 && dy === 0) return;
    pointer.reports++;
    pointer.state = 'moving';
    api.mouse?.(0, dx, dy, 0);
  }

  /**
   * @param {string} key
   * @param {string} value
   * @returns {boolean}
   */
  function tune(key, value) {
    const f = decimal(value) ?? 0;
    if (key === 'gain' && f >= 1 && f <= 100) { pointer.gain = Math.round(f); return true; }
    if (key === 'idle' && f >= 0.5 && f <= 30) { pointer.idle = f; return true; }
    if (value !== 'on' && value !== 'off') return false;
    const on = value === 'on' ? 1 : 0;
    if (key === 'upright' || key === 'flipx' || key === 'flipy' || key === 'fusion') { pointer[key] = on; return true; }
    return false;
  }

  /** @param {string[]} a @returns {string[]} */
  function tiles(a) {
    if (a.length > 0) return ['ERR unknown'];
    const list = api.rects();
    return [`OK TILES page=${api.page()} count=${list.length}`, ...list.map((r) => `TILE ${r.index} ${r.x} ${r.y} ${r.w} ${r.h} ${r.name.replace(/ /gu, '_')}`)];
  }

  /** @param {string} command @param {string[]} a @returns {string[] | null} null when it is not this command's shape */
  function touch(command, a) {
    const x = whole(a[0]);
    const y = whole(a[1]);
    if (x === null || y === null || a.length !== 2) return null;
    if (command === 'tapok') return [`OK TAPOK ${api.tap(x, y, false) === 'refused' ? 'refused' : 'allowed'}`];
    if (command === 'tap') return [api.tap(x, y, true) === 'ok' ? 'OK TAP' : 'ERR tap'];
    touching = api.tap(x, y, true) === 'ok';
    return [touching ? 'OK DOWN' : 'ERR down'];
  }

  // The Bluetooth slots (ADR 0026 of the firmware): three slots, the browser is the host of slot 1; pairing and forgetting only change what the page says.
  const ble = { on: true, slot: 1, hosts: ['00:24:d6:e3:22:67', '-', '-'], pairing: false };

  /**
   * The ble command: slots, pairing, forgetting, on and off, as src/SerialCmd.cpp answers them.
   * @param {string[]} a the arguments
   * @returns {string[]} the reply
   */
  function bleCommand(a) {
    const slotOf = (/** @type {string | undefined} */ s) => {
      if (s === undefined) return ble.slot;
      const k = whole(s);
      return k !== null && k >= 1 && k <= 3 ? k : null;
    };
    const [what, arg, extra] = a;
    if (what === undefined) {
      return [`OK BLE on=${ble.on ? 1 : 0} slot=${ble.slot} connected=${ble.on && !ble.pairing && ble.hosts[ble.slot - 1] !== '-' ? 1 : 0} pairing=${ble.pairing ? 60 : 0} bonds=${ble.hosts.filter((h) => h !== '-').length} slots=${ble.hosts.join(',')}`];
    }
    if (extra !== undefined) return ['ERR unknown'];
    if (what === 'log' && arg === undefined) return ['OK BLE LOG 0 nvs_used=0 nvs_free=0 nvs_total=0 (a browser has no Bluetooth log)'];
    if ((what === 'on' || what === 'off') && arg === undefined) { ble.on = what === 'on'; return [`OK BLE ${what.toUpperCase()}`]; }
    if (what === 'slot' && arg === undefined) return [`OK BLE slot=${ble.slot}`];
    if (what === 'slot') {
      const k = slotOf(arg);
      if (k === null) return ['ERR ble'];
      ble.slot = k; ble.pairing = false;
      return [`OK BLE SLOT ${k}`];
    }
    if (what === 'pair' && arg === 'off') { ble.pairing = false; return ['OK BLE PAIR OFF']; }
    if (what === 'pair') {
      const k = slotOf(arg);
      if (k === null) return ['ERR ble'];
      ble.slot = k; ble.hosts[k - 1] = '-'; ble.pairing = true; ble.on = true;
      return [`OK BLE PAIR ${k} 60`];
    }
    if (what === 'forget' && arg === 'all') {
      const count = ble.hosts.filter((h) => h !== '-').length;
      ble.hosts = ['-', '-', '-'];
      return [`OK BLE FORGOT ${count}`];
    }
    if (what === 'forget') {
      const k = slotOf(arg);
      if (k === null) return ['ERR ble'];
      const had = ble.hosts[k - 1] !== '-' ? 1 : 0;
      ble.hosts[k - 1] = '-';
      return [`OK BLE FORGOT ${had}`];
    }
    return ['ERR ble'];
  }

  /**
   * The settings command: the page itself is not drawn here, the shell keeps its state.
   * @param {string[]} a the arguments
   * @returns {string[]} the reply
   */
  function settingsCommand(a) {
    const tabs = presenter ? ['bluetooth', 'leds', 'screen', 'pointer', 'talk'] : ['bluetooth', 'leds', 'screen', 'unicode'];
    if (a.length === 0) return [`OK SETTINGS ${ui.settingsOn ? 'on' : 'off'} tab=${ui.tab}`];
    if (a.length !== 1 || a[0] === undefined) return ['ERR unknown'];
    if (a[0] === 'on' || a[0] === 'off') { ui.settingsOn = a[0] === 'on'; if (!ui.settingsOn) wizard.active = false; return [`OK SETTINGS ${a[0].toUpperCase()}`]; }
    if (!tabs.includes(a[0])) return ['ERR settings'];
    ui.tab = a[0]; ui.settingsOn = true;
    return ['OK SETTINGS ON'];
  }

  /**
   * Runs a line.
   * @param {string} line
   * @returns {string[]} the lines of the reply
   */
  function run(line) {
    const reply = runLine(line);
    api.refresh?.();
    return reply;
  }

  /** @param {string} line @returns {string[]} */
  function runLine(line) {
    const words = line.trim().split(/\s+/u).filter(Boolean);
    const [command, ...a] = words;
    if (command === undefined) return [];
    const none = a.length === 0;
    const n = whole(a[0]);
    switch (command) {
      case 'help': return a.length <= 1 ? helpText(a[0]) : ['ERR unknown'];
      case 'ping': return none ? ['OK PONG'] : ['ERR unknown'];
      case 'info':
        return none ? [`OK INFO board=${board} name=NG-${board} fw=web-demo w=320 h=240 pages=${api.pages} locks=${locksPage} presenter=${presenter ? 1 : 0} build=${build} features=${features}`] : ['ERR unknown'];
      case 'state': return none ? [state()] : ['ERR unknown'];
      case 'wake': return none ? ['OK WAKE'] : ['ERR unknown'];
      case 'reset':   // the page does not restart; the uptime and the reason of the restart do, as on the board
        if (!none) return ['ERR unknown'];
        started = Date.now();
        reason = 'software';
        return ['OK RESET'];
      case 'heap':
        if (none) return ['OK HEAP free=3073680 min=71616 largest=2949108 internal=74044 internal_min=72344 psram=3000408 lv_free=357520 lv_frag=1'];
        return a.length === 1 && a[0] === 'check' ? ['OK HEAP CHECK ok=1'] : ['ERR unknown'];
      case 'stack': return none ? ['OK STACK loop=1716 bar-fx=3508'] : ['ERR unknown'];
      case 'crash': return none ? [`OK CRASH reason=${reason} boots=1 uptime_s=${Math.floor((Date.now() - started) / 1000)} last=- crumbs=0`] : ['ERR unknown'];
      case 'perf': return none ? [`OK PERF build_ms=21.9 render_ms=72.2 flush_ms=29.8 strips=6 page=${api.page()} dropped=0 stalled=0`] : ['ERR unknown'];
      case 'sd': return none ? ['OK SD present=0 (a browser has no SD card)'] : ['ERR unknown'];
      case 'hostleds': {
        if (a.length !== 1) return ['ERR unknown'];
        const arg = a[0] ?? '';
        if (!/^(0x[0-9a-f]+|[0-9]+)$/iu.test(arg)) return ['ERR hostleds'];
        const wanted = BigInt(arg) & ((1n << 56n) - 1n);
        api.setLedMask?.(wanted);
        return [`OK HOSTLEDS 0x${wanted.toString(16)}`];
      }
      case 'bl':
        if (a.length !== 1) return ['ERR unknown'];
        if (a[0] === 'auto') return ['OK BL AUTO'];
        return n !== null && n >= 0 && n <= 255 ? [`OK BL ${n}`] : ['ERR bl'];
      case 'leds':
        if (none) return [`OK LEDS ${summary()}`];
        return a.length === 1 && a[0] !== undefined && set(['led', a[0]])[0]?.startsWith('OK') ? [`OK LEDS ${a[0].toUpperCase()}`] : ['ERR leds'];
      case 'set': return set(a);
      case 'prefer':
        if (none) return [`OK PREFER ${PREFER[preferred]} usb=${usb} ble=1`];
        if (a.length === 1 && a[0] !== undefined && ['usb', 'ble', 'both'].includes(a[0])) {
          preferred = ['usb', 'ble', 'both'].indexOf(a[0]);
          settings.prefer = a[0];
          return [`OK PREFER ${a[0].toUpperCase()}`];
        }
        return a.length === 1 ? ['ERR prefer'] : ['ERR unknown'];
      case 'only':
        if (a.length !== 1) return ['ERR unknown'];
        if (a[0] === 'usb' || a[0] === 'ble') {
          preferred = a[0] === 'usb' ? 3 : 4;
          return [`OK ONLY ${a[0].toUpperCase()}`];
        }
        return ['ERR only'];
      case 'ble': return bleCommand(a);
      case 'settings': return settingsCommand(a);
      case 'tiles': return tiles(a);
      case 'legends': {  // the room around the legends (src/ui.cpp): the page shows screenshots and draws no legend of its own, so it has nothing to measure
        if (!none || !api.layers) return ['ERR unknown'];
        const armed = (api.layers.hold(0) === 'off' ? 0 : 1) | (api.layers.hold(1) === 'off' ? 0 : 2);
        return [`OK LEGENDS page=${api.page()} layer=${armed} gap=99 gap_tile=-1 edge=99 edge_tile=-1 min_gap=3 min_edge=3`];
      }
      // the fonts against the legends (src/ui.cpp): the page shows screenshots and has no fonts of the board to look up, so nothing is checked or missing
      case 'glyphs': return none ? ['OK GLYPHS checked=0 missing=0 first=- seen=0 last=- cut=0'] : ['ERR unknown'];
      case 'shot': return none ? ['OK SHOT 320 240 (the picture is the screen on this page)'] : ['ERR unknown'];
      case 'layers': {
        if (!none) return ['ERR unknown'];
        const list = api.layout ? api.layout() : [{ group: 'other', title: api.title() }];
        return [`OK LAYERS count=${list.length}`, ...list.map((p, i) => `LAYER ${i} ${p.group} ${p.title}`)];
      }
      case 'group': {    // a layer button of Calm Franken: the first page of the group, or with long its chooser (and on Num a group of it)
        const list = api.layout ? api.layout() : [];
        const names = ['apps', 'nav', 'num', 'media'];
        const [name, how, setName] = a;
        if (!name || !names.includes(name) || (how !== undefined && how !== 'long') || (setName !== undefined && (how !== 'long' || name !== 'num')) || a.length > 3 || list.length === 0) return ['ERR group'];
        if (how === 'long') {
          const wanted = setName === undefined ? undefined : ['Typography', 'Maths', 'Letters', 'Symbols'].find((x) => x.toLowerCase() === setName.toLowerCase());
          if (setName !== undefined && wanted === undefined) return ['ERR group'];
          return name !== 'nav' && api.chooser?.open(name, wanted) ? [`OK GROUP page=${api.page()} chooser=1`] : ['ERR group'];
        }
        const first = list.findIndex((p) => p.group === name);
        if (first < 0) return ['ERR group'];
        api.go(first);
        return [`OK GROUP page=${api.page()} chooser=0`];
      }
      case 'tour': {     // the tour of every key (src/DemoTour.cpp, the demo image only)
        if (!api.tour) return ['ERR unknown'];
        if (a.length > 1) return ['ERR tour'];
        if (a[0] === 'stop') {
          api.tour.stop();
          return ['OK TOUR stopped'];
        }
        if (a[0] === 'status') {
          const t = api.tour.status();
          return [`OK TOUR running=${t.running ? 1 : 0} ms=${t.ms} steps=${t.steps} elapsed_ms=${t.elapsed}`];
        }
        const ms = a[0] === undefined ? TOUR_DEFAULT_MS : /^\d+$/u.test(a[0]) ? Number(a[0]) : NaN;
        if (!(ms >= TOUR_MIN_MS && ms <= TOUR_MAX_MS)) return ['ERR tour'];
        return [`OK TOUR started ms=${ms} stops=${api.tour.start(ms)}`];
      }
      case 'lower':
      case 'raise':      // the layer buttons at the ends of the bar
        return none && api.layers ? [`OK ${command.toUpperCase()} ${api.layers.tap(command === 'lower' ? 0 : 1)}`] : [`ERR ${command}`];
      case 'slot': {     // a page button of the bar: the pages of the bar's layer
        const k = Number(a[0]);
        if (!Number.isInteger(k) || k < 1 || k > 3 || (a[1] !== undefined && a[1] !== 'long') || a.length > 2 || !api.layers || api.chooser?.at()) return ['ERR slot'];
        const name = api.layers.slot(k - 1, a[1] === 'long');
        return name ? [`OK SLOT ${name} page=${api.page()} chooser=${api.chooser?.at() ? 1 : 0}`] : ['ERR slot'];
      }
      case 'mods': {     // the modifier row: armed for the next key, a second press undoes it; Meh and Hyper exclude the others; off undoes all
        const masks = /** @type {Record<string, number>} */ ({ ctrl: 1, shift: 2, alt: 4, win: 8, meh: 7, hyper: 15 });
        const [which] = a;
        if (!which || a.length > 1 || (which !== 'off' && masks[which] === undefined) || !api.layout) return ['ERR mods'];
        if (which === 'off') mods.clear();
        else {
          const m = masks[which] ?? 0;
          const isChord = (/** @type {number} */ mask) => (mask & (mask - 1)) !== 0;
          const chordArmed = [...mods].some(isChord);
          if (mods.has(m)) mods.delete(m);                           // undone by a second press
          else if (!chordArmed && !(isChord(m) && mods.size > 0)) mods.add(m);   // a chord needs nothing else armed; nothing is armed beside a chord
        }
        let held = 0;
        for (const m of mods) held |= m;
        return [`OK MODS held=0x${held.toString(16)}`];
      }
      case 'usbsense':   // the CoreS3 only; a browser enumerates no USB device, so the record is empty
        if (board !== 'S3') return ['ERR unknown'];
        if (none) return ['OK USBSENSE now count=0 msos=0 seq=-'];
        return a.length === 1 && a[0] === 'clear' ? ['OK USBSENSE CLEARED'] : ['ERR usbsense'];
      case 'chip':   // the numbers of the real boards (read on 2026-12-10); a browser has no silicon of its own
        return none ? [board === 'S3' ? 'OK CHIP model=esp32-s3 rev=0.2 cores=2 flash=16777216 psram=8388608 mac=aa:bb:cc:00:00:01 idf=5.5.5' : 'OK CHIP model=esp32 rev=3.0 cores=2 flash=16777216 psram=4194304 mac=aa:bb:cc:00:00:02 idf=5.5.5'] : ['ERR chip'];
      case 'power':
        return none ? [board === 'S3' ? 'OK POWER pmic=axp2101 bat_mv=3980 bat_pct=82 bat_ma=0 charging=0 vbus_mv=4950' : 'OK POWER pmic=axp192 bat_mv=4010 bat_pct=88 bat_ma=0 charging=0 vbus_mv=4980'] : ['ERR power'];
      case 'i2c': {   // a browser has no I2C bus: the scan finds nothing, and a read answers only with the identification of the IMU the board has
        const s3 = board === 'S3';
        if (none) return [`OK I2C imu=${s3 ? 'bmi270' : 'mpu6886'} in=${s3 ? '12/11' : '21/22'}:- ex=${s3 ? '2/1' : '32/33'}:-`];
        const imuId = s3 ? { addr: 0x69, reg: 0x00, value: '24' } : { addr: 0x68, reg: 0x75, value: '19' };
        const addr = Number.parseInt(a[0] ?? '', 16), reg = Number.parseInt(a[1] ?? '', 16);
        if (a.length === 2 && addr === imuId.addr && reg === imuId.reg) return [`OK I2C READ 0x${addr.toString(16).padStart(2, '0')} 0x${reg.toString(16).padStart(2, '0')}: ${imuId.value}`];
        return ['ERR i2c'];
      }
      case 'mag': {   // the CoreS3 only; a browser has no magnetometer, so a measurement never collects anything and the report stays idle
        if (board !== 'S3') return ['ERR unknown'];
        if (none || (a.length === 1 && a[0] === 'stop')) return ['OK MAG idle'];
        const seconds = a.length === 2 ? Number(a[1]) : 10;
        if (a[0] !== 'start' || a.length > 2 || !Number.isInteger(seconds) || seconds < 1 || seconds > 120) return ['ERR mag'];
        return [`OK MAG running left_s=${seconds} n=0`];
      }
      case 'layer':
        if (n === null || a.length !== 1) return ['ERR unknown'];
        if (n < 0 || n >= api.pages) return ['ERR range'];
        api.go(n);
        return [`OK LAYER ${api.page()}`];
      case 'key':
        return n !== null && whole(a[1]) !== null && a.length === 2 ? [api.press(n, Number(a[1])) ? 'OK KEY' : 'ERR key'] : ['ERR unknown'];
      case 'unicode': {
        const modes = ['linux', 'macos', 'wincompose', 'winhex', 'emacs'];
        const here = unicodeHere();
        const all = () => `OK UNICODE mode=${unicodePlaces[here]} busy=0 ${Object.entries(unicodePlaces).map(([k, v]) => `${k}=${v}`).join(' ')}`;
        if (a.length === 0) return [all()];
        if (a[0] === 'mode') {
          const [, one, two] = a;
          if (a.length === 1) return [`OK UNICODE mode=${unicodePlaces[here]}`];
          if (a.length === 2 && one !== undefined && modes.includes(one)) { unicodePlaces[here] = one; return [`OK UNICODE mode=${one}`]; }
          if (a.length === 2 && one !== undefined && one in unicodePlaces) return [`OK UNICODE ${one}=${unicodePlaces[one]}`];
          if (a.length === 3 && one !== undefined && two !== undefined && one in unicodePlaces && modes.includes(two)) { unicodePlaces[one] = two; return [`OK UNICODE ${one}=${two}`]; }
          return ['ERR unicode'];
        }
        const method = unicodePlaces[here] ?? 'linux';
        const hex = (a[0] ?? '').replace(/^u\+/iu, '');
        const code = /^[0-9a-f]{1,6}$/iu.test(hex) ? Number.parseInt(hex, 16) : 0;
        const typed = a.length === 1 && code >= 1 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && (method !== 'winhex' || code <= 0xffff);
        return [typed ? `OK UNICODE ${code.toString(16).toUpperCase()} ${method}` : 'ERR unicode'];
      }
      case 'swipe': {
        if (!['left', 'right'].includes(a[0] ?? '') || a.length > 3) return ['ERR unknown'];
        if (!ui.settingsOn) return ['ERR swipe'];
        if (wizard.active && board === 'C2') {                                           // in the wizard a swipe turns the page; the ends are deliberate taps
          if (a[0] === 'left' && wizard.step < WIZARD_STEPS.length - 2) wizard.step += 1;
          else if (a[0] === 'right' && wizard.step > 0) wizard.step -= 1;
        }
        return ['OK SWIPE'];
      }
      case 'tap':
      case 'tapok':
      case 'down':
        return touch(command, a) ?? ['ERR unknown'];
      case 'up':
        if (!none) return ['ERR unknown'];
        touching = false;
        return ['OK UP'];
      case 'btn': {
        const index = a[0] === undefined ? -1 : 'abc'.indexOf(a[0]);
        if (a.length !== 2 || a[0]?.length !== 1 || index < 0 || (a[1] !== 'down' && a[1] !== 'up')) return ['ERR unknown'];
        const ok = api.button?.(index, a[1] === 'down') ?? false;
        return [ok ? `OK BTN ${a[1].toUpperCase()}` : 'ERR btn'];
      }
      default: break;
    }
    const more = api.extra?.(command, a);
    if (more) return more;
    if (!presenter) return ['ERR unknown'];
    switch (command) {
      case 'clicker': {
        if (a.length !== 1 || a[0] === undefined || !CLICKER_ACTIONS.includes(a[0])) return a.length === 1 ? ['ERR clicker'] : ['ERR unknown'];
        return [api.clicker?.(a[0]) ? 'OK CLICKER' : 'ERR clicker'];
      }
      case 'pointer': return pointerCommand(a);
      case 'accel': {
        if (board !== 'C2' || a.length !== 3 || a.some((v) => Number.isNaN(Number(v)))) return ['ERR unknown'];
        return ['OK ACCEL'];
      }
      case 'buzz': {
        if (board !== 'C2' || a.length !== 1) return ['ERR unknown'];
        return ['tick', 'firm', 'two', 'three', 'long'].includes(a[0] ?? '') ? ['OK BUZZ'] : ['ERR buzz'];
      }
      case 'talk': {
        if (board !== 'C2') return ['ERR unknown'];
        const [word, value] = a;
        const onOff = (/** @type {string | undefined} */ v) => (v === 'on' ? 1 : v === 'off' ? 0 : null);
        if (word === undefined && a.length === 0) return [talkStatus()];
        if (word === 'start' && a.length === 1) { if (talk.minutes === 0) return ['ERR talk']; if (!talk.startedAt) talk.startedAt = Date.now(); return [talkStatus()]; }
        if (word === 'stop' && a.length === 1) { talk.startedAt = 0; return [talkStatus()]; }
        if (a.length === 1 && ['minutes', 'haptics', 'flash', 'mode'].includes(word ?? '')) return [answerOne('TALK', talkStatus(), word)];
        const minutes = whole(value);
        if (word === 'minutes' && a.length === 2 && minutes !== null && minutes >= 0 && minutes <= 90) {
          talk.minutes = minutes <= 0 ? 0 : Math.max(5, Math.floor(minutes / 5) * 5);
          if (talk.minutes === 0) talk.startedAt = 0;
          return [talkStatus()];
        }
        if ((word === 'haptics' || word === 'flash') && a.length === 2 && onOff(value) !== null) { talk[word] = onOff(value) ?? 0; return [talkStatus()]; }
        if (word === 'mode' && a.length === 2 && (value === 'rehearse' || value === 'stage')) { talk.mode = value; return [talkStatus()]; }
        const slideNo = whole(value);
        if (word === 'sync' && a.length === 2 && slideNo !== null && slideNo >= 1 && slideNo <= 100) { if (pace.run) { paceClose(); pace.slide = slideNo; } return [talkStatus()]; }
        if (word === 'run' && a.length === 2 && value !== undefined && value.length === 1 && 'snpe'.includes(value)) { paceRun(value); return [talkStatus()]; }
        if (word === 'log' && a.length === 1) {
          const last = Math.max(0, ...[...pace.cur.keys(), ...pace.ref.keys(), pace.run ? pace.slide : 0]);
          return ['OK TALK LOG slide,seconds,reference', ...Array.from({ length: last }, (_, i) => `${i + 1},${paceSeconds(i + 1)},${Math.floor((pace.ref.get(i + 1) ?? 0) / 1000)}`)];
        }
        if (word === 'bar' && a.length === 2 && ['auto', 'off', 'host', 'battery', 'flash', 'timer', 'pointer'].includes(value ?? '')) { talk.bar = value ?? 'auto'; return [talkStatus()]; }
        return ['ERR talk'];
      }
      case 'calibrate': {
        if (board !== 'C2' || a.length > 1) return ['ERR unknown'];
        const [word] = a;
        if (word === 'start') { Object.assign(wizard, { active: true, step: 0, rezero: false }); ui.settingsOn = true; ui.tab = 'pointer'; }   // the page shows the wizard at once; on the board the screen follows a tap on Calibrate
        else if (word === 'rezero') { Object.assign(wizard, { active: true, step: 1, rezero: true }); ui.settingsOn = true; ui.tab = 'pointer'; }   // the short wizard: the table, then the summary
        else if (word === 'next' || word === 'back') {
          if (!wizard.active) return ['ERR calibrate'];
          const last = WIZARD_STEPS.length - 1;
          if (word === 'back') wizard.step = wizard.rezero ? (wizard.step === last ? 1 : wizard.step) : Math.max(0, wizard.step - 1);
          else if (wizard.step === last) wizard.active = false;      // the summary: save
          else wizard.step = wizard.rezero ? last : wizard.step + 1;
        } else if (word === 'cancel') wizard.active = false;
        else if (word === 'reset') {
          wizard.active = false;
          Object.assign(pointer, { upright: 0, flipx: 0, flipy: 0 });
        } else if (word !== undefined) return ['ERR calibrate'];
        return [`OK CALIBRATE active=${wizard.active ? 1 : 0} step=${WIZARD_STEPS[wizard.step]} progress=100 note=none next=${wizard.active && wizard.step < WIZARD_STEPS.length - 1 ? 1 : 0} back=${wizard.active && wizard.step > (wizard.rezero ? 1 : 0) ? 1 : 0} upright=${pointer.upright} flipx=${pointer.flipx} flipy=${pointer.flipy} bias=0.00,0.00,0.00 noise=0.00`];
      }
      case 'imu': {
        const [x, , z] = a.map(Number);
        if (a.length !== 3 || [x, z].some((v) => v === undefined || Number.isNaN(v))) return ['ERR unknown'];
        moveBy(pointer.upright ? Number(a[1]) : (z ?? 0), x ?? 0);
        return ['OK IMU'];
      }
      case 'mod': {
        if (a.length !== 1 || a[0] === undefined) return ['ERR unknown'];
        const mask = MODIFIER_MASKS[a[0]];
        if (a[0] === 'off') pointer.mods = 0;
        else if (mask === undefined) return ['ERR mod'];
        else pointer.mods = pointer.mods === mask ? 0 : mask;
        api.mods?.(pointer.mods);
        return [`OK MOD ${pointer.mods}`];
      }
      default: return ['ERR unknown'];
    }
  }

  return { run, commands: () => help.map((h) => h.name), prompt: `NG-${board}> ` };
}
