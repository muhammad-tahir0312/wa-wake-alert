/*
 * Wake-up runner: executes the escalation state machine's effects using the
 * DOM actions. Lives in the WhatsApp tab (not the service worker) because
 * MV3 service workers are stopped when idle. Timers use absolute deadlines
 * so a throttled background tab cannot stretch them silently.
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});

  /**
   * Log text for a failed action: the ActionError code, or for an unexpected
   * exception its type and message (no page content), so failures in the
   * log are diagnosable instead of a bare "message-failed".
   */
  function errorDetail(e, fallback) {
    if (e && e.code) return e.code;
    if (e && e.message) return (fallback + ': ' + (e.name || 'Error') + ': ' + e.message).slice(0, 80);
    return fallback;
  }

  function createRunner(deps) {
    const actions = deps.actions || NS.actions;
    const detector = deps.detector || NS.detector;
    const report = deps.report || function () {};
    const pollMs = deps.pollMs || 1000;

    let state = NS.escalation.initialState();
    let cfg = null;
    let generation = 0;
    const timers = new Map();
    let watch = null;
    let busy = false;
    let lastLocalUi = false;
    let abort = null;

    function clearTimers() {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      if (watch) clearInterval(watch);
      watch = null;
    }

    function startTimer(name, ms) {
      const deadline = Date.now() + ms;
      const gen = generation;
      const tick = () => {
        if (gen !== generation) return;
        const left = deadline - Date.now();
        if (left > 0) timers.set(name, setTimeout(tick, left)); // fired early: re-check
        else {
          timers.delete(name);
          dispatch({ type: 'TIMER', name });
        }
      };
      timers.set(name, setTimeout(tick, ms));
    }

    // While ringing: detect "answered" (duration timer) or "ended".
    function watchCall(localUi) {
      if (watch) clearInterval(watch);
      let sawUi = Boolean(localUi);
      watch = setInterval(() => {
        if (state.phase !== 'ringing') return;
        if (detector.isCallConnected()) return dispatch({ type: 'ANSWERED' });
        const ui = NS.selectors.q('endCallButton');
        if (ui) sawUi = true;
        else if (sawUi) dispatch({ type: 'CALL_ENDED' });
      }, pollMs);
    }

    async function run(effect, gen) {
      const stale = () => gen !== generation;
      switch (effect.type) {
        case 'clearTimers':
          clearTimers();
          return;
        case 'startTimer':
          startTimer(effect.name, effect.ms);
          if (effect.name === 'ring') watchCall(lastLocalUi);
          return;
        case 'sendMessage': {
          busy = true;
          try {
            await actions.sendMessage(cfg.target, cfg.messageText, abort && abort.signal);
            report({ phase: 'message-sent' });
            if (!stale()) dispatch({ type: 'MESSAGE_DONE', ok: true });
          } catch (e) {
            report({ phase: 'error', detail: errorDetail(e, 'message-failed') });
            if (!stale()) dispatch({ type: 'MESSAGE_DONE', ok: false });
          } finally {
            busy = false;
          }
          return;
        }
        case 'placeCall': {
          busy = true;
          report({ phase: 'calling', attempt: effect.attempt });
          try {
            const res = await actions.placeVoiceCall(cfg.target, abort && abort.signal);
            lastLocalUi = res.localUi;
            if (!stale()) dispatch({ type: 'CALL_PLACED' });
            else if (state.outcome === 'stopped') actions.hangUp(); // Stop raced the click
          } catch (e) {
            report({ phase: 'error', attempt: effect.attempt, detail: errorDetail(e, 'call-failed') });
            if (!stale()) dispatch({ type: 'CALL_FAILED' });
          } finally {
            busy = false;
          }
          return;
        }
        case 'hangUp': {
          const res = actions.hangUp();
          if (!res.ok) report({ phase: 'hangup-failed', detail: res.code });
          if (!stale()) setTimeout(() => dispatch({ type: 'HUNG_UP' }), 500);
          return;
        }
        case 'finished':
          busy = false;
          report({ phase: 'finished', detail: effect.outcome, attempt: state.attempt });
          return;
      }
    }

    function dispatch(event) {
      const prev = state;
      const res = NS.escalation.reduce(state, event);
      state = res.state;
      // A new run invalidates results of async actions from an older run.
      if (event.type === 'START' && res.effects.length) {
        generation++;
        abort = typeof AbortController === 'function' ? new AbortController() : null;
      }
      const gen = generation;
      for (const eff of res.effects) run(eff, gen);
      // Once finished, late async results (e.g. a slow placeCall) are ignored.
      if (prev.phase !== 'done' && state.phase === 'done') {
        generation++;
        if (abort) abort.abort();
      }
      return state;
    }

    return {
      start(config) {
        if (NS.escalation.isActive(state)) return false;
        cfg = config;
        dispatch({ type: 'START', config });
        return true;
      },
      stop() {
        dispatch({ type: 'STOP' });
      },
      answered() {
        dispatch({ type: 'ANSWERED' });
      },
      dispatch,
      get state() {
        return state;
      },
      isActive() {
        return NS.escalation.isActive(state);
      },
      isBusy() {
        return busy || NS.escalation.isActive(state);
      },
    };
  }

  NS.wake = { createRunner };
})();
