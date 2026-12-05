import { describe, it, expect, beforeEach } from 'vitest';
import { WAWA } from './helpers/load-content.js';
import { mount, setUnread, fixture } from './helpers/fixtures.js';
import { normalizeName } from '../extension/lib/text.js';

const { detector, selectors } = WAWA;

describe('selectors', () => {
  beforeEach(() => mount('chat-list.html'));
  it('resolve the key elements in the fixture', () => {
    const r = selectors.report();
    for (const key of ['chatList', 'chatRow', 'rowTitle', 'searchBox', 'openChatHeader', 'composer', 'voiceCallButton']) {
      expect(r[key], key).toBeTruthy();
    }
    expect(r.qrCode).toBeNull();
  });
  it('throws on unknown keys and tolerates unsupported selectors', () => {
    expect(() => selectors.q('nope')).toThrow();
    expect(selectors.q('incomingCall')).toBeNull();
  });
  it('content normalizeName matches the module version', () => {
    for (const s of ['  Alice‎ (Manager) ', 'ÉLAN  x', '‫group‬']) {
      expect(WAWA.normalizeName(s)).toBe(normalizeName(s));
    }
  });
});

describe('app state', () => {
  it('detects logged-in, QR and unknown', () => {
    mount('chat-list.html');
    expect(detector.getAppState()).toBe('chats');
    mount('qr.html');
    expect(detector.getAppState()).toBe('qr');
    document.body.textContent = '';
    expect(detector.getAppState()).toBe('unknown');
  });
  it('parses the title counter', () => {
    expect(detector.parseTitleCount('(3) WhatsApp')).toBe(3);
    expect(detector.parseTitleCount('WhatsApp')).toBe(0);
  });
});

describe('readRows', () => {
  beforeEach(() => mount('chat-list.html'));
  it('reads names, unread, preview and visual order', () => {
    const rows = detector.readRows();
    expect(rows.map((r) => r.name)).toEqual(['Alice (Manager)', 'Ops Group', 'Bob (Calls only)', 'My 2nd phone', 'My 2nd phone (old)']);
    expect(rows[0]).toMatchObject({ unread: 0, preview: 'See you tomorrow', time: '10:41', missedCall: false, position: 0 });
    expect(rows[2]).toMatchObject({ name: 'Bob (Calls only)', unread: 1, preview: 'Thanks!' });
  });
  it('detects missed calls by text and by icon', () => {
    setUnread('alice', 1, 'Missed voice call');
    expect(detector.readRows()[0].missedCall).toBe(true);
    setUnread('alice', 1, 'ok');
    const icon = document.createElement('span');
    icon.setAttribute('data-icon', 'miss-call');
    document.querySelector('[data-fixture="alice"]').appendChild(icon);
    expect(detector.readRows()[0].missedCall).toBe(true);
  });
});

