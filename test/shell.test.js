import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { start } from '../src/mock.js';
import { start as startClicker } from '../src/clicker.js';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const data = vm.runInNewContext(`${read('keymap.js')}; ${read('shellhelp.js')}; ({NG_KEYMAP, NG_LOCKKEYS, NG_LEDS, NG_SHELLHELP})`);
const COLOURS = [[255, 80, 0], [0, 220, 60], [40, 80, 255]];

/** A demo page with its shell: type a line and read the reply lines from the output. */
function page(/** @type {'device' | 'clicker'} */ which) {
  const dom = new JSDOM(read(`${which}.html`), { url: `http://localhost/${which}.html` });
  const { document } = dom.window;
  const window = /** @type {any} */ (dom.window);
  const demo = which === 'device'
    ? start({ document, window, keymap: data.NG_KEYMAP, lockKeys: data.NG_LOCKKEYS, lockColors: COLOURS, ledMap: data.NG_LEDS, help: data.NG_SHELLHELP })
    : startClicker({ document, window, help: data.NG_SHELLHELP });
  assert.ok(demo);
  const input = /** @type {HTMLInputElement} */ (document.getElementById('shell-in'));
  const out = /** @type {HTMLElement} */ (document.getElementById('shell-out'));
  const log = /** @type {HTMLElement} */ (document.getElementById('keylog'));
  /** Types a line and returns the new reply lines (without the echo of the line). */
  const type = (/** @type {string} */ line) => {
    const before = out.children.length;
    input.value = line;
    /** @type {HTMLFormElement} */ (document.getElementById('shell-form')).dispatchEvent(new window.Event('submit', { cancelable: true }));
    return [...out.children].slice(before + 1).map((e) => e.textContent ?? '');
  };
  return { demo: /** @type {any} */ (demo), type, log, document, input, out };
}

test('the help covers the standard commands only', () => {
  const names = data.NG_SHELLHELP.map((/** @type {{name: string}} */ h) => h.name);
  assert.ok(names.includes('tapok') && names.includes('layer'));
  for (const optional of ['lamps', 'disk', 'mic', 'wave', 'bar', 'telem']) assert.ok(!names.includes(optional), optional);
});

test('S3: ping, info, help', () => {
  const { type } = page('device');
  assert.deepEqual(type('ping'), ['OK PONG']);
  assert.match(type('info')[0] ?? '', /^OK INFO board=S3 name=NG-S3 fw=\S+ w=320 h=240 pages=37 locks=33 presenter=0 build=demo features=barlamps,lamps,disk,locks5,fnleds,telemetry$/u);
  assert.equal(type('help')[0], 'OK HELP');
  assert.match(type('help layer').join('\n'), /usage: layer <n>/u);
  assert.deepEqual(type('help nonsense'), ['ERR help unknown']);
  assert.deepEqual(type('lamps'), ['ERR unknown']);
  assert.deepEqual(type('pointer on'), ['ERR unknown']);
});

test('S3: layer, state and tiles follow the page', () => {
  const { type, demo } = page('device');
  assert.deepEqual(type('layer 3'), ['OK LAYER 3']);
  assert.equal(demo.state().page, 3);
  assert.match(type('state')[0] ?? '', /^OK STATE page=3\/37 title=.+ caps=0 num=0 scroll=0 .* presses=0 /u);
  const tiles = type('tiles');
  assert.match(tiles[0] ?? '', /^OK TILES page=3 count=\d+$/u);
  assert.equal(tiles.length, Number(/count=(\d+)/u.exec(tiles[0] ?? '')?.[1]) + 1);
  assert.deepEqual(type('layer 36'), ['OK LAYER 36']);
  assert.match(type('state')[0] ?? '', /page=36\/37 title=Lamps-bar /u);
  assert.deepEqual(type('tiles'), ['OK TILES page=36 count=0']);
  assert.deepEqual(type('layer 37'), ['ERR range']);
  assert.deepEqual(type('layer x'), ['ERR unknown']);
});

