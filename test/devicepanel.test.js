import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { startDevicePanel } from '../src/devicepanel.js';

// The panel beside the board on the macropad and the clicker page: Keys, Log and Shell.
for (const page of ['device.html', 'clicker.html']) {
  test(`${page}: the tabs switch, the log follows the status line and the shell commands`, async () => {
    const dom = new JSDOM(readFileSync(new URL(`../${page}`, import.meta.url), 'utf8'), { url: `http://localhost/${page}` });
    const { document } = dom.window;
    const panel = startDevicePanel(document, () => new Date(2026, 10, 30, 12, 3, 15));
    assert.ok(panel);
    const hidden = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id)).hidden;
    assert.deepEqual([hidden('panel-keys'), hidden('panel-log'), hidden('panel-shell')], [false, true, true], 'Keys first');
    /** @type {HTMLElement} */ (document.getElementById('tab-log')).click();
    assert.deepEqual([hidden('panel-keys'), hidden('panel-log'), hidden('panel-shell')], [true, false, true]);
    const status = /** @type {HTMLElement} */ (document.getElementById('mockstatus'));
    status.textContent = 'Page 6 of 28: Function keys. The LED bars show its colour.';
    await new Promise((resolve) => setTimeout(resolve, 0));
    const input = /** @type {HTMLInputElement} */ (document.getElementById('shell-in'));
    input.value = 'ble';
    /** @type {HTMLFormElement} */ (document.getElementById('shell-form')).dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    const lines = [...(document.getElementById('devlog')?.children ?? [])].map((e) => e.textContent);
    assert.deepEqual(lines, ['12:03:15  Page 6 of 28: Function keys', '12:03:15  shell: ble']);
    /** @type {HTMLElement} */ (document.getElementById('keylog-clear')).click();
    assert.equal(document.getElementById('devlog')?.children.length, 0, 'Clear empties the open tab');
  });
}
