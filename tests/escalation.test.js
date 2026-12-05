import { describe, it, expect } from 'vitest';
import { WAWA } from './helpers/load-content.js';

const { reduce, initialState, isActive } = WAWA.escalation;
const cfg = (over = {}) => ({ action: 'call', attempts: 3, gapMs: 60000, ringMs: 45000, ...over });

function run(events, config = cfg()) {
  let state = initialState();
  const log = [];
  for (const ev of [{ type: 'START', config }, ...events]) {
    const r = reduce(state, ev);
    state = r.state;
    log.push(...r.effects.map((e) => e.type + (e.name ? ':' + e.name : '') + (e.outcome ? ':' + e.outcome : '')));
  }
  return { state, log };
}

describe('escalation state machine', () => {
  it('calls, rings, hangs up, waits and retries until exhausted', () => {
    const ring = [{ type: 'CALL_PLACED' }, { type: 'TIMER', name: 'ring' }, { type: 'HUNG_UP' }];
    const { state, log } = run([...ring, { type: 'TIMER', name: 'gap' }, ...ring, { type: 'TIMER', name: 'gap' }, ...ring]);
    expect(state.phase).toBe('done');
    expect(state.outcome).toBe('exhausted');
    expect(state.attempt).toBe(3);
    expect(log.filter((x) => x === 'placeCall')).toHaveLength(3);
    expect(log.filter((x) => x === 'hangUp')).toHaveLength(3);
    expect(log.at(-1)).toBe('finished:exhausted');
  });
  it('stops as soon as the call is answered, without hanging up', () => {
    const { state, log } = run([{ type: 'CALL_PLACED' }, { type: 'ANSWERED' }]);
    expect(state.outcome).toBe('answered');
    expect(log).not.toContain('hangUp');
    expect(isActive(state)).toBe(false);
  });
  it('STOP while ringing hangs up and finishes', () => {
    const { state, log } = run([{ type: 'CALL_PLACED' }, { type: 'STOP' }]);
    expect(state.outcome).toBe('stopped');
    expect(log.slice(-3)).toEqual(['clearTimers', 'hangUp', 'finished:stopped']);
  });
  it('STOP while waiting does not hang up', () => {
    const { log } = run([{ type: 'CALL_FAILED' }, { type: 'STOP' }]);
    expect(log).not.toContain('hangUp');
  });
  it('a failed call counts as an attempt', () => {
    const { state } = run([{ type: 'CALL_FAILED' }, { type: 'TIMER', name: 'gap' }, { type: 'CALL_FAILED' }], cfg({ attempts: 2 }));
    expect(state.outcome).toBe('exhausted');
  });
  it('a declined / dropped call moves on to the gap', () => {
    const { state, log } = run([{ type: 'CALL_PLACED' }, { type: 'CALL_ENDED' }]);
    expect(state.phase).toBe('waiting');
    expect(log.at(-1)).toBe('startTimer:gap');
  });
  it('"message" sends once and finishes', () => {
    const ok = run([{ type: 'MESSAGE_DONE', ok: true }], cfg({ action: 'message' }));
    expect(ok.state.outcome).toBe('messaged');
    expect(ok.log[0]).toBe('sendMessage');
    expect(run([{ type: 'MESSAGE_DONE', ok: false }], cfg({ action: 'message' })).state.outcome).toBe('failed');
  });
  it('"both" sends a message then calls, even if the message failed', () => {
    const { state, log } = run([{ type: 'MESSAGE_DONE', ok: false }], cfg({ action: 'both' }));
    expect(log).toEqual(['sendMessage', 'placeCall']);
    expect(state.phase).toBe('calling');
  });
  it('ignores events in the wrong phase and a second START', () => {
    let s = run([]).state;
    for (const type of ['HUNG_UP', 'MESSAGE_DONE', 'CALL_ENDED']) expect(reduce(s, { type }).effects).toEqual([]);
    expect(reduce(s, { type: 'TIMER', name: 'gap' }).effects).toEqual([]);
    expect(reduce(s, { type: 'START', config: cfg() }).effects).toEqual([]);
    expect(reduce(initialState(), { type: 'STOP' }).effects).toEqual([]);
    expect(reduce(s, null).effects).toEqual([]);
    s = reduce(s, { type: 'STOP' }).state;
    expect(reduce(s, { type: 'ANSWERED' }).effects).toEqual([]);
  });
  it('sanitises config', () => {
    const { state } = run([], { action: 'nope', attempts: 0, gapMs: -1, ringMs: 0 });
    expect(state.config).toEqual({ action: 'call', attempts: 1, gapMs: 0, ringMs: 45000 });
  });
});
