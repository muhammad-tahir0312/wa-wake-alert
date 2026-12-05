// Settings schema: defaults, validation/normalisation and migration.
// Everything is stored in chrome.storage.local (never sync).

import { normalizeName, parseKeywords, sameName } from './text.js';

export const SCHEMA_VERSION = 2;
export const MAX_WATCHED = 100;
export const MAX_NAME_LENGTH = 200;
export const MAX_MESSAGE_LENGTH = 1000;

export const ACTIONS = /** @type {const} */ (['call', 'message', 'both']);

/** @returns {Settings} */
export function defaultSettings() {
  return {
    schemaVersion: SCHEMA_VERSION,
    armed: false,
    watched: [],
    target: { name: '', action: 'call', messageText: 'WAKE UP! Urgent WhatsApp from {contact}.' },
    escalation: { attempts: 4, gapSeconds: 60, ringSeconds: 45 },
    cooldownMinutes: 10,
    schedule: { enabled: false, start: '23:00', end: '08:00' },
    alerts: { notification: true, sound: true, soundSeconds: 30 },
    watchdog: { enabled: true },
  };
}

/**
 * @typedef {{ name: string, onMessage: boolean, onCall: boolean, keywords: string[] }} WatchedContact
 * @typedef {{
 *   schemaVersion: number, armed: boolean, watched: WatchedContact[],
 *   target: { name: string, action: 'call'|'message'|'both', messageText: string },
 *   escalation: { attempts: number, gapSeconds: number, ringSeconds: number },
 *   cooldownMinutes: number,
 *   schedule: { enabled: boolean, start: string, end: string },
 *   alerts: { notification: boolean, sound: boolean, soundSeconds: number },
 *   watchdog: { enabled: boolean },
 * }} Settings
 */

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function cleanName(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
function cleanTime(value, fallback) {
  return typeof value === 'string' && TIME_RE.test(value) ? value : fallback;
}

/**
 * Bring an object from any older schema version up to SCHEMA_VERSION.
 * v1 (pre-release draft) stored watched contacts as plain strings and the
 * escalation fields at the top level.
 * @param {any} raw
 */
export function migrateSettings(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const s = { ...raw };
  const version = Number(s.schemaVersion) || 1;
  if (version < 2) {
    if (Array.isArray(s.watched)) {
      s.watched = s.watched.map((w) =>
        typeof w === 'string' ? { name: w, onMessage: true, onCall: true, keywords: [] } : w,
      );
    }
    if (s.attempts !== undefined || s.gapSeconds !== undefined || s.ringSeconds !== undefined) {
      s.escalation = {
        attempts: s.attempts,
        gapSeconds: s.gapSeconds,
        ringSeconds: s.ringSeconds,
        ...(s.escalation || {}),
      };
      delete s.attempts;
      delete s.gapSeconds;
      delete s.ringSeconds;
    }
    if (typeof s.targetName === 'string') {
      s.target = { ...(s.target || {}), name: s.targetName };
      delete s.targetName;
    }
  }
  s.schemaVersion = SCHEMA_VERSION;
  return s;
}

/**
 * Validate and normalise untrusted settings (from storage or an imported
 * file). Unknown keys are dropped; invalid values fall back to defaults.
 * @param {any} raw
 * @returns {Settings}
 */
export function normalizeSettings(raw) {
  const d = defaultSettings();
  const s = migrateSettings(raw);

  const watched = [];
  if (Array.isArray(s.watched)) {
    for (const w of s.watched) {
      if (!w || typeof w !== 'object') continue;
      const name = cleanName(w.name);
      if (!name || watched.some((x) => sameName(x.name, name))) continue;
      watched.push({
        name,
        onMessage: bool(w.onMessage, true),
        onCall: bool(w.onCall, true),
        keywords: parseKeywords(w.keywords ?? []),
      });
      if (watched.length >= MAX_WATCHED) break;
    }
  }

  const t = s.target && typeof s.target === 'object' ? s.target : {};
  const e = s.escalation && typeof s.escalation === 'object' ? s.escalation : {};
  const sch = s.schedule && typeof s.schedule === 'object' ? s.schedule : {};
  const a = s.alerts && typeof s.alerts === 'object' ? s.alerts : {};
  const wd = s.watchdog && typeof s.watchdog === 'object' ? s.watchdog : {};

  return {
    schemaVersion: SCHEMA_VERSION,
    armed: bool(s.armed, d.armed),
    watched,
    target: {
      name: cleanName(t.name),
      action: ACTIONS.includes(t.action) ? t.action : d.target.action,
      messageText:
        typeof t.messageText === 'string' && t.messageText.trim()
          ? t.messageText.slice(0, MAX_MESSAGE_LENGTH)
          : d.target.messageText,
    },
    escalation: {
      attempts: clampInt(e.attempts, 1, 20, d.escalation.attempts),
      gapSeconds: clampInt(e.gapSeconds, 10, 900, d.escalation.gapSeconds),
      ringSeconds: clampInt(e.ringSeconds, 10, 120, d.escalation.ringSeconds),
    },
    cooldownMinutes: clampInt(s.cooldownMinutes, 0, 1440, d.cooldownMinutes),
    schedule: {
      enabled: bool(sch.enabled, d.schedule.enabled),
      start: cleanTime(sch.start, d.schedule.start),
      end: cleanTime(sch.end, d.schedule.end),
    },
    alerts: {
      notification: bool(a.notification, d.alerts.notification),
      sound: bool(a.sound, d.alerts.sound),
      soundSeconds: clampInt(a.soundSeconds, 0, 300, d.alerts.soundSeconds),
    },
    watchdog: { enabled: bool(wd.enabled, d.watchdog.enabled) },
  };
}

/**
 * Problems that stop the extension from working, shown in the UI.
 * Returns human-readable strings; empty array means "ready".
 * @param {Settings} s
 */
export function findProblems(s) {
  const problems = [];
  if (!s.target.name) problems.push('No wake target chosen.');
  if (s.watched.length === 0) problems.push('No watched contacts.');
  if (s.target.name && s.watched.some((w) => sameName(w.name, s.target.name))) {
    problems.push('The wake target is also a watched contact; it would trigger itself.');
  }
  if (s.watched.some((w) => !w.onMessage && !w.onCall)) {
    problems.push('A watched contact has both "messages" and "calls" switched off.');
  }
  return problems;
}

/** Fill {contact} in the wake message template. */
export function renderMessage(template, contactName) {
  return String(template).split('{contact}').join(contactName || 'a watched contact');
}

/**
 * Settings as a JSON export. The event log and seen chat names are not part
 * of settings, so they are never exported.
 * @param {Settings} s
 */
export function exportSettings(s) {
  return JSON.stringify({ app: 'wa-wake-alert', ...normalizeSettings(s) }, null, 2);
}

/**
 * Parse an imported JSON string. Throws on malformed JSON or foreign files.
 * @param {string} text
 * @returns {Settings}
 */
export function importSettings(text) {
  if (typeof text !== 'string' || text.length > 200_000) throw new Error('File is too large.');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Not a settings object.');
  if (data.app !== undefined && data.app !== 'wa-wake-alert') throw new Error('Not a WA Wake Alert settings file.');
  return normalizeSettings(data);
}

export { normalizeName };