test('S3: the Locks page, key and tap write reports and switch the locks', () => {
  const { type, demo, log } = page('device');
  type('layer 33');
  assert.deepEqual(type('key 33 2'), ['OK KEY']);          // Scroll Lock
  assert.equal(demo.state().mask, 4);
  assert.match(type('state')[0] ?? '', /scroll=1 .* presses=1 /u);
  assert.ok(log.textContent?.includes('report 01'));
  assert.deepEqual(type('tap 10 30'), ['OK TAP']);          // the Caps tile (below the strip of 20 px)
  assert.equal(demo.state().mask, 5);
  assert.deepEqual(type('tap 300 235'), ['ERR tap']);       // the layer bar is not a tile
});

test('S3: Power Down and Sleep are refused by key, tap and tapok', () => {
  const { type, document } = page('device');
  const system = data.NG_KEYMAP.findIndex((/** @type {{tiles: any[][]}} */ l) => l.tiles.some((t) => t[0] === 1 && t[1] === 0x81));
  assert.ok(system >= 0);
  const index = data.NG_KEYMAP[system].tiles.findIndex((/** @type {any[]} */ t) => t[0] === 1 && t[1] === 0x81);
  assert.deepEqual(type(`key ${system} ${index}`), ['ERR key']);
  type(`layer ${system}`);
  const tile = type('tiles').slice(1).map((l) => l.split(' ')).find((w) => Number(w[1]) === index);
  assert.ok(tile);
  const [, , x = 0, y = 0, w = 0, h = 0] = tile.map(Number);
  assert.deepEqual(type(`tapok ${x} ${y}`), ['OK TAPOK refused']);
  assert.deepEqual(type(`tap ${x + w / 2} ${y + h / 2}`), ['ERR tap']);
  assert.deepEqual(type(`tapok ${x - 2} ${y}`), ['OK TAPOK refused']);   // within 2 px
  assert.equal(document.querySelectorAll('#keylog .kl.down').length, 0);  // nothing was logged as sent
});

test('S3: set, leds, prefer, only', () => {
  const { type } = page('device');
  assert.match(type('set')[0] ?? '', /^OK SET led=on bright=40 ledidle=0 bl=128 dim=60 off=300 prefer=usb effect=none smooth=off$/u);
  assert.match(type('set smooth on')[0] ?? '', /smooth=on$/u);
  assert.deepEqual(type('set smooth maybe'), ['ERR set']);
  assert.match(type('set defaults 1')[0] ?? '', /smooth=off$/u);
  assert.match(type('set effect rainbow')[0] ?? '', /effect=rainbow smooth=off$/u);
  assert.deepEqual(type('set effect nonsense'), ['ERR set']);
  assert.deepEqual(type('set bright 500'), ['ERR set']);
  assert.deepEqual(type('leds off'), ['OK LEDS OFF']);
  assert.deepEqual(type('prefer ble'), ['OK PREFER BLE']);
  assert.deepEqual(type('prefer'), ['OK PREFER BLE usb=1 ble=1']);
  assert.deepEqual(type('only usb'), ['OK ONLY USB']);
  assert.deepEqual(type('only foo'), ['ERR only']);
  assert.deepEqual(type('bl 100'), ['OK BL 100']);
  assert.deepEqual(type('bl 999'), ['ERR bl']);
});

test('S3: one setting is read back without a value', () => {
  const { type } = page('device');
  const fields = (type('set')[0] ?? '').replace('OK SET ', '').split(' ');
  assert.equal(fields.length, 9);
  for (const field of fields) assert.deepEqual(type(`set ${field.split('=')[0]}`), [`OK SET ${field}`]);
  type('set dim 30');
  assert.deepEqual(type('set dim'), ['OK SET dim=30']);
  assert.deepEqual(type('set defaults'), ['ERR set'], 'an action has no value');
  assert.deepEqual(type('set nonsense'), ['ERR set']);
  assert.deepEqual(type('ble slot'), ['OK BLE slot=1']);
  type('ble slot 2');
  assert.deepEqual(type('ble slot'), ['OK BLE slot=2']);
  assert.deepEqual(type('pointer gain'), ['ERR unknown'], 'only the clicker has the air mouse');
});

