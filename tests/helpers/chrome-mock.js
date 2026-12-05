import { vi } from 'vitest';

/** Minimal in-memory mock of the chrome.* APIs the extension uses. */
export function createChromeMock({ tabs = [], tabResponder } = {}) {
  let store = {};
  const listeners = { changed: [] };
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const chrome = {
    _store: () => store,
    _tabs: tabs,
    runtime: {
      id: 'test-extension-id',
      getURL: (p) => 'chrome-extension://test-extension-id/' + p,
      sendMessage: vi.fn(async () => undefined),
      onMessage: { addListener: vi.fn() },
      onInstalled: { addListener: vi.fn() },
      onStartup: { addListener: vi.fn() },
    },
    storage: {
      local: {
        get: vi.fn(async (keys) => {
          const list = keys === undefined || keys === null ? Object.keys(store) : Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) if (k in store) out[k] = clone(store[k]);
          return out;
        }),
        set: vi.fn(async (obj) => {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: store[k], newValue: clone(v) };
            store[k] = clone(v);
          }
          listeners.changed.forEach((l) => l(changes, 'local'));
        }),
        clear: vi.fn(async () => {
          store = {};
        }),
      },
      onChanged: { addListener: vi.fn((l) => listeners.changed.push(l)) },
    },
    tabs: {
      query: vi.fn(async () => tabs.map((t) => ({ ...t }))),
      sendMessage: vi.fn(async (tabId, msg) => (tabResponder ? tabResponder(tabId, msg) : undefined)),
      update: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
    },
    windows: { update: vi.fn(async () => ({})) },
    action: {
      setBadgeText: vi.fn(async () => {}),
      setBadgeBackgroundColor: vi.fn(async () => {}),
      setTitle: vi.fn(async () => {}),
    },
    alarms: {
      get: vi.fn(async () => undefined),
      create: vi.fn(async () => {}),
      onAlarm: { addListener: vi.fn() },
    },
    notifications: {
      create: vi.fn(async () => 'id'),
      clear: vi.fn(async () => true),
      onClicked: { addListener: vi.fn() },
    },
  };
  return chrome;
}

export const WA_SENDER = { id: 'test-extension-id', url: 'https://web.whatsapp.com/', tab: { id: 7, url: 'https://web.whatsapp.com/' } };
export const UI_SENDER = { id: 'test-extension-id', url: 'chrome-extension://test-extension-id/popup/popup.html' };
