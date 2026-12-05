import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WAWA } from './helpers/load-content.js';

function fakeActions() {
  return {
    log: [],
    connected: false,
    sendMessage: vi.fn(async function () {
      return true;
    }),
    // Simulate the outgoing-call UI appearing / disappearing.
    placeVoiceCall: vi.fn(async () => {
      const b = document.createElement('button');
      b.setAttribute('aria-label', 'End call');
      document.body.appendChild(b);
      return { localUi: true };
    }),
    hangUp: vi.fn(() => {
      document.querySelectorAll('[aria-label="End call"]').forEach((b) => b.remove());
      return { ok: true };
    }),
  };
}

const config = { target: 'My 2nd phone', action: 'both', messageText: 'WAKE', attempts: 3, gapMs: 60000, ringMs: 45000 };

describe('wake runner', () => {
  let acts;
  let detector;
  let reports;
  let runner;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.textContent = '';
    acts = fakeActions();
    detector = { isCallConnected: vi.fn(() => false) };
    reports = [];
    runner = WAWA.wake.createRunner({ actions: acts, detector, report: (r) => reports.push(r) });
  });
  afterEach(() => vi.useRealTimers());

  it('runs the full escalation with absolute timing', async () => {
    expect(runner.start(config)).toBe(true);
    expect(runner.start(config)).toBe(false); // already running
    await vi.advanceTimersByTimeAsync(0);
    expect(acts.sendMessage).toHaveBeenCalledWith('My 2nd phone', 'WAKE', expect.anything());
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(44_000);
    expect(acts.hangUp).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(acts.hangUp).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(3);
    expect(runner.state.outcome).toBe('exhausted');
    expect(reports.at(-1)).toMatchObject({ phase: 'finished', detail: 'exhausted' });
    expect(runner.isActive()).toBe(false);
  });

  it('stops when the call is answered', async () => {
    runner.start({ ...config, action: 'call' });
    await vi.advanceTimersByTimeAsync(0);
    detector.isCallConnected.mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(runner.state.outcome).toBe('answered');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(1);
    expect(acts.hangUp).not.toHaveBeenCalled();
  });

  it('Stop hangs up and cancels further attempts', async () => {
    runner.start({ ...config, action: 'call' });
    await vi.advanceTimersByTimeAsync(10_000);
    runner.stop();
    expect(acts.hangUp).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(1);
    expect(runner.state.outcome).toBe('stopped');
  });

  it('treats a call UI that disappears early as declined and moves on', async () => {
    runner.start({ ...config, action: 'call', attempts: 2 });
    await vi.advanceTimersByTimeAsync(0);
    document.querySelector('[aria-label="End call"]').remove();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(runner.state.phase).toBe('waiting');
    expect(acts.hangUp).not.toHaveBeenCalled();
  });

  it('continues after a failed call and reports the error code', async () => {
    acts.placeVoiceCall.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'no-call-button' }));
    runner.start({ ...config, action: 'call', attempts: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(reports).toContainEqual({ phase: 'error', attempt: 1, detail: 'no-call-button' });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(2);
  });

  it('ignores a slow call result that arrives after Stop', async () => {
    let resolve;
    acts.placeVoiceCall.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    runner.start({ ...config, action: 'call' });
    await vi.advanceTimersByTimeAsync(0);
    const signal = acts.placeVoiceCall.mock.calls[0][1];
    expect(signal.aborted).toBe(false);
    runner.stop();
    expect(signal.aborted).toBe(true);
    const hangUpsBefore = acts.hangUp.mock.calls.length;
    resolve({ localUi: true });
    await vi.advanceTimersByTimeAsync(100_000);
    expect(runner.state.phase).toBe('done');
    expect(acts.placeVoiceCall).toHaveBeenCalledTimes(1);
    expect(acts.hangUp.mock.calls.length).toBe(hangUpsBefore + 1); // hangs up the raced call
  });
});
