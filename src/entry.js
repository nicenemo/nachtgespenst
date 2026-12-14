// The script of the page: starts the demo with the real window and the keymap that keymap.js defines.
import { start as startClicker } from './clicker.js';
import { startDemoPage } from './demopage.js';
import { createLamps } from './lamps.js';
import { createAudioRig } from './audioweb.js';
import { createOptional } from './optional.js';
import { start } from './mock.js';
import { startDevicePanel } from './devicepanel.js';
import { C2_PAD_PROFILE, S3_PAD_PROFILE } from './keylog.js';

/** @type {import('./keylog.js').Layer[]} */
const keymap = globalThis.NG_KEYMAP ?? [];
// the address names a demo to start (device.html#demo=bar:comet); the page of the device rewrites the address, so it is read first
const link = decodeURIComponent(window.location.hash);
const lamps = createLamps();
const onDemoPage = document.getElementById('demo-page') !== null;
// the macropad page (device.html, data-image="pad") shows the normal image of the Core2, or of the CoreS3 with ?board=s3
const padPage = document.getElementById('mock')?.getAttribute('data-image') === 'pad';
const profile = padPage ? (new URLSearchParams(window.location.search).get('board') === 's3' ? S3_PAD_PROFILE : C2_PAD_PROFILE) : undefined;
if (padPage) document.getElementById(profile === S3_PAD_PROFILE ? 'board-s3' : 'board-c2')?.setAttribute('aria-current', 'page');
const audio = onDemoPage ? createAudioRig(window) : null;
let boardBar = () => lamps.snapshot().bar;
const optional = createOptional(lamps, () => audio?.wave() ?? new Array(512).fill(0), () => boardBar());
const device = start({
  document,
  window,
  keymap,
  lockKeys: globalThis.NG_LOCKKEYS ?? [],
  lockColors: globalThis.NG_LOCKCOLORS ?? [],
  ledMap: globalThis.NG_LEDS ?? [],
  charNames: globalThis.NG_CHARNAMES ?? {},
  help: globalThis.NG_SHELLHELP_FULL ?? globalThis.NG_SHELLHELP ?? [],
  extra: onDemoPage ? optional : undefined,
  profile,
});
startClicker({ document, window, help: globalThis.NG_SHELLHELP ?? [] });
if (device) boardBar = () => device.currentBar();
if (device) startDemoPage({ document, window, slides: globalThis.NG_SLIDES ?? [], device, lamps, audio, link, optional });
startDevicePanel(document);
