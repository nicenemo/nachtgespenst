// The small panel beside the board on the macropad and the clicker page: three tabs, Keys (the HID report of each tile, written by mock.js or clicker.js),
// Log (what happened: the status line of the board and the shell commands, with the time) and Shell. Lighter than the console of the demo page: no talk,
// no toolbar, the same card as the key log.

const TABS = ['keys', 'log', 'shell'];
const MAX_LINES = 200;

/**
 * Starts the panel when the page has one.
 * @param {Document} document
 * @param {() => Date} [now]
 * @returns {{log: (line: string) => void, show: (tab: string) => void} | null} null when the page has no panel
 */
export function startDevicePanel(document, now = () => new Date()) {
  const panel = document.querySelector('.devpanel');
  const logEl = document.getElementById('devlog');
  if (!panel || !logEl) return null;

  /** @param {string} line */
  const log = (line) => {
    const t = now();
    const stamp = [t.getHours(), t.getMinutes(), t.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
    const el = document.createElement('div');
    el.className = 'kl';
    el.textContent = `${stamp}  ${line}`;
    logEl.append(el);
    while (logEl.children.length > MAX_LINES) logEl.firstElementChild?.remove();
    logEl.scrollTop = logEl.scrollHeight;
  };

  let open = 'keys';
  /** @param {string} tab */
  const show = (tab) => {
    open = tab;
    for (const name of TABS) {
      const selected = name === tab;
      const button = document.getElementById(`tab-${name}`);
      button?.setAttribute('aria-selected', String(selected));
      if (button) button.tabIndex = selected ? 0 : -1;
      const body = document.getElementById(`panel-${name}`);
      if (body) body.hidden = !selected;
    }
    if (tab === 'shell') /** @type {HTMLInputElement | null} */ (document.getElementById('shell-in'))?.focus();
  };
  for (const name of TABS) {
    const button = document.getElementById(`tab-${name}`);
    button?.addEventListener('click', () => show(name));
    button?.addEventListener('keydown', (e) => {
      const key = /** @type {KeyboardEvent} */ (e).key;
      const at = TABS.indexOf(name);
      const next = key === 'ArrowRight' ? TABS[(at + 1) % TABS.length] : key === 'ArrowLeft' ? TABS[(at + TABS.length - 1) % TABS.length] : undefined;
      if (next === undefined) return;
      e.preventDefault();
      show(next);
      document.getElementById(`tab-${next}`)?.focus();
    });
  }

  // Clear empties the open tab (the key log is cleared by the board script itself, which listens to the same button).
  document.getElementById('keylog-clear')?.addEventListener('click', () => {
    if (open === 'log') logEl.replaceChildren();
    if (open === 'shell') document.getElementById('shell-out')?.replaceChildren();
  });

  // The log: the first sentence of every new status line of the board, and every shell command.
  const status = document.getElementById('mockstatus');
  if (status) {
    let last = '';
    new (document.defaultView ?? globalThis).MutationObserver(() => {
      const text = (status.textContent ?? '').trim();
      const first = text.split(/(?<=[.!?])\s/u)[0] ?? '';
      if (first && first !== last) log(first.replace(/\.$/u, ''));
      last = first;
    }).observe(status, { childList: true, characterData: true, subtree: true });
  }
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById('shell-in'));
  document.getElementById('shell-form')?.addEventListener('submit', () => {
    const line = input?.value.trim() ?? '';
    if (line) log(`shell: ${line}`);
  }, { capture: true });

  return { log, show };
}
