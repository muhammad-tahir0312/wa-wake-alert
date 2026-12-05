import { describe, it, expect } from 'vitest';
import { evaluate, isWithinSchedule, matchesKeywords, isCoolingDown, toMinutes } from '../extension/lib/rules.js';
import { normalizeSettings } from '../extension/lib/settings.js';
import { appendLog, MAX_LOG_ENTRIES } from '../extension/lib/log.js';

const at = (h, m = 0) => new Date(2026, 0, 15, h, m, 0);

function settings(over = {}) {
  return normalizeSettings({
    armed: true,
    target: { name: 'My 2nd phone' },
    watched: [
      { name: 'Alice (Manager)' },
      { name: 'Ops Group', onCall: false, keywords: ['down', 'outage'] },
      { name: 'Bob (Calls only)', onMessage: false },
    ],
    cooldownMinutes: 10,
    ...over,
  });
}
const idle = { lastTriggered: {}, wakeActive: false };
const NOW = at(12).getTime();

describe('schedule', () => {
  it('handles simple windows', () => {
    const s = { enabled: true, start: '09:00', end: '17:00' };
    expect(isWithinSchedule(s, at(9))).toBe(true);
    expect(isWithinSchedule(s, at(16, 59))).toBe(true);
    expect(isWithinSchedule(s, at(17))).toBe(false);
    expect(isWithinSchedule(s, at(8, 59))).toBe(false);
  });
  it('wraps past midnight', () => {
    const s = { enabled: true, start: '23:00', end: '08:00' };
    expect(isWithinSchedule(s, at(23, 30))).toBe(true);
    expect(isWithinSchedule(s, at(3))).toBe(true);
    expect(isWithinSchedule(s, at(8))).toBe(false);
    expect(isWithinSchedule(s, at(12))).toBe(false);
  });
  it('is always on when disabled or start == end', () => {
    expect(isWithinSchedule({ enabled: false, start: '23:00', end: '08:00' }, at(12))).toBe(true);
    expect(isWithinSchedule({ enabled: true, start: '10:00', end: '10:00' }, at(3))).toBe(true);
    expect(toMinutes('23:45')).toBe(1425);
  });
});

describe('keywords and cooldown', () => {
  it('matches keywords case-insensitively, calls bypass', () => {
    expect(matchesKeywords(['Server Down'], { kind: 'message', preview: 'Bob: the SERVER down again' })).toBe(true);
    expect(matchesKeywords(['down'], { kind: 'message', preview: 'all good' })).toBe(false);
    expect(matchesKeywords(['down'], { kind: 'message' })).toBe(false);
    expect(matchesKeywords(['down'], { kind: 'call' })).toBe(true);
    expect(matchesKeywords([], { kind: 'message', preview: '' })).toBe(true);
  });
  it('cools down per contact', () => {
    const last = { 'alice (manager)': NOW - 5 * 60_000 };
    expect(isCoolingDown(last, 'Alice (Manager)', 10, NOW)).toBe(true);
    expect(isCoolingDown(last, 'Alice (Manager)', 4, NOW)).toBe(false);
    expect(isCoolingDown(last, 'Alice (Manager)', 0, NOW)).toBe(false);
    expect(isCoolingDown(last, 'Someone else', 10, NOW)).toBe(false);
  });
});

describe('evaluate', () => {
  it('triggers on a watched message', () => {
    const r = evaluate(settings(), idle, { chatName: 'alice (manager)', kind: 'message', preview: 'hi' }, NOW);
    expect(r.trigger).toBe(true);
    expect(r.contact.name).toBe('Alice (Manager)');
  });
  it('respects per-contact trigger toggles', () => {
    expect(evaluate(settings(), idle, { chatName: 'Ops Group', kind: 'call' }, NOW).reason).toBe('calls-off');
    expect(evaluate(settings(), idle, { chatName: 'Bob (Calls only)', kind: 'message', preview: 'x' }, NOW).reason).toBe('messages-off');
    expect(evaluate(settings(), idle, { chatName: 'Bob (Calls only)', kind: 'call' }, NOW).trigger).toBe(true);
  });
  it('applies keyword filter', () => {
    expect(evaluate(settings(), idle, { chatName: 'Ops Group', kind: 'message', preview: 'lunch?' }, NOW).reason).toBe('no-keyword');
    expect(evaluate(settings(), idle, { chatName: 'Ops Group', kind: 'message', preview: 'Carol: site is DOWN' }, NOW).trigger).toBe(true);
  });
  it('ignores when disarmed, unwatched, target, waking, cooldown or outside schedule', () => {
    const ev = { chatName: 'Alice (Manager)', kind: 'message', preview: 'x' };
    expect(evaluate(settings({ armed: false }), idle, ev, NOW).reason).toBe('disarmed');
    expect(evaluate(settings(), idle, { ...ev, chatName: 'Random' }, NOW).reason).toBe('not-watched');
    expect(evaluate(settings(), idle, { ...ev, chatName: 'My 2nd phone' }, NOW).reason).toBe('is-target');
    expect(evaluate(settings(), { ...idle, wakeActive: true }, ev, NOW).reason).toBe('already-waking');
    expect(evaluate(settings(), { lastTriggered: { 'alice (manager)': NOW - 60_000 }, wakeActive: false }, ev, NOW).reason).toBe('cooldown');
    const call = { ...ev, kind: 'call' };
    // the same call reported again within 2 minutes: still cooling down
    expect(evaluate(settings(), { lastTriggered: { 'alice (manager)': NOW - 60_000 }, wakeActive: false }, call, NOW).reason).toBe('cooldown');
    // a repeat call 5 minutes later gets past the cooldown
    expect(evaluate(settings(), { lastTriggered: { 'alice (manager)': NOW - 5 * 60_000 }, wakeActive: false }, call, NOW).trigger).toBe(true);
    // ...but never while a wake-up is already running
    expect(evaluate(settings(), { lastTriggered: { 'alice (manager)': NOW - 5 * 60_000 }, wakeActive: true }, call, NOW).reason).toBe('already-waking');
    const night = settings({ schedule: { enabled: true, start: '23:00', end: '08:00' } });
    expect(evaluate(night, idle, ev, NOW).reason).toBe('outside-schedule');
    expect(evaluate(night, idle, ev, at(2).getTime()).trigger).toBe(true);
    expect(evaluate(settings({ target: { name: '' } }), idle, ev, NOW).reason).toBe('no-target');
    expect(evaluate(settings(), idle, null, NOW).reason).toBe('invalid-event');
  });
});

describe('log', () => {
  it('caps at MAX entries and keeps newest', () => {
    let log = [];
    for (let i = 0; i < MAX_LOG_ENTRIES + 15; i++) log = appendLog(log, { t: i + 1, type: 'activity', chat: `C${i}` });
    expect(log).toHaveLength(MAX_LOG_ENTRIES);
    expect(log.at(-1).chat).toBe(`C${MAX_LOG_ENTRIES + 14}`);
    expect(log[0].chat).toBe('C15');
  });
  it('only keeps whitelisted fields', () => {
    const [e] = appendLog([], { t: 5, type: 'activity', chat: 'A', preview: 'secret message' });
    expect(e).toEqual({ t: 5, type: 'activity', chat: 'A' });
  });
});
