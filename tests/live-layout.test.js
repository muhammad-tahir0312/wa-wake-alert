import { describe, it, expect, beforeEach } from 'vitest';
import { WAWA } from './helpers/load-content.js';
import { mount } from './helpers/fixtures.js';
import { normalizeName, sameName } from '../extension/lib/text.js';

// Regressions found by checking the selectors against live WhatsApp Web
// (Dec 2026). Names below are placeholders.
const { actions, detector } = WAWA;

describe('emoji names', () => {
  it('ignores emoji variation selectors (title attribute drops U+FE0F)', () => {
    expect(sameName('Night owl ❤️', 'Night owl ❤')).toBe(true);
    expect(WAWA.sameName('Night owl ❤️', 'Night owl ❤')).toBe(true);
    expect(WAWA.normalizeName('A️B')).toBe(normalizeName('A️B'));
  });
  it('reads emoji rendered as <img alt> in a name element', () => {
    const span = document.createElement('span');
    span.innerHTML = 'Night owl <img alt="❤️" src="data:,">';
    expect(WAWA.elementName(span)).toBe('Night owl ❤️');
  });
});

describe('live header layout', () => {
  beforeEach(() => mount('chat-list.html'));
  it('reads the chat name, not the "last seen" subtitle', () => {
    const header = document.querySelector('#main header');
    header.querySelector('span[title]').setAttribute('title', 'last seen today at 6:06 PM');
    header.querySelector('span[dir="auto"]').innerHTML = 'Night owl <img alt="❤️" src="data:,">';
    expect(actions.openChatName()).toBe('Night owl ❤️');
    expect(actions.isTargetOpen('Night owl ❤️')).toBe(true);
    expect(actions.isTargetOpen('last seen today at 6:06 PM')).toBe(false);
  });
  it('finds an emoji-named row whose title lacks U+FE0F', () => {
    const t = document.querySelector('[data-fixture="target"] span[dir="auto"]');
    t.setAttribute('title', 'Night owl ❤');
    t.innerHTML = 'Night owl <img alt="❤️" src="data:,">';
    const rows = detector.readRows();
    expect(rows.some((r) => sameName(r.name, 'Night owl ❤️'))).toBe(true);
  });
  it('detects a missed call from an <svg><title> icon', () => {
    const r = document.querySelector('[data-fixture="alice"]');
    r.lastElementChild.insertAdjacentHTML('afterbegin', '<svg><title>wds-ic-call-missed</title></svg>');
    const alice = detector.readRows().find((x) => x.name === 'Alice (Manager)');
    expect(alice.missedCall).toBe(true);
  });
});

describe('live search behaviour', () => {
  beforeEach(() => mount('chat-list.html'));
  it('searches by the text part of an emoji name', () => {
    expect(actions.searchQuery('Night owl ❤️')).toBe('Night owl');
    expect(actions.searchQuery('❤️')).toBe('❤️');
    expect(actions.searchQuery('Alice (Manager)')).toBe('Alice (Manager)');
  });
  it('ignores "Messages" search hits that show the target as sender', () => {
    const hit = document.querySelector('[data-fixture="target"]').cloneNode(true);
    hit.removeAttribute('data-fixture');
    hit.firstElementChild.setAttribute('data-testid', 'chatlist-message-ABC123');
    document.querySelector('[role="grid"]').appendChild(hit);
    expect(actions.isMessageResult(hit)).toBe(true);
    expect(actions.isMessageResult(document.querySelector('[data-fixture="target"]'))).toBe(false);
    expect(detector.readRows().filter((r) => r.name === 'My 2nd phone')).toHaveLength(1);
  });
});