test('C2: one setting of the clicker is read back without a value', () => {
  const { type } = page('clicker');
  assert.match(type('set')[0] ?? '', /^OK SET led=on bright=40 ledidle=0 bl=128 dim=60 off=300$/u);
  for (const key of ['prefer', 'effect', 'smooth']) assert.deepEqual(type(`set ${key}`), ['ERR set'], key);
  assert.deepEqual(type('set effect none'), ['ERR set']);
  for (const field of ['gain=20', 'idle=2.0', 'upright=0', 'flipx=0', 'flipy=0', 'fusion=1']) assert.deepEqual(type(`pointer ${field.split('=')[0]}`), [`OK POINTER ${field}`]);
  type('pointer idle 1.25');
  assert.deepEqual(type('pointer idle'), ['OK POINTER idle=1.250']);
  for (const word of ['nonsense', 'reports', 'laser']) assert.deepEqual(type(`pointer ${word}`), ['ERR pointer'], word);
  for (const field of ['minutes=0', 'haptics=0', 'flash=0', 'mode=stage']) assert.deepEqual(type(`talk ${field.split('=')[0]}`), [`OK TALK ${field}`]);
  type('talk minutes 20');
  assert.deepEqual(type('talk minutes'), ['OK TALK minutes=20']);
  assert.deepEqual(type('talk bar'), ['ERR talk'], 'not a setting');
});

test('the terminal: history with the arrow keys and Tab completion', () => {
  const { type, input, document } = page('device');
  type('ping');
  type('info');
  const key = (/** @type {string} */ k) => input.dispatchEvent(new /** @type {any} */ (document.defaultView).KeyboardEvent('keydown', { key: k, cancelable: true }));
  key('ArrowUp');
  assert.equal(input.value, 'info');
  key('ArrowUp');
  assert.equal(input.value, 'ping');
  key('ArrowDown');
  assert.equal(input.value, 'info');
  input.value = 'tapo';
  key('Tab');
  assert.equal(input.value, 'tapok ');
});

test('C2: info, the clicker and the pointer', () => {
  const { type, demo, log } = page('clicker');
  assert.match(type('info')[0] ?? '', /board=C2 name=NG-C2 .* pages=1 locks=255 presenter=1 build=clicker features=pointer$/u);
  assert.deepEqual(type('clicker next'), ['OK CLICKER']);
  assert.match(log.textContent ?? '', /Page Down.*report 01: 00 00 4E/u);
  assert.deepEqual(type('clicker nonsense'), ['ERR clicker']);
  assert.match(type('pointer')[0] ?? '', /^OK PRESENTER pointer=off gain=20 idle=2\.0 /u);
  assert.match(type('pointer on')[0] ?? '', /pointer=still/u);
  assert.equal(demo.mode(), 'pointer');
  assert.deepEqual(type('pointer click right'), ['OK POINTER CLICK']);
  assert.match(log.textContent ?? '', /Right mouse button.*report 0C: 02 00 00 00/u);
  assert.deepEqual(type('pointer scroll -3'), ['OK POINTER SCROLL']);
  assert.match(log.textContent ?? '', /Mouse wheel down.*report 0C: 00 00 00 FD/u);
  assert.deepEqual(type('pointer gain 50'), ['OK POINTER SET']);
  assert.deepEqual(type('pointer gain 500'), ['ERR pointer']);
  assert.deepEqual(type('imu 0 0 60'), ['OK IMU']);
  assert.match(log.textContent ?? '', /Mouse move.*report 0C: 00 /u);
  assert.match(type('pointer')[0] ?? '', /pointer=moving gain=50 .* reports=1 clicks=1 scrolls=1/u);
  assert.match(type('pointer off')[0] ?? '', /pointer=off/u);
  assert.equal(demo.mode(), 'clicker');
});

test('C2: mod toggles a sticky modifier', () => {
  const { type, log } = page('clicker');
  assert.deepEqual(type('mod ctrl'), ['OK MOD 1']);
  assert.deepEqual(type('mod meh'), ['OK MOD 7']);
  assert.deepEqual(type('mod meh'), ['OK MOD 0']);
  assert.deepEqual(type('mod ctrl'), ['OK MOD 1']);
  assert.deepEqual(type('mod off'), ['OK MOD 0']);
  assert.deepEqual(type('mod nonsense'), ['ERR mod']);
  assert.match(log.textContent ?? '', /report 01: 07 00 00/u);
});