describe('tracker', () => {
  beforeEach(() => mount('chat-list.html'));
  it('uses the first scan as a baseline', () => {
    const t = detector.createTracker();
    expect(t.update(detector.readRows())).toEqual([]);
    expect(t.baselined).toBe(true);
  });
  it('fires on unread increase only', () => {
    const t = detector.createTracker();
    t.update(detector.readRows());
    setUnread('alice', 1, 'Are you awake?');
    expect(t.update(detector.readRows())).toEqual([
      { chatName: 'Alice (Manager)', kind: 'message', preview: 'Are you awake?', source: 'chat-list' },
    ]);
    // same count again: nothing
    expect(t.update(detector.readRows())).toEqual([]);
    // preview change (e.g. my own reply) without unread change: nothing
    setUnread('ops', 0, 'You: on it');
    expect(t.update(detector.readRows())).toEqual([]);
    // read on phone, then new message
    setUnread('alice', 0);
    expect(t.update(detector.readRows())).toEqual([]);
    setUnread('alice', 1, 'Missed voice call');
    expect(t.update(detector.readRows())[0]).toMatchObject({ chatName: 'Alice (Manager)', kind: 'call' });
  });
  it('does not fire when rows disappear and reappear (search filtering)', () => {
    const t = detector.createTracker();
    t.update(detector.readRows());
    const bob = document.querySelector('[data-fixture="bob"]');
    const parent = bob.parentElement;
    bob.remove();
    expect(t.update(detector.readRows())).toEqual([]);
    parent.appendChild(bob);
    expect(t.update(detector.readRows())).toEqual([]);
  });
  it('fires for new rows near the top unless suppressed', () => {
    const t = detector.createTracker();
    t.update(detector.readRows());
    const grid = document.querySelector('[role="grid"]');
    const make = (name, y) => {
      const r = document.createElement('div');
      r.setAttribute('role', 'listitem');
      r.style.transform = `translateY(${y}px)`;
      const cell = document.createElement('div');
      cell.setAttribute('role', 'gridcell');
      const title = document.createElement('span');
      title.setAttribute('title', name);
      title.textContent = name;
      cell.appendChild(title);
      const second = document.createElement('div');
      const badge = document.createElement('span');
      badge.setAttribute('aria-label', '1 unread message');
      second.appendChild(badge);
      r.append(cell, second);
      grid.appendChild(r);
    };
    make('Dana (New)', -72);
    expect(t.update(detector.readRows(), { suppressNewRows: true })).toEqual([]);
    make('Eve (New)', -144);
    expect(t.update(detector.readRows())).toMatchObject([{ chatName: 'Eve (New)', kind: 'message' }]);
    make('Old Unread Far Down', 10000);
    expect(t.update(detector.readRows())).toEqual([]);
  });
  it('keeps top positions when one row is off the grid (mid-animation)', () => {
    document.querySelector('[data-fixture="ops"]').style.transform = 'translateY(70px)';
    document.querySelector('[data-fixture="bob"]').style.transform = 'translateY(150px)';
    expect(detector.readRows().map((r) => r.position)).toEqual([0, 1, 2, 3, 4]);
  });
  it('does not fire for never-seen unread rows revealed by scrolling down', () => {
    const t = detector.createTracker();
    t.update(detector.readRows());
    // The user scrolled: only rows far down the list are rendered now.
    const grid = document.querySelector('[role="grid"]');
    for (const r of Array.from(grid.children)) r.remove();
    for (const [i, name] of ['Far Chat A', 'Far Chat B'].entries()) {
      const r = document.createElement('div');
      r.setAttribute('role', 'listitem');
      r.style.transform = `translateY(${7200 + i * 72}px)`;
      const title = document.createElement('span');
      title.setAttribute('title', name);
      title.textContent = name;
      const badge = document.createElement('span');
      badge.setAttribute('aria-label', '3 unread messages');
      r.append(title, badge);
      grid.appendChild(r);
    }
    expect(detector.readRows().map((r) => r.position)).toEqual([100, 101]);
    expect(t.update(detector.readRows())).toEqual([]);
  });
  it('reports each incoming call once, with the caller name', () => {
    const t = detector.createTracker();
    document.body.insertAdjacentHTML('beforeend', fixture('incoming-call.html'));
    const inc = detector.readIncomingCall();
    expect(inc).toEqual({ callerName: 'Bob (Calls only)' });
    expect(t.updateIncoming(inc)).toEqual([{ chatName: 'Bob (Calls only)', kind: 'call', preview: '', source: 'incoming-call' }]);
    expect(t.updateIncoming(detector.readIncomingCall())).toEqual([]);
    expect(t.updateIncoming(null)).toEqual([]);
    expect(t.updateIncoming(inc)).toHaveLength(1);
  });
  it('records without firing during the settle window after load', () => {
    let t = 1000;
    const tr = detector.createTracker({ settleMs: 10000, now: () => t });
    tr.update(detector.readRows());
    setUnread('alice', 2, 'synced late');
    expect(tr.update(detector.readRows())).toEqual([]);
    t += 11000;
    setUnread('alice', 3, 'new');
    expect(tr.update(detector.readRows())).toHaveLength(1);
  });
  it('remembers display names it has seen', () => {
    const t = detector.createTracker();
    t.update(detector.readRows());
    expect(t.seenNames()).toContain('Ops Group');
  });
});

describe('isCallConnected', () => {
  beforeEach(() => mount('chat-list.html'));
  it('is false with no call UI, false while ringing, true with a duration', () => {
    expect(detector.isCallConnected()).toBe(false);
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    const status = document.createElement('span');
    status.textContent = 'Ringing';
    const end = document.createElement('button');
    end.setAttribute('aria-label', 'End call');
    box.append(status, end);
    document.body.appendChild(box);
    expect(detector.isCallConnected()).toBe(false);
    status.textContent = '0:07';
    expect(detector.isCallConnected()).toBe(true);
  });
});
