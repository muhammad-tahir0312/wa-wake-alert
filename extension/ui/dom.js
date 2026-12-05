// DOM helpers and small UI components for the extension pages.
// Text is always set with textContent: chat names come from WhatsApp and are
// untrusted, so no markup strings are ever built from data.

import { icon } from './icons.js';

export { icon, hydrateIcons } from './icons.js';

/**
 * Create an element. `props` may contain: text, class, attrs (object),
 * dataset (object), on (object of event handlers), and any DOM property
 * (id, type, value...).
 * @param {string} tag
 * @param {Record<string, any>} [props]
 * @param {(Node|string|null|undefined|false)[]} [children]
 */
export function h(tag, props = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'text') el.textContent = String(v);
    else if (k === 'class') el.className = v;
    else if (k === 'attrs') for (const [a, av] of Object.entries(v)) el.setAttribute(a, String(av));
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else el[k] = v;
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Send a message to the service worker. */
export async function send(type, data = {}) {
  try {
    return await chrome.runtime.sendMessage({ type, ...data });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

export function plural(n, word, many) {
  return `${n} ${n === 1 ? word : many || word + 's'}`;
}

/** "45 s", "2 min", "1 min 30 s", "1 h 5 min". */
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m} min ${rest} s` : `${m} min`;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export function formatTime(t) {
  const d = new Date(t);
  const sameDay = new Date().toDateString() === d.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// ---- Status vocabulary ------------------------------------------------------

/** WhatsApp tab health: label, hint, tone and icon for each status. */
export const HEALTH = {
  ok: { label: 'WhatsApp Web logged in', hint: 'Watching your chat list.', tone: 'ok', icon: 'check-circle' },
  unknown: { label: 'WhatsApp tab open', hint: 'Status is checked once the alert is armed.', tone: 'info', icon: 'info' },
  'no-tab': { label: 'WhatsApp Web tab is not open', hint: 'Open WhatsApp Web and keep the tab open.', tone: 'danger', icon: 'tab' },
  'logged-out': { label: 'WhatsApp Web is logged out', hint: 'Scan the QR code in the WhatsApp tab to log in.', tone: 'danger', icon: 'log-out' },
  'no-response': { label: 'WhatsApp tab not responding', hint: 'Reload the WhatsApp Web tab.', tone: 'warn', icon: 'alert' },
  loading: { label: 'WhatsApp Web is loading', hint: 'Wait for your chats to appear.', tone: 'warn', icon: 'clock' },
  'unknown-screen': { label: 'WhatsApp shows an unknown screen', hint: 'Open the WhatsApp tab and check it.', tone: 'warn', icon: 'alert' },
};

/** Health status as the UI sees it (no tab beats a stale stored status). */
export function healthOf(state) {
  const status = !state.tabOpen ? 'no-tab' : (state.runtime && state.runtime.health && state.runtime.health.status) || 'unknown';
  return { status, ...(HEALTH[status] || { label: status, hint: '', tone: 'warn', icon: 'alert' }) };
}

/** Fill a status pill element: <span class="pill"><svg/><span class="pill-text"/></span>. */
export function setPill(pill, { tone, icon: iconName, label }, textEl) {
  pill.dataset.tone = tone;
  const old = pill.querySelector('svg');
  const svg = icon(iconName, 'icon-sm');
  if (old) old.replaceWith(svg);
  else pill.prepend(svg);
  (textEl || pill.querySelector('.pill-text') || pill).textContent = label;
}

const REASONS = {
  disarmed: 'alert was disarmed',
  'no-target': 'no wake target',
  'is-target': 'it is the wake target',
  'not-watched': 'not watched',
  'messages-off': 'messages are off for this chat',
  'calls-off': 'calls are off for this chat',
  'no-keyword': 'no keyword matched',
  'outside-schedule': 'outside active hours',
  cooldown: 'cooling down',
  'already-waking': 'a wake-up was already running',
};

const OUTCOMES = {
  answered: 'call answered',
  stopped: 'stopped',
  exhausted: 'all attempts used',
  'tab-lost': 'WhatsApp tab was closed or reloaded',
  'timed-out': 'timed out',
};

const ERRORS = {
  'no-target': 'No wake target set',
  'no-whatsapp-tab': 'WhatsApp tab not open',
  'tab-not-responding': 'WhatsApp tab did not respond',
  'already-running': 'A wake-up was already running',
};

function wakeDetail(detail) {
  const d = String(detail || '');
  if (d.startsWith('finished: ')) {
    const o = d.slice(10);
    return ['Wake-up finished', OUTCOMES[o] || o];
  }
  const m = /^(\S+)(?: #(\d+))?(?: (.*))?$/.exec(d) || [];
  const [, phase, attempt, rest] = m;
  const att = attempt ? `attempt ${attempt}` : '';
  switch (phase) {
    case 'calling':
      return ['Calling the wake target', att];
    case 'message-sent':
      return ['Wake message sent', ''];
    case 'hangup-failed':
      return ['Could not hang up', rest || ''];
    default:
      return ['Wake-up progress', [phase, att, rest].filter(Boolean).join(', ')];
  }
}

/**
 * Turn a log entry into display parts.
 * @param {{ t: number, type: string, chat?: string, detail?: string }} e
 * @param {Record<string,string>} labels
 * @returns {{ title: string, detail: string, icon: string, tone: string, group: string }}
 */
export function describeEvent(e, labels = {}) {
  const chat = e.chat || '';
  const detail = e.detail || '';
  switch (e.type) {
    case 'trigger':
      return { title: chat ? `Wake-up: ${chat}` : 'Wake-up triggered', detail: detail === 'call' ? 'Incoming or missed call' : 'New message', icon: 'bell', tone: 'danger', group: 'wake' };
    case 'test':
      return { title: 'Test wake-up started', detail: '', icon: 'zap', tone: 'info', group: 'wake' };
    case 'wake': {
      const [title, d] = wakeDetail(detail);
      return { title, detail: d, icon: title.startsWith('Calling') ? 'phone' : title.includes('message') ? 'message' : 'activity', tone: 'accent', group: 'wake' };
    }
    case 'stop':
      return { title: 'Wake-up stopped', detail: detail === 'user' ? 'Stopped by you' : detail, icon: 'stop', tone: 'neutral', group: 'wake' };
    case 'ignored': {
      const [kind, reason] = detail.split(': ');
      return { title: chat ? `Ignored: ${chat}` : 'Ignored', detail: `${kind === 'call' ? 'Call' : 'Message'}, ${REASONS[reason] || reason || ''}`, icon: 'eye', tone: 'neutral', group: 'activity' };
    }
    case 'activity':
      return { title: chat ? `Activity: ${chat}` : 'Activity seen', detail, icon: 'message', tone: 'neutral', group: 'activity' };
    case 'health': {
      const status = detail.split(' ')[0];
      const hh = HEALTH[status];
      return { title: hh ? hh.label : 'WhatsApp status changed', detail: hh ? '' : detail, icon: hh ? hh.icon : 'activity', tone: hh ? hh.tone : 'warn', group: 'problems' };
    }
    case 'armed':
      return { title: 'Alert armed', detail: '', icon: 'shield', tone: 'ok', group: 'activity' };
    case 'disarmed':
      return { title: 'Alert disarmed', detail: '', icon: 'power', tone: 'neutral', group: 'activity' };
    case 'error': {
      const code = detail.replace(/^error\s*/, '');
      return { title: ERRORS[code] || 'Error', detail: [chat, ERRORS[code] ? '' : code].filter(Boolean).join(', '), icon: 'alert', tone: 'danger', group: 'problems' };
    }
    default:
      return { title: labels[e.type] || e.type, detail: [chat, detail].filter(Boolean).join(', '), icon: 'info', tone: 'neutral', group: 'activity' };
  }
}

/**
 * Render log entries (newest first) into a <ul class="events">.
 * @param {HTMLElement} ul
 * @param {any[]} entries oldest first, as stored
 * @param {Record<string,string>} labels
 * @param {number} [limit]
 * @param {(d: ReturnType<typeof describeEvent>) => boolean} [filter]
 * @param {string} [emptyText]
 */
export function renderLog(ul, entries, labels, limit, filter, emptyText) {
  clear(ul);
  let list = entries
    .slice()
    .reverse()
    .map((e) => ({ e, d: describeEvent(e, labels) }));
  if (filter) list = list.filter((x) => filter(x.d));
  list = list.slice(0, limit || list.length);
  if (!list.length) {
    ul.append(h('li', { class: 'ev-empty', text: emptyText || 'No events yet.' }));
    return;
  }
  for (const { e, d } of list) {
    ul.append(
      h('li', {}, [
        h('span', { class: 'ev-icon', dataset: { tone: d.tone } }, [icon(d.icon)]),
        h('div', { class: 'ev-main' }, [
          h('div', { class: 'ev-title', text: d.title, attrs: { title: d.title } }),
          d.detail ? h('div', { class: 'ev-detail', text: d.detail }) : null,
        ]),
        h('time', { text: formatTime(e.t), attrs: { datetime: new Date(e.t).toISOString(), title: new Date(e.t).toLocaleString() } }),
      ]),
    );
  }
}

// ---- Components -------------------------------------------------------------

/**
 * Toast: a short status message near the bottom of the page.
 * Markup: <div class="toast-region" role="status" aria-live="polite">
 *           <div class="toast"><span class="icon-slot"/><span id="toast"></span></div></div>
 * The text element keeps exactly the message (tests read its textContent).
 */
export function createToaster(textEl, ms = 3500) {
  const box = textEl.closest('.toast') || textEl;
  let timer = null;
  let clearTimer = null;
  const ICON = { ok: 'check-circle', danger: 'x-circle', warn: 'alert', info: 'info' };
  return function toast(text, tone = 'ok') {
    clearTimeout(timer);
    clearTimeout(clearTimer);
    box.dataset.tone = tone;
    const svg = icon(ICON[tone] || 'info');
    const old = box.querySelector('svg');
    if (old) old.replaceWith(svg);
    else box.prepend(svg);
    textEl.textContent = text || '';
    box.hidden = !text;
    box.classList.toggle('is-visible', Boolean(text));
    if (!text) return;
    timer = setTimeout(() => {
      box.classList.remove('is-visible');
      clearTimer = setTimeout(() => {
        textEl.textContent = '';
        box.hidden = true;
      }, 250);
    }, ms);
  };
}

/**
 * Two-click confirmation with a visible countdown. The first click arms the
 * button for `seconds`; a second click within that time runs `onConfirm`.
 * @param {HTMLButtonElement} btn
 * @param {{ label: HTMLElement, idleText: string, confirmText: string, seconds?: number, onConfirm: () => any, onState?: (confirming: boolean) => void }} o
 */
export function twoClickConfirm(btn, o) {
  const seconds = o.seconds || 5;
  let left = 0;
  let timer = null;
  const counter = h('span', { class: 'btn-countdown', attrs: { 'aria-hidden': 'true' } });
  function reset() {
    clearInterval(timer);
    timer = null;
    left = 0;
    btn.classList.remove('is-confirming');
    o.label.textContent = o.idleText;
    counter.remove();
    if (o.onState) o.onState(false);
  }
  btn.addEventListener('click', async () => {
    if (left > 0) {
      reset();
      await o.onConfirm();
      return;
    }
    left = seconds;
    btn.classList.add('is-confirming');
    o.label.textContent = o.confirmText;
    counter.textContent = String(left);
    btn.append(counter);
    if (o.onState) o.onState(true);
    timer = setInterval(() => {
      left -= 1;
      if (left <= 0) reset();
      else counter.textContent = String(left);
    }, 1000);
  });
  return { reset };
}

/**
 * Wire a stepper: <div class="stepper"><button data-step="-1"/>
 *   <span class="stepper-value"><input type="number"/><span class="unit"/></span><button data-step="1"/></div>
 * Buttons change the value by the input's step and fire a 'change' event.
 * @param {HTMLElement} root
 */
export function wireStepper(root) {
  const input = root.querySelector('input');
  const sync = () => {
    const v = Number(input.value);
    for (const b of root.querySelectorAll('button[data-step]')) {
      const dir = Number(b.dataset.step);
      b.disabled = input.disabled || (dir < 0 ? v <= Number(input.min) : v >= Number(input.max));
    }
  };
  for (const b of root.querySelectorAll('button[data-step]')) {
    b.addEventListener('click', () => {
      const step = Number(input.step) || 1;
      const min = Number(input.min);
      const max = Number(input.max);
      let v = Number(input.value) || 0;
      v = Math.min(max, Math.max(min, v + Number(b.dataset.step) * step));
      input.value = String(v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      sync();
    });
  }
  input.addEventListener('input', sync);
  return sync;
}

/**
 * Build a labelled switch: <label class="switch"><input role=switch><span class="track"/><span>Label</span></label>
 * @param {{ id: string, checked: boolean, label: string, onChange: (checked: boolean) => void, describedBy?: string }} o
 */
export function switchEl(o) {
  const input = h('input', { type: 'checkbox', id: o.id, checked: o.checked, attrs: { role: 'switch' }, on: { change: (e) => o.onChange(e.target.checked) } });
  if (o.describedBy) input.setAttribute('aria-describedby', o.describedBy);
  return h('label', { class: 'switch', attrs: { for: o.id } }, [input, h('span', { class: 'track', attrs: { 'aria-hidden': 'true' } }), h('span', { class: 'switch-text', text: o.label })]);
}

/**
 * Space already toggles switches and selects radios; also let Enter do it,
 * as many people expect from a toggle or a segmented control.
 */
export function enterActivatesToggles(root = document) {
  root.addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key !== 'Enter' || !(t instanceof HTMLInputElement)) return;
    if ((t.type === 'checkbox' && t.getAttribute('role') === 'switch') || (t.type === 'radio' && !t.checked)) {
      e.preventDefault();
      t.click();
    }
  });
}
