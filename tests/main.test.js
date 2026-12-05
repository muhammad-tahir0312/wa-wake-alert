// Content-script entry point: observes the DOM and talks to the service worker.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { createChromeMock } from './helpers/chrome-mock.js';
import { mount, setUnread, fixture } from './helpers/fixtures.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let chrome;
let onMessage;
const outbox = [];

beforeAll(async () => {
  mount('chat-list.html');
  chrome = createChromeMock();
  // Plain functions (not vi.fn) so per-test mock resets keep the history.
  chrome.runtime.onMessage.addListener = (fn) => (onMessage = fn);
  chrome.runtime.sendMessage = async (m) => {
    outbox.push(m);
  };
  vi.stubGlobal('chrome', chrome);
  await import('./helpers/load-content.js');
  globalThis.WAWA.settleMs = 0; // skip the 10 s post-load settle window
  await import('../extension/content/main.js');
});

const sentOfType = (type) => outbox.filter((m) => m.type === type);

describe('content main', () => {
  it('reports status and seen chat names on start, without activity', () => {
    expect(sentOfType('wa:status')[0]).toEqual({ type: 'wa:status', state: 'chats' });
    expect(sentOfType('wa:seenChats')[0].names).toContain('Alice (Manager)');
    expect(sentOfType('wa:activity')).toEqual([]);
  });

  it('reports a new unread message via the MutationObserver', async () => {
    setUnread('alice', 1, 'Please call');
    await wait(600);
    expect(sentOfType('wa:activity')).toEqual([
      { type: 'wa:activity', chatName: 'Alice (Manager)', kind: 'message', preview: 'Please call', source: 'chat-list' },
    ]);
  });

  it('reports an incoming call without touching it', async () => {
    let clicked = false;
    document.body.insertAdjacentHTML('beforeend', fixture('incoming-call.html'));
    document.querySelectorAll('[role="dialog"] button').forEach((b) => b.addEventListener('click', () => (clicked = true)));
    await wait(600);
    expect(sentOfType('wa:activity').at(-1)).toMatchObject({ chatName: 'Bob (Calls only)', kind: 'call', source: 'incoming-call' });
    expect(clicked).toBe(false);
    document.querySelector('[aria-label="Incoming voice call"]').remove();
  });

  it('answers status queries and the selector report', () => {
    const respond = vi.fn();
    onMessage({ type: 'status:query' }, {}, respond);
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ state: 'chats', hasChatList: true, waking: false }));
    const r2 = vi.fn();
    onMessage({ type: 'selectors:report' }, {}, r2);
    expect(r2.mock.calls[0][0].report.chatList).toBe('#pane-side');
  });

  it('starts and stops a wake-up on request', async () => {
    const respond = vi.fn();
    onMessage({ type: 'wake:start', config: { target: 'Nobody Here', action: 'call', attempts: 1, gapMs: 10000, ringMs: 10000, soundSeconds: 0 } }, {}, respond);
    expect(respond).toHaveBeenCalledWith({ started: true });
    const again = vi.fn();
    onMessage({ type: 'wake:start', config: { target: 'x' } }, {}, again);
    expect(again).toHaveBeenCalledWith({ started: false });
    onMessage({ type: 'wake:stop' }, {}, vi.fn());
    await wait(50);
    expect(sentOfType('wa:wakeProgress').at(-1)).toMatchObject({ phase: 'finished', detail: 'stopped' });
  });
});