test('C2: the calibration wizard walks its steps and the CoreS3 does not have it', () => {
  const { type } = page('clicker');
  assert.match(type('calibrate')[0] ?? '', /^OK CALIBRATE active=0 step=intro /u);
  assert.deepEqual(type('calibrate next'), ['ERR calibrate'], 'nothing to go on with before it is started');
  assert.match(type('calibrate start')[0] ?? '', /active=1 step=intro .* back=0 /u);
  for (const step of ['table', 'hold', 'turnright', 'turnleft', 'tiltup', 'tiltdown', 'done']) assert.match(type('calibrate next')[0] ?? '', new RegExp(`step=${step} `, 'u'));
  assert.match(type('calibrate back')[0] ?? '', /step=tiltdown /u);
  assert.match(type('calibrate next')[0] ?? '', /step=done /u);
  assert.match(type('calibrate next')[0] ?? '', /active=0 /u, 'the summary saves and ends');
  assert.match(type('calibrate rezero')[0] ?? '', /active=1 step=table .* back=0 /u);
  assert.match(type('calibrate next')[0] ?? '', /step=done .* back=1 /u);
  assert.match(type('calibrate next')[0] ?? '', /active=0 /u, 'the summary saves and ends');
  assert.deepEqual(type('calibrate fly'), ['ERR calibrate']);
  assert.match(type('talk')[0] ?? '', /^OK TALK minutes=0 running=0 .* bar=off mode=stage slide=0$/u);
  assert.deepEqual(type('talk start'), ['ERR talk']);
  assert.match(type('talk minutes 17')[0] ?? '', /minutes=15 .* total_s=900/u);
  assert.match(type('talk start')[0] ?? '', /running=1 left_s=(899|900) /u);
  assert.match(type('state')[0] ?? '', /bar=timer group=- numlocal=0 local=0x0 lower=off raise=off layer=- dropped=0 stalled=0 crumb=\S+$/u);
  assert.match(type('talk bar host')[0] ?? '', /bar=host mode=/u);
  assert.deepEqual(type('talk bar purple'), ['ERR talk']);
  assert.match(type('talk stop')[0] ?? '', /running=0 /u);
  assert.deepEqual(type('talk minutes 95'), ['ERR talk']);
  assert.match(type('talk mode rehearse')[0] ?? '', /mode=rehearse slide=0$/u);
  type('talk run s'); type('talk run n'); type('talk run n');
  assert.match(type('talk')[0] ?? '', /slide=3$/u);
  assert.match(type('talk sync 7')[0] ?? '', /slide=7$/u);
  type('talk run e');
  assert.equal(type('talk log')[0], 'OK TALK LOG slide,seconds,reference');
  assert.deepEqual(type('talk run x'), ['ERR talk']);
  assert.deepEqual(type('accel 0 1 0'), ['OK ACCEL']);
  assert.deepEqual(type('swipe left'), ['OK SWIPE'], 'the settings stay open after the wizard was saved');
  assert.deepEqual(type('settings off'), ['OK SETTINGS OFF']);
  assert.deepEqual(type('swipe left'), ['ERR swipe'], 'a swipe needs the settings open');
  assert.deepEqual(type('swipe up'), ['ERR unknown']);
  assert.deepEqual(type('buzz long'), ['OK BUZZ']);
  assert.deepEqual(type('buzz loud'), ['ERR buzz']);
  const s3 = page('device');
  assert.deepEqual(s3.type('calibrate'), ['ERR unknown']);
  assert.deepEqual(s3.type('buzz long'), ['ERR unknown']);
});

