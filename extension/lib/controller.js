// Service-worker logic, written against an injected `chrome` object so it
// can be unit-tested with a mock. background.js wires it to the real APIs.

import { normalizeSettings, findProblems, renderMessage } from './settings.js';
import { evaluate, findWatched } from './rules.js';
import { appendLog } from './log.js';
import { normalizeName } from './text.js';

export const WA_URL_PATTERN = 'https://web.whatsapp.com/*';
export const WA_URL = 'https://web.whatsapp.com/';
export const HEALTH_ALARM = 'wa-health';
export const MAX_SEEN_CHATS = 1000;
/** Reports of the same chat + kind closer than this are one event. */
export const DUPLICATE_EVENT_MS = 90_000;
const HEALTH_RENOTIFY_MS = 30 * 60_000;

export function defaultRuntime() {
  return {
    lastTriggered: {},
    wake: { active: false },
    health: { status: 'unknown', checkedAt: 0, notifiedAt: 0 },
  };
}

/**
 * @param {typeof chrome} api
 * @param {{ now?: () => number }} [opts]
 */
export function createController(api, opts = {}) {
  const now = opts.now || (() => Date.now());
  const storage = api.storage.local;

  // Serialise read-modify-write cycles on storage.
  let queue = Promise.resolve();
  function serial(fn) {
    const p = queue.then(fn, fn);
    queue = p.catch(() => {});
    return p;
  }

  async function load() {
    const data = await storage.get(['settings', 'runtime', 'log', 'seenChats']);
    return {
      settings: normalizeSettings(data.settings),
      runtime: { ...defaultRuntime(), ...(data.runtime || {}) },
      log: Array.isArray(data.log) ? data.log : [],
      seenChats: Array.isArray(data.seenChats) ? data.seenChats : [],
    };
  }

  async function log(entry) {
    return serial(async () => {
      const { log: current } = await storage.get('log');
      await storage.set({ log: appendLog(current, { t: now(), ...entry }) });
    });
  }

  async function saveRuntime(mutator) {
    return serial(async () => {
      const { runtime } = await storage.get('runtime');
      const next = mutator({ ...defaultRuntime(), ...(runtime || {}) });
      await storage.set({ runtime: next });
      return next;
    });
  }

  async function saveSettings(mutator) {
    return serial(async () => {
      const { settings } = await storage.get('settings');
      const next = normalizeSettings(mutator(normalizeSettings(settings)));
      await storage.set({ settings: next });
      return next;
    });
  }

  // ---- Badge ------------------------------------------------------------
  async function updateBadge() {
    const { settings, runtime } = await load();
    const action = api.action;
    if (!action) return;
    let text = settings.armed ? 'ON' : 'OFF';
    let color = settings.armed ? '#1a7f37' : '#6e7781';
    let title = settings.armed ? 'WA Wake Alert: armed' : 'WA Wake Alert: disarmed';
    if (settings.armed && runtime.health.status !== 'ok' && runtime.health.status !== 'unknown') {
      text = '!';
      color = '#bf8700';
      title += ' (WhatsApp tab problem: ' + runtime.health.status + ')';
    }
    if (runtime.wake.active) {
      text = 'WAKE';
      color = '#cf222e';
      title = 'WA Wake Alert: waking you up';
    }
    // Best effort: a badge failure must never fail the caller (e.g. a
    // wake-up that has already started).
    try {
      await action.setBadgeText({ text });
      if (action.setBadgeBackgroundColor) await action.setBadgeBackgroundColor({ color });
      if (action.setTitle) await action.setTitle({ title });
    } catch {
      // ignore
    }
  }

  // ---- Notifications (absent in Safari: guarded) -------------------------
  async function notify(id, title, message) {
    if (!api.notifications || !api.notifications.create) return false;
    const basic = { type: 'basic', iconUrl: api.runtime.getURL('icons/icon-128.png'), title, message };
    try {
      await api.notifications.create(id, { ...basic, priority: 2, requireInteraction: id.startsWith('wake') });
      return true;
    } catch {
      // Firefox rejects options it does not support: retry with the basics.
      try {
        await api.notifications.create(id, basic);
        return true;
      } catch {
        return false;
      }
    }
  }

  const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // ---- Tabs ---------------------------------------------------------------
  async function whatsappTabs() {
    try {
      return await api.tabs.query({ url: WA_URL_PATTERN });
    } catch {
      return [];
    }
  }

  async function sendToTab(tabId, message) {
    try {
      return await api.tabs.sendMessage(tabId, message);
    } catch {
      return undefined;
    }
  }

  async function showTab(tabId) {
    try {
      const t = await api.tabs.update(tabId, { active: true });
      const windowId = t && t.windowId;
      if (api.windows && windowId !== undefined) await api.windows.update(windowId, { focused: true });
    } catch {
      // Best effort only.
    }
  }

  async function pickTab(preferredId) {
    const tabs = await whatsappTabs();
    if (preferredId !== undefined && tabs.some((t) => t.id === preferredId)) return preferredId;
    // Prefer a tab that reports the chat list (not a separate call window).
    for (const t of tabs) {
      const s = await sendToTab(t.id, { type: 'status:query' });
      if (s && s.hasChatList) return t.id;
    }
    return tabs.length ? tabs[0].id : undefined;
  }

  // ---- Wake-up ------------------------------------------------------------
  async function startWake({ contactName, kind, tabId, test }) {
    const { settings } = await load();
    if (!settings.target.name) {
      await log({ type: 'error', detail: 'no-target' });
      return { ok: false, error: 'No wake target configured.' };
    }
    const tab = await pickTab(tabId);
    if (tab === undefined) {
      await log({ type: 'error', chat: contactName, detail: 'no-whatsapp-tab' });
      await notify('wake-error', 'WA Wake Alert: cannot wake you', 'WhatsApp Web tab is not open.');
      return { ok: false, error: 'WhatsApp Web tab is not open.' };
    }
    const config = {
      target: settings.target.name,
      action: settings.target.action,
      messageText: renderMessage(settings.target.messageText, test ? 'a test' : contactName),
      attempts: settings.escalation.attempts,
      gapMs: settings.escalation.gapSeconds * 1000,
      ringMs: settings.escalation.ringSeconds * 1000,
      soundSeconds: settings.alerts.sound ? settings.alerts.soundSeconds : 0,
    };
    // Bring WhatsApp to the front first. Browsers pause rendering and keyboard
    // focus in background tabs, so typing a message there fails
    // (owner report: calls worked, the message failed with no-send-button).
    await showTab(tab);
    const res = await sendToTab(tab, { type: 'wake:start', config });
    if (!res || !res.started) {
      const why = res ? 'already-running' : 'tab-not-responding';
      await log({ type: 'error', chat: contactName, detail: why });
      return { ok: false, error: res ? 'A wake-up is already running.' : 'WhatsApp tab did not respond. Reload it.' };
    }
    const t = now();
    await saveRuntime((r) => ({
      ...r,
      lastTriggered: test ? r.lastTriggered : { ...r.lastTriggered, [normalizeName(contactName)]: t },
      wake: { active: true, startedAt: t, tabId: tab, contact: contactName, kind, phase: 'starting', attempt: 0, test: Boolean(test) },
    }));
    await log({ type: test ? 'test' : 'trigger', chat: contactName, detail: kind });
    if (settings.alerts.notification) {
      const what = kind === 'call' ? 'called you' : kind === 'message' ? 'messaged you' : 'test';
      await notify('wake-' + t, 'WAKE UP: ' + contactName, test ? 'Test wake-up started.' : contactName + ' ' + what + '.');
    }
    await updateBadge();
    return { ok: true };
  }

  async function stopWake(reason) {
    const tabs = await whatsappTabs();
    await Promise.all(tabs.map((t) => sendToTab(t.id, { type: 'wake:stop' })));
    await saveRuntime((r) => ({ ...r, wake: { active: false } }));
    await log({ type: 'stop', detail: reason || 'user' });
    await updateBadge();
    return { ok: true };
  }

  const recentEvents = new Map();

  async function onActivity(msg, sender) {
    const event = {
      chatName: String(msg.chatName || '').slice(0, 200),
      kind: msg.kind === 'call' ? 'call' : 'message',
      // Preview is used for the keyword check only and is never stored.
      preview: typeof msg.preview === 'string' ? msg.preview.slice(0, 2000) : '',
    };
    const { settings, runtime } = await load();
    // Privacy: only log activity of chats the user chose to watch.
    if (!findWatched(settings, event.chatName)) return { ok: true, trigger: false };
    // One call is reported up to three times (ringing panel, missed-call row,
    // unread count). Treat the same chat + kind within a short window as one
    // event: evaluate it once, log it once.
    const dupKey = normalizeName(event.chatName) + '|' + event.kind;
    const seenAt = recentEvents.get(dupKey);
    if (seenAt !== undefined && now() - seenAt < DUPLICATE_EVENT_MS) return { ok: true, trigger: false, reason: 'duplicate' };
    recentEvents.set(dupKey, now());
    const result = evaluate(settings, { lastTriggered: runtime.lastTriggered, wakeActive: runtime.wake.active }, event, now());
    if (!result.trigger) {
      await log({ type: 'ignored', chat: event.chatName, detail: event.kind + ': ' + result.reason });
      return { ok: true, trigger: false, reason: result.reason };
    }
    const r = await startWake({ contactName: result.contact.name, kind: event.kind, tabId: sender?.tab?.id });
    return { ...r, trigger: true };
  }

  async function onWakeProgress(msg) {
    const phase = String(msg.phase || '');
    const detail = msg.detail ? String(msg.detail).slice(0, 80) : '';
    if (phase === 'finished') {
      await saveRuntime((r) => ({ ...r, wake: { active: false, lastOutcome: detail, endedAt: now() } }));
      await log({ type: 'wake', detail: 'finished: ' + detail });
      await updateBadge();
      return { ok: true };
    }
    if (phase === 'hangup-failed') {
      // The call UI may live in another WhatsApp window: ask the others.
      const { runtime } = await load();
      const tabs = await whatsappTabs();
      await Promise.all(tabs.filter((t) => t.id !== runtime.wake.tabId).map((t) => sendToTab(t.id, { type: 'call:hangup' })));
    }
    await saveRuntime((r) => (r.wake.active ? { ...r, wake: { ...r.wake, phase, attempt: Number(msg.attempt) || r.wake.attempt } } : r));
    await log({ type: phase === 'error' ? 'error' : 'wake', detail: phase + (msg.attempt ? ' #' + msg.attempt : '') + (detail ? ' ' + detail : '') });
    return { ok: true };
  }

  async function onCallState(msg) {
    const { runtime } = await load();
    if (msg.connected && runtime.wake.active && runtime.wake.tabId !== undefined) {
      await sendToTab(runtime.wake.tabId, { type: 'wake:callState', connected: true });
    }
    return { ok: true };
  }

  /** Ask the WhatsApp tab to list every chat name (it scrolls the list once). */
  async function collectChats(sender) {
    const tabs = await whatsappTabs();
    if (!tabs.length) return { ok: false, error: 'WhatsApp Web tab is not open.' };
    const wa = tabs[0];
    // WhatsApp only draws chat rows while its tab is visible (browsers pause
    // rendering in background tabs), so show it for the few seconds the
    // collection takes, then return to the page that asked.
    const back = sender && sender.tab && sender.tab.id !== wa.id ? sender.tab : null;
    try {
      await api.tabs.update(wa.id, { active: true });
      if (api.windows && wa.windowId !== undefined) await api.windows.update(wa.windowId, { focused: true });
      await sleepMs(400);
    } catch {
      // Best effort: collection may still work if the tab is visible.
    }
    let res;
    try {
      res = await sendToTab(wa.id, { type: 'chats:collect' });
    } finally {
      if (back) {
        try {
          await api.tabs.update(back.id, { active: true });
          if (api.windows && back.windowId !== undefined && back.windowId !== wa.windowId) await api.windows.update(back.windowId, { focused: true });
        } catch {
          // The settings tab may have been closed meanwhile.
        }
      }
    }
    if (!res || !res.ok) {
      const why = res && res.error === 'waking' ? 'A wake-up is running; try again after it ends.'
        : res && res.error === 'not-ready' ? 'WhatsApp Web is not showing your chats yet (logged out or still loading).'
        : 'Could not read the chat list. Reload the WhatsApp tab and try again.';
      return { ok: false, error: why };
    }
    const names = Array.isArray(res.names) ? res.names.filter((n) => typeof n === 'string') : [];
    await onSeenChats({ names });
    return { ok: true, count: names.length };
  }

  async function onSeenChats(msg) {
    if (!Array.isArray(msg.names)) return { ok: false };
    return serial(async () => {
      const { seenChats } = await storage.get('seenChats');
      const list = Array.isArray(seenChats) ? seenChats : [];
      const keys = new Set(list.map(normalizeName));
      for (const n of msg.names.slice(0, 1000)) {
        if (typeof n !== 'string') continue;
        const name = n.trim().slice(0, 200);
        const key = normalizeName(name);
        if (key && !keys.has(key)) {
          keys.add(key);
          list.push(name);
        }
      }
      await storage.set({ seenChats: list.slice(-MAX_SEEN_CHATS) });
      return { ok: true };
    });
  }

  // ---- Health watchdog ------------------------------------------------------
  async function setHealth(status, detail) {
    const { settings, runtime } = await load();
    const prev = runtime.health || {};
    const t = now();
    const changed = prev.status !== status;
    let notifiedAt = prev.notifiedAt || 0;
    if (status !== 'ok' && settings.armed && settings.watchdog.enabled && (changed || t - notifiedAt > HEALTH_RENOTIFY_MS)) {
      const text = {
        'no-tab': 'WhatsApp Web is not open. Open https://web.whatsapp.com and keep the tab open.',
        'logged-out': 'WhatsApp Web is logged out (QR code shown). Scan the QR code to log in again.',
        'no-response': 'The WhatsApp tab is not responding. Reload the WhatsApp Web tab.',
        loading: 'WhatsApp Web is still loading.',
      }[status] || 'WhatsApp Web is not ready (' + status + ').';
      if (await notify('health', 'WA Wake Alert cannot watch WhatsApp', text)) notifiedAt = t;
    }
    if (changed) await log({ type: 'health', detail: status + (detail ? ' ' + detail : '') });
    await saveRuntime((r) => ({ ...r, health: { status, checkedAt: t, notifiedAt: status === 'ok' ? 0 : notifiedAt } }));
    if (changed) await updateBadge();
    return status;
  }

  async function checkHealth() {
    const { settings, runtime } = await load();
    // A wake-up whose tab was closed or reloaded can no longer report
    // "finished": ask the tab whether it is still waking.
    if (runtime.wake.active) {
      const s = runtime.wake.tabId !== undefined ? await sendToTab(runtime.wake.tabId, { type: 'status:query' }) : undefined;
      // Generous upper bound: every attempt may wait for an incoming call to
      // end (90 s) plus search/open/button timeouts on top of ring and gap.
      const e = settings.escalation;
      const maxMs = (e.attempts * (e.ringSeconds + e.gapSeconds + 150) + 300) * 1000;
      const overdue = now() - (runtime.wake.startedAt || 0) > maxMs;
      let outcome = '';
      if (!s || s.waking === false) outcome = 'tab-lost';
      else if (overdue) {
        // Still running far longer than possible: stop it rather than let
        // it call forever while the popup no longer offers Stop.
        await sendToTab(runtime.wake.tabId, { type: 'wake:stop' });
        outcome = 'timed-out';
      }
      if (outcome) {
        await saveRuntime((r) => ({ ...r, wake: { active: false, lastOutcome: outcome } }));
        await log({ type: 'wake', detail: 'finished: ' + outcome });
        await updateBadge();
      }
    }
    if (!settings.armed) return 'disarmed';
    const tabs = await whatsappTabs();
    if (!tabs.length) return setHealth('no-tab');
    let best = 'no-response';
    for (const t of tabs) {
      const s = await sendToTab(t.id, { type: 'status:query' });
      if (!s) continue;
      if (s.state === 'chats') return setHealth('ok');
      if (s.state === 'qr') best = 'logged-out';
      else if (best === 'no-response') best = s.state === 'loading' ? 'loading' : 'unknown-screen';
    }
    return setHealth(best);
  }

  async function onStatus(msg) {
    const map = { chats: 'ok', qr: 'logged-out' };
    if (map[msg.state]) await setHealth(map[msg.state]);
    return { ok: true };
  }

  async function ensureAlarm() {
    if (!api.alarms) return;
    const existing = await api.alarms.get(HEALTH_ALARM);
    if (!existing) await api.alarms.create(HEALTH_ALARM, { periodInMinutes: 1, delayInMinutes: 1 });
  }

  async function init() {
    await serial(async () => {
      const { settings } = await storage.get('settings');
      await storage.set({ settings: normalizeSettings(settings) });
    });
    await ensureAlarm();
    await updateBadge();
  }

  // ---- UI requests --------------------------------------------------------
  async function getState() {
    const data = await load();
    const tabs = await whatsappTabs();
    return {
      settings: data.settings,
      runtime: data.runtime,
      problems: findProblems(data.settings),
      log: data.log.slice(-200),
      seenChats: data.seenChats,
      tabOpen: tabs.length > 0,
    };
  }

  async function setArmed(armed) {
    const s = await saveSettings((cur) => ({ ...cur, armed: Boolean(armed) }));
    await log({ type: s.armed ? 'armed' : 'disarmed' });
    if (s.armed) await checkHealth();
    await updateBadge();
    return { ok: true, armed: s.armed };
  }

  async function selectorReport() {
    const tab = await pickTab();
    if (tab === undefined) return { ok: false, error: 'WhatsApp Web tab is not open.' };
    const res = await sendToTab(tab, { type: 'selectors:report' });
    return res ? { ok: true, report: res.report } : { ok: false, error: 'WhatsApp tab did not respond. Reload it.' };
  }

  async function focusWhatsApp() {
    const tabs = await whatsappTabs();
    if (!tabs.length) {
      await api.tabs.create({ url: WA_URL });
      return;
    }
    await api.tabs.update(tabs[0].id, { active: true });
    if (api.windows && tabs[0].windowId !== undefined) await api.windows.update(tabs[0].windowId, { focused: true });
  }

  /** Router for runtime.onMessage. Only accepts messages from this extension. */
  async function handleMessage(msg, sender) {
    if (!msg || typeof msg.type !== 'string') return { ok: false, error: 'bad-message' };
    if (sender && sender.id && api.runtime.id && sender.id !== api.runtime.id) return { ok: false, error: 'foreign-sender' };
    const url = String(sender?.url || sender?.tab?.url || '');
    const fromWhatsApp = url.startsWith(WA_URL);
    // Safari may omit sender.url for the popup; a sender without tab and URL
    // can only be an extension page (content scripts always have a tab).
    const fromExtensionPage = url.startsWith(api.runtime.getURL('')) || (!sender?.tab && !url);
    if (msg.type.startsWith('wa:') && !fromWhatsApp) return { ok: false, error: 'not-from-whatsapp' };
    if (msg.type.startsWith('ui:') && !fromExtensionPage) return { ok: false, error: 'not-from-extension-page' };
    switch (msg.type) {
      case 'wa:activity':
        return onActivity(msg, sender);
      case 'wa:status':
        return onStatus(msg);
      case 'wa:seenChats':
        return onSeenChats(msg);
      case 'wa:wakeProgress':
        return onWakeProgress(msg);
      case 'wa:callState':
        return onCallState(msg);
      case 'ui:getState':
        return getState();
      case 'ui:setArmed':
        return setArmed(msg.armed);
      case 'ui:stop':
        return stopWake('user');
      case 'ui:testWake':
        return startWake({ contactName: 'Test wake-up', kind: 'test', test: true });
      case 'ui:checkHealth':
        return { ok: true, status: await checkHealth() };
      case 'ui:selectorReport':
        return selectorReport();
      case 'ui:focusWhatsApp':
        await focusWhatsApp();
        return { ok: true };
      case 'ui:clearLog':
        await serial(() => storage.set({ log: [] }));
        return { ok: true };
      case 'ui:collectChats':
        return collectChats(sender);
      case 'ui:clearSeen':
        await serial(() => storage.set({ seenChats: [] }));
        return { ok: true };
      default:
        return { ok: false, error: 'unknown-message' };
    }
  }

  return {
    init,
    ensureAlarm,
    handleMessage,
    checkHealth,
    updateBadge,
    focusWhatsApp,
    startWake,
    stopWake,
    load,
  };
}
