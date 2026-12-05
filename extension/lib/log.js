// Capped local event log. Entries hold only a chat name, an event type, a
// short detail code and a timestamp - never message contents.

export const MAX_LOG_ENTRIES = 200;

/**
 * @typedef {{ t: number, type: string, chat?: string, detail?: string }} LogEntry
 */

/**
 * Return a new log array with `entry` appended, keeping the newest MAX entries.
 * @param {LogEntry[]} log
 * @param {LogEntry} entry
 * @param {number} [max]
 */
export function appendLog(log, entry, max = MAX_LOG_ENTRIES) {
  const clean = {
    t: Number(entry.t) || Date.now(),
    type: String(entry.type || 'info').slice(0, 40),
  };
  if (entry.chat) clean.chat = String(entry.chat).slice(0, 200);
  if (entry.detail) clean.detail = String(entry.detail).slice(0, 200);
  const next = Array.isArray(log) ? [...log, clean] : [clean];
  return next.length > max ? next.slice(next.length - max) : next;
}

/** Labels used by the UI. */
export const LOG_LABELS = {
  activity: 'Activity seen',
  trigger: 'Wake-up triggered',
  ignored: 'Ignored',
  wake: 'Wake-up progress',
  stop: 'Stopped',
  health: 'Health',
  armed: 'Armed',
  disarmed: 'Disarmed',
  test: 'Test wake-up',
  error: 'Error',
};