test('C2: tiles, tap and the buttons', () => {
  const { type, demo, log } = page('clicker');
  assert.match(type('tiles').join('\n'), /OK TILES page=0 count=6\nTILE 0 161 23 156 214 Next\nTILE 1 3 23 155 85 Previous/u);
  assert.deepEqual(type('tap 240 130'), ['OK TAP']);       // Next
  assert.match(log.textContent ?? '', /Page Down/u);
  assert.deepEqual(type('tap 120 205'), ['OK TAP']);       // Pointer mode
  assert.equal(demo.mode(), 'pointer');
  assert.deepEqual(type('btn a down'), ['OK BTN DOWN']);
  assert.deepEqual(type('btn a up'), ['OK BTN UP']);
  assert.deepEqual(type('btn d down'), ['ERR unknown']);
  assert.deepEqual(type('layer 0'), ['OK LAYER 0']);
  assert.deepEqual(type('layer 1'), ['ERR range']);
});

test('S3: hostleds shows a LED state of the host: state, the dots of the tiles and the LED bar follow', () => {
  const { type, demo, document } = page('device');
  assert.match(type('state')[0] ?? '', /leds=0x0 held=0x0 last=/u);
  assert.deepEqual(type('hostleds 0x80'), ['OK HOSTLEDS 0x80']);            // bit 7: the Do Not Disturb LED, which F24 has
  assert.match(type('state')[0] ?? '', /leds=0x80 held=0x0 last=/u);
  assert.equal(demo.leds(), 0x80n);
  type('layer 10');                                                         // F21-F24: F23 F24 / F21 F22
  const dots = [...document.querySelectorAll('.ktile .kled')].filter((d) => !(/** @type {HTMLElement} */ (d)).hidden);
  assert.equal(dots.length, 1, 'only the dot of F24 is lit');
  assert.deepEqual(type('hostleds 0x3'), ['OK HOSTLEDS 0x3']);              // Num and Caps: the locks of the Locks page
  assert.match(type('state')[0] ?? '', /caps=1 num=1 scroll=0 .*leds=0x3 /u);
  assert.deepEqual(type('hostleds zz'), ['ERR hostleds']);
  assert.deepEqual(type('hostleds'), ['ERR unknown']);
});

test('S3: F keys switch their LED only with Lower or Raise armed; without them an F key is the plain key', () => {
  const { type, demo } = page('device');
  const fun = data.NG_KEYMAP.findIndex((/** @type {{title: string}} */ l) => l.title === 'Fun');
  type(`layer ${fun}`);                                                     // Fun: tile 23 is F24, with the Do Not Disturb LED (bit 7)
  assert.deepEqual(type(`key ${fun} 23`), ['OK KEY']);
  assert.equal(demo.leds(), 0n, 'without a layer the key does nothing to the LED');
  assert.deepEqual(type('lower'), ['OK LOWER once']);
  assert.deepEqual(type(`key ${fun} 23`), ['OK KEY']);
  assert.equal(demo.leds(), 1n << 7n, 'with Lower the LED switches');
  assert.match(type('state')[0] ?? '', / lower=off /u, 'and Lower is used up by the tile');
  assert.deepEqual(type(`key ${fun} 23`), ['OK KEY']);
  assert.equal(demo.leds(), 1n << 7n, 'the next press is without a layer again: the LED stays');
  assert.deepEqual(type('raise'), ['OK RAISE once']);
  assert.deepEqual(type(`key ${fun} 23`), ['OK KEY']);
  assert.equal(demo.leds(), 0n, 'with Raise it switches back');
  assert.deepEqual(type('fn on'), ['ERR unknown'], 'the Fn command is gone');
});

test('S3: a key whose LED is what it does switches the LED by itself (Compose), with a layer or not', () => {
  const { type, demo } = page('device');
  const language = data.NG_KEYMAP.findIndex((/** @type {{title: string}} */ l) => l.title === 'Language');
  type(`layer ${language}`);                                                // Language: tile 6 is Compose
  assert.deepEqual(type(`key ${language} 6`), ['OK KEY']);
  assert.equal(demo.leds(), 1n << 3n, 'Compose is switched by its own key');
  type('lower');
  assert.deepEqual(type(`key ${language} 6`), ['OK KEY']);
  assert.equal(demo.leds(), 0n, 'and with Lower armed as well');
});

