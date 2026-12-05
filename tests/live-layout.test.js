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
