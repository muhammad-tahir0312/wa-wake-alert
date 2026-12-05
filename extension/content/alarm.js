/*
 * Loud alarm tone generated with the Web Audio API (no audio files, no
 * network). Played from the content script because the offscreen API is
 * Chrome-only. Browsers may block audio until the user has interacted with
 * the WhatsApp tab at least once; see README "Limitations".
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});
  let ctx = null;
  let stopTimer = null;

  function stop() {
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = null;
    if (ctx) {
      const c = ctx;
      ctx = null;
      c.close().catch(() => {});
    }
  }

  /** Play a siren for `seconds`. Returns false if audio is unavailable. */
  function play(seconds) {
    stop();
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC || !seconds) return false;
    try {
      ctx = new AC();
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      lfo.type = 'triangle';
      lfo.frequency.value = 1.5; // siren sweep speed
      lfoGain.gain.value = 350; // sweep depth in Hz
      gain.gain.value = 0.5;
      lfo.connect(lfoGain).connect(osc.frequency);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      lfo.start();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      stopTimer = setTimeout(stop, seconds * 1000);
      return true;
    } catch {
      stop();
      return false;
    }
  }

  NS.alarm = { play, stop, isPlaying: () => ctx !== null };
})();