test('unicode shows and sets the method and types a code point', () => {
  const { type } = page('device');
  assert.deepEqual(type('unicode'), ['OK UNICODE mode=linux busy=0 usb=linux slot1=linux slot2=linux slot3=linux']);
  assert.deepEqual(type('unicode mode macos'), ['OK UNICODE mode=macos']);
  assert.deepEqual(type('unicode 2014'), ['OK UNICODE 2014 macos']);
  assert.deepEqual(type('unicode U+1F600'), ['OK UNICODE 1F600 macos']);
  assert.deepEqual(type('unicode mode dos'), ['ERR unicode']);
  assert.deepEqual(type('unicode D800'), ['ERR unicode']);
  assert.deepEqual(type('unicode 0'), ['ERR unicode']);
  assert.deepEqual(type('unicode 110000'), ['ERR unicode']);
  assert.deepEqual(type('unicode mode linux'), ['OK UNICODE mode=linux']);
});

test('unicode keeps a method per place: USB and the three Bluetooth slots', () => {
  const { type } = page('device');
  assert.equal(type('unicode')[0], 'OK UNICODE mode=linux busy=0 usb=linux slot1=linux slot2=linux slot3=linux');
  assert.deepEqual(type('unicode mode slot2 emacs'), ['OK UNICODE slot2=emacs']);
  assert.match(type('unicode')[0] ?? '', / slot2=emacs slot3=linux$/u);
  assert.deepEqual(type('unicode mode slot2'), ['OK UNICODE slot2=emacs']);
  assert.deepEqual(type('unicode mode macos'), ['OK UNICODE mode=macos']);       // the place in use: USB on the CoreS3
  assert.match(type('unicode')[0] ?? '', /mode=macos busy=0 usb=macos /u);
  assert.deepEqual(type('unicode mode slot9 linux'), ['ERR unicode']);
  assert.deepEqual(type('unicode mode slot1 dos'), ['ERR unicode']);
  assert.deepEqual(type('settings unicode'), ['OK SETTINGS ON']);
});

test('group long opens a chooser (on Num also one of its groups), and state says the lit button and the strip text', () => {
  const { type, document } = page('device');
  assert.deepEqual(type('group apps long'), ['OK GROUP page=0 chooser=1']);
  assert.ok(document.querySelector('.chooser[data-for=apps]'));
  assert.match(type('state')[0] ?? '', /title=Choose .* group=apps numlocal=0 local=0x0 lower=off raise=off layer=\w+ dropped=0 stalled=0 crumb=Apps · choose$/u);
  assert.deepEqual(type('group num long maths'), ['OK GROUP page=0 chooser=1']);
  assert.match(type('state')[0] ?? '', /title=Choose .* group=num numlocal=0 local=0x0 lower=off raise=off layer=Raise dropped=0 stalled=0 crumb=Raise · Maths$/u);
  assert.deepEqual(type('group nav long'), ['ERR group']);
  assert.deepEqual(type('group apps long maths'), ['ERR group']);
  assert.deepEqual(type('group num long nonsense'), ['ERR group']);
  assert.deepEqual(type('group num maths'), ['ERR group']);
  const logic = data.NG_KEYMAP.findIndex((/** @type {{title: string}} */ l) => l.title === 'Logic');
  type(`layer ${logic}`);
  assert.match(type('state')[0] ?? '', /page=\d+\/37 title=Logic .* group=num numlocal=0 local=0x0 lower=off raise=off layer=Raise dropped=0 stalled=0 crumb=Raise · Maths · Logic$/u);
});

test('the clicker says no group and the title as the strip text, and swipe takes a y', () => {
  const { type } = page('clicker');
  assert.match(type('state')[0] ?? '', / group=- numlocal=0 local=0x0 lower=off raise=off layer=- dropped=0 stalled=0 crumb=Presenter$/u);
  assert.deepEqual(type('swipe left 250 215'), ['ERR swipe']);
  type('settings on');
  assert.deepEqual(type('swipe left 250 215'), ['OK SWIPE']);
  assert.deepEqual(type('swipe left 250 215 9'), ['ERR unknown']);
});
