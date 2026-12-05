// Pure trigger logic: does a detected WhatsApp activity event wake the user?

import { normalizeName, sameName } from './text.js';

/**
 * @typedef {{ chatName: string, kind: 'message'|'call', preview?: string }} ActivityEvent
 * @typedef {import('./settings.js').Settings} Settings
 */

/** "HH:MM" -> minutes since midnight. */
export function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

/**
 * Is `date` inside the active window? A window that ends before it starts
 * wraps past midnight (23:00-08:00). start === end means "all day".
 * @param {{ enabled: boolean, start: string, end: string }} schedule
 * @param {Date} date
 */
export function isWithinSchedule(schedule, date) {
  if (!schedule || !schedule.enabled) return true;
  const start = toMinutes(schedule.start);
  const end = toMinutes(schedule.end);
  const now = date.getHours() * 60 + date.getMinutes();
  if (start === end) return true;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

/** @param {Settings} settings @param {string} chatName */
export function findWatched(settings, chatName) {
  return settings.watched.find((w) => sameName(w.name, chatName)) || null;
}

/**
 * Keyword filter for messages. Empty keyword list matches everything.
 * Calls are never filtered by keywords (a call has no text).
 * @param {string[]} keywords
 * @param {ActivityEvent} event
 */
export function matchesKeywords(keywords, event) {
  if (event.kind === 'call' || !keywords || keywords.length === 0) return true;
  const text = normalizeName(event.preview || '');
  if (!text) return false;
  return keywords.some((k) => text.includes(normalizeName(k)));
}

/** Calls closer together than this are the same call reported twice. */
export const REPEAT_CALL_GAP_MS = 120_000;

/**
 * @param {Record<string, number>} lastTriggered map normalised name -> epoch ms
 * @param {string} chatName
 * @param {number} cooldownMinutes
 * @param {number} now epoch ms
 */
export function isCoolingDown(lastTriggered, chatName, cooldownMinutes, now) {
  if (!cooldownMinutes) return false;
  const last = lastTriggered?.[normalizeName(chatName)];
  return typeof last === 'number' && now - last < cooldownMinutes * 60_000 && now >= last;
}

/**
 * Decide whether an activity event should start a wake-up.
 * @param {Settings} settings
 * @param {{ lastTriggered: Record<string, number>, wakeActive: boolean }} state
 * @param {ActivityEvent} event
 * @param {number} now epoch ms
 * @returns {{ trigger: boolean, reason: string, contact?: object }}
 */
export function evaluate(settings, state, event, now) {
  if (!event || typeof event.chatName !== 'string') return { trigger: false, reason: 'invalid-event' };
  if (!settings.armed) return { trigger: false, reason: 'disarmed' };
  if (!settings.target.name) return { trigger: false, reason: 'no-target' };
  if (sameName(event.chatName, settings.target.name)) return { trigger: false, reason: 'is-target' };
  const contact = findWatched(settings, event.chatName);
  if (!contact) return { trigger: false, reason: 'not-watched' };
  if (event.kind === 'message' && !contact.onMessage) return { trigger: false, reason: 'messages-off', contact };
  if (event.kind === 'call' && !contact.onCall) return { trigger: false, reason: 'calls-off', contact };
  if (!matchesKeywords(contact.keywords, event)) return { trigger: false, reason: 'no-keyword', contact };
  if (!isWithinSchedule(settings.schedule, new Date(now))) return { trigger: false, reason: 'outside-schedule', contact };
  if (isCoolingDown(state.lastTriggered, contact.name, settings.cooldownMinutes, now)) {
    // A repeat CALL is a strong "I really need you" signal, so it gets past
    // the cooldown, unless it's the same call reported again (one ring
    // shows up as the ringing panel, the missed-call row and the unread
    // count within a minute or so).
    const last = state.lastTriggered?.[normalizeName(contact.name)];
    const sameCall = typeof last === 'number' && now - last < REPEAT_CALL_GAP_MS;
    if (event.kind !== 'call' || sameCall) return { trigger: false, reason: 'cooldown', contact };
  }
  if (state.wakeActive) return { trigger: false, reason: 'already-waking', contact };
  return { trigger: true, reason: 'match', contact };
}
