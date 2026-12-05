// Tiny DOM helpers for the extension pages. Text is always set with
// textContent: chat names come from WhatsApp and are untrusted.

/**
 * Create an element. `props` may contain: text, class, attrs (object),
 * on (object of event handlers), and any DOM property (id, type, value...).
 * @param {string} tag
 * @param {Record<string, any>} [props]
 * @param {(Node|string|null|undefined)[]} [children]
 */
export function h(tag, props = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'text') el.textContent = String(v);
    else if (k === 'class') el.className = v;
    else if (k === 'attrs') for (const [a, av] of Object.entries(v)) el.setAttribute(a, String(av));
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else el[k] = v;
  }
  for (const c of children) {
    if (c === null || c === undefined) continue;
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

export function formatTime(t) {
  const d = new Date(t);
  const sameDay = new Date().toDateString() === d.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Render log entries (newest first) into a <ul>. */
export function renderLog(ul, entries, labels, limit) {
  clear(ul);
  const list = entries.slice().reverse().slice(0, limit || entries.length);
  if (!list.length) {
    ul.append(h('li', { class: 'muted', text: 'No events yet.' }));
    return;
  }
  for (const e of list) {
    const parts = [labels[e.type] || e.type];
    if (e.chat) parts.push(e.chat);
    if (e.detail) parts.push(e.detail);
    ul.append(h('li', {}, [h('time', { text: formatTime(e.t), attrs: { datetime: new Date(e.t).toISOString() } }), h('span', { text: parts.join(' - ') })]));
  }
}

export const HEALTH_TEXT = {
  ok: ['WhatsApp Web logged in', 'ok'],
  unknown: ['WhatsApp status not checked yet', 'muted'],
  'no-tab': ['WhatsApp Web tab is not open', 'danger-text'],
  'logged-out': ['WhatsApp Web is logged out (QR code)', 'danger-text'],
  'no-response': ['WhatsApp tab not responding - reload it', 'warn'],
  loading: ['WhatsApp Web is loading', 'warn'],
  'unknown-screen': ['WhatsApp Web shows an unknown screen', 'warn'],
};
