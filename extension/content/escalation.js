/*
 * Escalation state machine (pure, no DOM, no timers).
 *
 *   idle --START--> messaging --MESSAGE_DONE--> calling (attempt 1)
 *   idle --START--> calling (attempt 1)                (action "call")
 *   calling --CALL_PLACED--> ringing --RING_TIMEOUT--> hangingUp --HUNG_UP--> waiting
 *   calling --CALL_FAILED--> waiting                  (counts as an attempt)
 *   ringing --CALL_ENDED--> waiting                   (declined / dropped)
 *   waiting --GAP_ELAPSED--> calling (attempt n+1)
 *   any active --ANSWERED--> done(answered)
 *   any active --STOP--> done(stopped)                (hangs up if ringing)
 *   last attempt finished --> done(exhausted)
 *
 * reduce(state, event) returns { state, effects }. Effects are executed by
 * the runner in wake.js: sendMessage, placeCall, hangUp, startTimer,
 * clearTimers, finished.
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});

  const ACTIVE = ['messaging', 'calling', 'ringing', 'hangingUp', 'waiting'];

  function initialState() {
    return { phase: 'idle', attempt: 0, config: null, outcome: null, messageOk: null };
  }

  function finish(state, outcome, extraEffects) {
    return {
      state: Object.assign({}, state, { phase: 'done', outcome }),
      effects: [{ type: 'clearTimers' }].concat(extraEffects || [], [{ type: 'finished', outcome }]),
    };
  }

  function beginCall(state, attempt) {
    return {
      state: Object.assign({}, state, { phase: 'calling', attempt }),
      effects: [{ type: 'placeCall', attempt }],
    };
  }

  function afterAttempt(state) {
    if (state.attempt >= state.config.attempts) return finish(state, 'exhausted');
    return {
      state: Object.assign({}, state, { phase: 'waiting' }),
      effects: [{ type: 'clearTimers' }, { type: 'startTimer', name: 'gap', ms: state.config.gapMs }],
    };
  }

  function reduce(state, event) {
    const none = { state, effects: [] };
    if (!event || !event.type) return none;
    const phase = state.phase;

    if (event.type === 'START') {
      if (ACTIVE.includes(phase)) return none;
      const c = event.config || {};
      const config = {
        action: ['call', 'message', 'both'].includes(c.action) ? c.action : 'call',
        attempts: Math.max(1, Number(c.attempts) || 1),
        gapMs: Math.max(0, Number(c.gapMs) || 0),
        ringMs: Math.max(1000, Number(c.ringMs) || 45000),
      };
      const base = Object.assign(initialState(), { config });
      if (config.action === 'call') return beginCall(base, 1);
      return { state: Object.assign(base, { phase: 'messaging' }), effects: [{ type: 'sendMessage' }] };
    }

    if (!ACTIVE.includes(phase)) return none;

    switch (event.type) {
      case 'STOP':
        return finish(state, 'stopped', phase === 'ringing' || phase === 'calling' || phase === 'hangingUp' ? [{ type: 'hangUp' }] : []);
      case 'ANSWERED':
        if (phase === 'ringing' || phase === 'calling' || phase === 'hangingUp') return finish(state, 'answered');
        return none;
      case 'MESSAGE_DONE': {
        if (phase !== 'messaging') return none;
        const s = Object.assign({}, state, { messageOk: Boolean(event.ok) });
        if (state.config.action === 'message') return finish(s, event.ok ? 'messaged' : 'failed');
        return beginCall(s, 1);
      }
      case 'CALL_PLACED':
        if (phase !== 'calling') return none;
        return {
          state: Object.assign({}, state, { phase: 'ringing' }),
          effects: [{ type: 'startTimer', name: 'ring', ms: state.config.ringMs }],
        };
      case 'CALL_FAILED':
        if (phase !== 'calling') return none;
        return afterAttempt(state);
      case 'CALL_ENDED':
        if (phase !== 'ringing') return none;
        return afterAttempt(state);
      case 'TIMER':
        if (event.name === 'ring' && phase === 'ringing') {
          return { state: Object.assign({}, state, { phase: 'hangingUp' }), effects: [{ type: 'hangUp' }] };
        }
        if (event.name === 'gap' && phase === 'waiting') return beginCall(state, state.attempt + 1);
        return none;
      case 'HUNG_UP':
        if (phase !== 'hangingUp') return none;
        return afterAttempt(state);
      default:
        return none;
    }
  }

  function isActive(state) {
    return ACTIVE.includes(state.phase);
  }

  NS.escalation = { initialState, reduce, isActive };
})();