describe('live chat-list fallbacks', () => {
  beforeEach(() => mount('chat-list.html'));
  it('reads an unread count from a bare number bubble in the second line', () => {
    const r = document.querySelector('[data-fixture="alice"]');
    r.lastElementChild.setAttribute('data-testid', 'cell-frame-secondary');
    r.lastElementChild.insertAdjacentHTML('beforeend', '<div><span>3</span></div>');
    expect(detector.readRows().find((x) => x.name === 'Alice (Manager)').unread).toBe(3);
  });
  it('does not mistake a numeric message preview for an unread badge', () => {
    const r = document.querySelector('[data-fixture="alice"]');
    r.lastElementChild.setAttribute('data-testid', 'cell-frame-secondary');
    const p = r.querySelector('[data-testid="last-msg-status"] span[title]');
    p.setAttribute('title', '42');
    p.textContent = '42';
    expect(detector.readRows().find((x) => x.name === 'Alice (Manager)').unread).toBe(0);
  });
  it('treats the live "callback" phone icon as a missed call', () => {
    const r = document.querySelector('[data-fixture="ops"]');
    r.lastElementChild.insertAdjacentHTML('afterbegin', '<svg><title>ic-phone-callback-filled</title></svg>');
    expect(detector.readRows().find((x) => x.name === 'Ops Group').missedCall).toBe(true);
  });
  it('collects names (falls back to the rendered rows without layout)', async () => {
    const names = await detector.collectChatNames({ stepDelayMs: 0 });
    expect(names).toEqual(expect.arrayContaining(['Alice (Manager)', 'My 2nd phone', 'Ops Group']));
  });
});

describe('call detection without an unread increase', () => {
  const T0 = 1_000_000;
  function rowsWith(preview, time, unread = 0) {
    return [{ name: 'Alice (Manager)', unread, time, preview, missedCall: /missed/i.test(preview), position: 0 }];
  }
  it('fires a call when a watched row newly shows a missed call, even with no unread change', () => {
    const tr = detector.createTracker({ now: () => T0 });
    tr.update(rowsWith('Hi', '8:26 PM', 0));
    expect(tr.update(rowsWith('Missed voice call', '8:28 PM', 0))).toMatchObject([{ chatName: 'Alice (Manager)', kind: 'call' }]);
    // re-render of the same missed call: no repeat
    expect(tr.update(rowsWith('Missed voice call', '8:28 PM', 0))).toEqual([]);
    // a second missed call two minutes later fires again
    expect(tr.update(rowsWith('Missed voice call', '8:30 PM', 0))).toHaveLength(1);
  });
  it('fires once when the missed call also raises the unread count', () => {
    const tr = detector.createTracker({ now: () => T0 });
    tr.update(rowsWith('Hi', '8:26 PM', 1));
    expect(tr.update(rowsWith('Missed voice call', '8:28 PM', 2))).toHaveLength(1);
  });
  it('does not fire at midnight when "8:30 PM" becomes "Yesterday"', () => {
    const tr = detector.createTracker({ now: () => T0 });
    tr.update(rowsWith('Missed voice call', '8:30 PM', 0));
    expect(tr.update(rowsWith('Missed voice call', 'Yesterday', 0))).toEqual([]);
  });
  it('does not fire for a missed call already there at load', () => {
    const tr = detector.createTracker({ now: () => T0 });
    expect(tr.update(rowsWith('Missed voice call', '8:30 PM', 0))).toEqual([]);
    expect(tr.update(rowsWith('Missed voice call', '8:30 PM', 0))).toEqual([]);
  });
  it('reads "Missed voice call" anywhere in the second line', () => {
    mount('chat-list.html');
    const r = document.querySelector('[data-fixture="ops"]');
    r.lastElementChild.setAttribute('data-testid', 'cell-frame-secondary');
    r.lastElementChild.insertAdjacentHTML('beforeend', '<div><span>Missed voice call</span></div>');
    expect(detector.readRows().find((x) => x.name === 'Ops Group').missedCall).toBe(true);
  });
  it('detects an unknown incoming-call panel by its Accept and Decline controls', () => {
    mount('chat-list.html');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="ring"><span title="Alice (Manager)">Alice (Manager)</span><span>WhatsApp voice call</span><div><button><svg><title>Decline</title></svg></button><button aria-label="Accept call"></button></div></div>',
    );
    expect(detector.readIncomingCall()).toEqual({ callerName: 'Alice (Manager)' });
  });
});

describe('typing into an editor that ignores plain DOM edits', () => {
  it('falls back to an insertText beforeinput event the editor handles', () => {
    const ed = document.createElement('div');
    ed.setAttribute('contenteditable', 'true');
    document.body.append(ed);
    // Simulates Lexical: only reacts to beforeinput/paste, and reverts direct
    // textContent edits.
    let model = '';
    ed.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'insertText') model += e.data;
      ed.textContent = model;
    });
    ed.addEventListener('paste', (e) => {
      const t = e.clipboardData && e.clipboardData.getData('text/plain');
      if (t) {
        model += t;
        ed.textContent = model;
        e.preventDefault();
      }
    });
    actions.setText(ed, 'WAKE UP');
    expect(ed.textContent).toBe('WAKE UP');
  });
});
