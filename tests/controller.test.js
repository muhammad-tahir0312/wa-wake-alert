import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createController, HEALTH_ALARM } from '../extension/lib/controller.js';
import { createChromeMock, WA_SENDER, UI_SENDER } from './helpers/chrome-mock.js';

const BASE = {
  armed: true,
  target: { name: 'My 2nd phone', action: 'both', messageText: 'Wake! {contact}' },
  watched: [{ name: 'Alice (Manager)' }, { name: 'Ops Group', keywords: ['down'] }],
  escalation: { attempts: 2, gapSeconds: 30, ringSeconds: 20 },
  cooldownMinutes: 10,
};

function setup({ settings = BASE, tabs = [{ id: 7, windowId: 1, url: 'https://web.whatsapp.com/' }], responder } = {}) {
  let t = new Date(2026, 0, 15, 3, 0).getTime();
  const sent = [];
  const chrome = createChromeMock({
    tabs,
    tabResponder: (tabId, msg) => {
      sent.push({ tabId, msg });
      if (responder) return responder(tabId, msg);
      if (msg.type === 'wake:start') return { started: true };
      if (msg.type === 'status:query') return { state: 'chats', hasChatList: true };
      return { ok: true };
    },
  });
  chrome._store().settings = settings;
  const c = createController(chrome, { now: () => t });
  return { c, chrome, sent, advance: (ms) => (t += ms) };
}

describe('controller', () => {
  let env;
  beforeEach(() => {
    env = setup();
  });

  it('init normalises settings, creates the health alarm and sets the badge', async () => {
    await env.c.init();
    expect(env.chrome.alarms.create).toHaveBeenCalledWith(HEALTH_ALARM, expect.objectContaining({ periodInMinutes: 1 }));
    expect(env.chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: 'ON' });
    expect(env.chrome._store().settings.schemaVersion).toBe(2);
  });

  it('starts a wake-up in the reporting tab when a watched contact messages', async () => {
    const r = await env.c.handleMessage({ type: 'wa:activity', chatName: 'alice (manager)', kind: 'message', preview: 'private text' }, WA_SENDER);
    expect(r).toMatchObject({ ok: true, trigger: true });
    const start = env.sent.find((s) => s.msg.type === 'wake:start');
    expect(start.tabId).toBe(7);
    expect(start.msg.config).toMatchObject({
      target: 'My 2nd phone', action: 'both', messageText: 'Wake! Alice (Manager)', attempts: 2, gapMs: 30000, ringMs: 20000,
    });
    const store = env.chrome._store();
    expect(store.runtime.wake).toMatchObject({ active: true, contact: 'Alice (Manager)', tabId: 7 });
    expect(env.chrome.notifications.create).toHaveBeenCalled();
    expect(env.chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: 'WAKE' });
    // privacy: message text never stored
    expect(JSON.stringify(store)).not.toContain('private text');
  });

  it('does not log activity for chats that are not watched', async () => {
    await env.c.handleMessage({ type: 'wa:activity', chatName: 'Random Person', kind: 'message', preview: 'hi' }, WA_SENDER);
    expect(env.chrome._store().log).toBeUndefined();
    expect(env.sent).toEqual([]);
  });

  it('logs ignored events with a reason and applies the cooldown', async () => {
    await env.c.handleMessage({ type: 'wa:activity', chatName: 'Ops Group', kind: 'message', preview: 'lunch' }, WA_SENDER);
    expect(env.chrome._store().log.at(-1)).toMatchObject({ type: 'ignored', chat: 'Ops Group', detail: 'message: no-keyword' });
    await env.c.handleMessage({ type: 'wa:activity', chatName: 'Alice (Manager)', kind: 'call' }, WA_SENDER);
    await env.c.handleMessage({ type: 'wa:wakeProgress', phase: 'finished', detail: 'answered' }, WA_SENDER);
    // The same call reported again right away is one event: not logged twice.
    const logLen = env.chrome._store().log.length;
    const again = await env.c.handleMessage({ type: 'wa:activity', chatName: 'Alice (Manager)', kind: 'call' }, WA_SENDER);
    expect(again.reason).toBe('duplicate');
    expect(env.chrome._store().log.length).toBe(logLen);
    // A message inside the cooldown is held back.
    env.advance(3 * 60_000);
    const msg = await env.c.handleMessage({ type: 'wa:activity', chatName: 'Alice (Manager)', kind: 'message', preview: 'hi' }, WA_SENDER);
    expect(msg.reason).toBe('cooldown');
    // A repeat CALL after the wake-up finished gets past the cooldown.
    const repeat = await env.c.handleMessage({ type: 'wa:activity', chatName: 'Alice (Manager)', kind: 'call' }, WA_SENDER);
    expect(repeat.trigger).toBe(true);
    await env.c.handleMessage({ type: 'wa:wakeProgress', phase: 'finished', detail: 'answered' }, WA_SENDER);
    env.advance(11 * 60_000);
    const later = await env.c.handleMessage({ type: 'wa:activity', chatName: 'Alice (Manager)', kind: 'message', preview: 'hi' }, WA_SENDER);
    expect(later.trigger).toBe(true);
  });

  it('rejects wa: messages from non-WhatsApp senders and ui: messages from web pages', async () => {
    expect(await env.c.handleMessage({ type: 'wa:activity', chatName: 'Alice (Manager)' }, UI_SENDER)).toMatchObject({ error: 'not-from-whatsapp' });
    expect(await env.c.handleMessage({ type: 'ui:testWake' }, WA_SENDER)).toMatchObject({ error: 'not-from-extension-page' });
    expect(await env.c.handleMessage({ type: 'ui:getState' }, { ...UI_SENDER, id: 'other' })).toMatchObject({ error: 'foreign-sender' });
    expect(await env.c.handleMessage(null, UI_SENDER)).toMatchObject({ ok: false });
    expect(await env.c.handleMessage({ type: 'nope' }, UI_SENDER)).toMatchObject({ error: 'unknown-message' });
  });

  it('Stop tells every WhatsApp tab to stop and clears the wake state', async () => {
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    expect(env.chrome._store().runtime.wake.active).toBe(true);
    await env.c.handleMessage({ type: 'ui:stop' }, UI_SENDER);
    expect(env.sent.some((s) => s.msg.type === 'wake:stop')).toBe(true);
    expect(env.chrome._store().runtime.wake.active).toBe(false);
  });

  it('test wake-up does not set a cooldown', async () => {
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    expect(env.chrome._store().runtime.lastTriggered).toEqual({});
    expect(env.chrome._store().log.at(-1)).toMatchObject({ type: 'test' });
  });

  it('reports an error when no WhatsApp tab is open', async () => {
    env = setup({ tabs: [] });
    const r = await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    expect(r).toMatchObject({ ok: false });
    expect(env.chrome._store().log.at(-1)).toMatchObject({ type: 'error', detail: 'no-whatsapp-tab' });
  });

  it('relays "answered" from a separate call window to the wake tab', async () => {
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    await env.c.handleMessage({ type: 'wa:callState', connected: true }, { ...WA_SENDER, tab: { id: 9, url: 'https://web.whatsapp.com/' } });
    expect(env.sent.at(-1)).toEqual({ tabId: 7, msg: { type: 'wake:callState', connected: true } });
  });

  it('asks other WhatsApp windows to hang up if the wake tab could not', async () => {
    env = setup({ tabs: [{ id: 7, url: 'https://web.whatsapp.com/' }, { id: 9, url: 'https://web.whatsapp.com/' }] });
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    await env.c.handleMessage({ type: 'wa:wakeProgress', phase: 'hangup-failed', detail: 'no-end-button' }, WA_SENDER);
    expect(env.sent.filter((s) => s.msg.type === 'call:hangup').map((s) => s.tabId)).toEqual([9]);
  });

  it('stores seen chat names deduplicated and capped', async () => {
    await env.c.handleMessage({ type: 'wa:seenChats', names: ['Alice (Manager)', 'alice (manager)', 'Ops Group', 42] }, WA_SENDER);
    expect(env.chrome._store().seenChats).toEqual(['Alice (Manager)', 'Ops Group']);
    const many = Array.from({ length: 400 }, (_, i) => `Chat ${i}`);
    for (let i = 0; i < 4; i++) await env.c.handleMessage({ type: 'wa:seenChats', names: many.map((n) => n + '-' + i) }, WA_SENDER);
    expect(env.chrome._store().seenChats.length).toBe(1000);
  });

  it('collects every chat name from the WhatsApp tab on request', async () => {
    env.chrome.tabs.query = async () => [{ id: 7, url: 'https://web.whatsapp.com/' }];
    env.chrome.tabs.sendMessage = async (_id, m) => (m.type === 'chats:collect' ? { ok: true, names: ['Alice (Manager)', 'Zed Far Down', 'Ops Group'] } : undefined);
    const res = await env.c.handleMessage({ type: 'ui:collectChats' }, UI_SENDER);
    expect(res).toEqual({ ok: true, count: 3 });
    expect(env.chrome._store().seenChats).toEqual(expect.arrayContaining(['Zed Far Down']));
  });

  it('shows the WhatsApp tab while collecting, then returns to the settings tab', async () => {
    env.chrome.tabs.query = async () => [{ id: 7, windowId: 1, url: 'https://web.whatsapp.com/' }];
    env.chrome.tabs.sendMessage = async () => ({ ok: true, names: ['A'] });
    const update = vi.fn(async () => ({}));
    env.chrome.tabs.update = update;
    await env.c.handleMessage({ type: 'ui:collectChats' }, { ...UI_SENDER, tab: { id: 3, windowId: 1 } });
    expect(update.mock.calls.map((c) => c[0])).toEqual([7, 3]);
  });

  it('brings the WhatsApp tab to the front before starting a wake-up', async () => {
    const order = [];
    env.chrome.tabs.update = vi.fn(async (id) => {
      order.push('show:' + id);
      return { id, windowId: 1 };
    });
    const realSend = env.chrome.tabs.sendMessage;
    env.chrome.tabs.sendMessage = vi.fn(async (id, m) => {
      if (m.type === 'wake:start') order.push('start:' + id);
      return realSend ? realSend(id, m) : m.type === 'wake:start' ? { started: true } : { hasChatList: true };
    });
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    const show = order.findIndex((x) => x.startsWith('show:'));
    const start = order.findIndex((x) => x.startsWith('start:'));
    expect(start).toBeGreaterThan(-1);
    expect(show).toBeGreaterThan(-1);
    expect(show).toBeLessThan(start);
  });

  it('explains why collecting failed', async () => {
    env.chrome.tabs.query = async () => [];
    expect((await env.c.handleMessage({ type: 'ui:collectChats' }, UI_SENDER)).ok).toBe(false);
    env.chrome.tabs.query = async () => [{ id: 7, url: 'https://web.whatsapp.com/' }];
    env.chrome.tabs.sendMessage = async () => ({ ok: false, error: 'waking' });
    expect((await env.c.handleMessage({ type: 'ui:collectChats' }, UI_SENDER)).error).toMatch(/wake-up is running/);
  });

  it('setArmed toggles the badge and logs', async () => {
    await env.c.handleMessage({ type: 'ui:setArmed', armed: false }, UI_SENDER);
    expect(env.chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: 'OFF' });
    expect(env.chrome._store().log.at(-1).type).toBe('disarmed');
  });

  it('getState returns problems and the log', async () => {
    const s = await env.c.handleMessage({ type: 'ui:getState' }, UI_SENDER);
    expect(s.problems).toEqual([]);
    expect(s.tabOpen).toBe(true);
  });
});

describe('health watchdog', () => {
  it('notifies once when the tab is missing, then again only after 30 min', async () => {
    const env = setup({ tabs: [] });
    expect(await env.c.checkHealth()).toBe('no-tab');
    expect(env.chrome.notifications.create).toHaveBeenCalledTimes(1);
    env.advance(60_000);
    await env.c.checkHealth();
    expect(env.chrome.notifications.create).toHaveBeenCalledTimes(1);
    env.advance(31 * 60_000);
    await env.c.checkHealth();
    expect(env.chrome.notifications.create).toHaveBeenCalledTimes(2);
    expect(env.chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '!' });
  });
  it('detects logged out (QR) and non-responding tabs', async () => {
    let env = setup({ responder: () => ({ state: 'qr' }) });
    expect(await env.c.checkHealth()).toBe('logged-out');
    env = setup({ responder: () => undefined });
    expect(await env.c.checkHealth()).toBe('no-response');
  });
  it('is ok when logged in and silent when disarmed', async () => {
    let env = setup();
    expect(await env.c.checkHealth()).toBe('ok');
    expect(env.chrome.notifications.create).not.toHaveBeenCalled();
    env = setup({ settings: { ...BASE, armed: false }, tabs: [] });
    expect(await env.c.checkHealth()).toBe('disarmed');
  });
  it('clears a stale wake-up whose tab disappeared', async () => {
    const env = setup();
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    env.advance(60 * 60_000);
    await env.c.checkHealth();
    expect(env.chrome._store().runtime.wake).toMatchObject({ active: false, lastOutcome: 'timed-out' });
  });
  it('keeps a long wake-up that the tab still reports as running, and stops a runaway one', async () => {
    const env = setup({ responder: (_id, msg) => (msg.type === 'wake:start' ? { started: true } : { state: 'chats', hasChatList: true, waking: true }) });
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    env.advance(6 * 60_000); // e.g. attempts that waited for an incoming call to end
    await env.c.checkHealth();
    expect(env.chrome._store().runtime.wake.active).toBe(true);
    expect(env.sent.some((s) => s.msg.type === 'wake:stop')).toBe(false);
    env.advance(60 * 60_000);
    await env.c.checkHealth();
    expect(env.chrome._store().runtime.wake).toMatchObject({ active: false, lastOutcome: 'timed-out' });
    expect(env.sent.some((s) => s.tabId === 7 && s.msg.type === 'wake:stop')).toBe(true);
  });
  it('a badge failure does not fail a wake-up that started', async () => {
    const env = setup();
    env.chrome.action.setBadgeText.mockRejectedValue(new Error('badge unavailable'));
    expect(await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER)).toEqual({ ok: true });
  });
  it('retries notifications with basic options (Firefox)', async () => {
    const env = setup({ tabs: [] });
    env.chrome.notifications.create.mockRejectedValueOnce(new Error('unsupported property'));
    await env.c.checkHealth();
    expect(env.chrome.notifications.create).toHaveBeenCalledTimes(2);
    expect(env.chrome.notifications.create.mock.calls[1][1]).not.toHaveProperty('requireInteraction');
  });
  it('clears the wake state when the wake tab was reloaded mid wake-up', async () => {
    const env = setup({ responder: (_id, msg) => (msg.type === 'wake:start' ? { started: true } : { state: 'chats', hasChatList: true, waking: false }) });
    await env.c.handleMessage({ type: 'ui:testWake' }, UI_SENDER);
    expect(env.chrome._store().runtime.wake.active).toBe(true);
    await env.c.checkHealth();
    expect(env.chrome._store().runtime.wake).toMatchObject({ active: false, lastOutcome: 'tab-lost' });
  });
  it('accepts popup messages without sender URL (Safari) but not from tabs', async () => {
    const env = setup();
    expect(await env.c.handleMessage({ type: 'ui:getState' }, { id: 'test-extension-id' })).toHaveProperty('settings');
    expect(await env.c.handleMessage({ type: 'ui:getState' }, { id: 'test-extension-id', tab: { id: 3 } })).toMatchObject({ ok: false });
  });
  it('works without chrome.notifications (Safari)', async () => {
    const env = setup({ tabs: [] });
    delete env.chrome.notifications;
    await expect(env.c.checkHealth()).resolves.toBe('no-tab');
  });
});

describe('background.js wiring', () => {
  it('registers listeners synchronously', async () => {
    const chrome = createChromeMock();
    vi.stubGlobal('chrome', chrome);
    await import('../extension/background.js');
    expect(chrome.runtime.onMessage.addListener).toHaveBeenCalledTimes(1);
    expect(chrome.alarms.get).toHaveBeenCalled(); // ensureAlarm on every worker start
    expect(chrome.alarms.onAlarm.addListener).toHaveBeenCalledTimes(1);
    expect(chrome.runtime.onInstalled.addListener).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
