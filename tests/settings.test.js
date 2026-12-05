import { describe, it, expect } from 'vitest';
import {
  defaultSettings, normalizeSettings, migrateSettings, findProblems, renderMessage,
  exportSettings, importSettings, SCHEMA_VERSION, MAX_WATCHED,
} from '../extension/lib/settings.js';
import { normalizeName, parseKeywords, sameName } from '../extension/lib/text.js';

describe('text helpers', () => {
  it('normalises names (case, whitespace, bidi marks)', () => {
    expect(normalizeName('  Alice‎   (Manager) ')).toBe('alice (manager)');
    expect(sameName('ALICE (Manager)', 'alice (manager)')).toBe(true);
    expect(sameName('', '')).toBe(false);
    expect(normalizeName(null)).toBe('');
  });
  it('parses keywords, deduplicates and trims', () => {
    expect(parseKeywords('urgent, URGENT ,server down,\n,call me')).toEqual(['urgent', 'server down', 'call me']);
    expect(parseKeywords(['a', ' b '])).toEqual(['a', 'b']);
  });
});

describe('normalizeSettings', () => {
  it('returns defaults for garbage', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings('x')).toEqual(defaultSettings());
  });
  it('has the documented escalation defaults', () => {
    expect(defaultSettings().escalation).toEqual({ attempts: 4, gapSeconds: 60, ringSeconds: 45 });
  });
  it('clamps numbers and rejects bad enums and times', () => {
    const s = normalizeSettings({
      escalation: { attempts: 999, gapSeconds: -5, ringSeconds: 'abc' },
      target: { name: '  My 2nd phone ', action: 'explode', messageText: '' },
      schedule: { enabled: true, start: '25:00', end: '07:30' },
      cooldownMinutes: 5.6,
    });
    expect(s.escalation).toEqual({ attempts: 20, gapSeconds: 10, ringSeconds: 45 });
    expect(s.target.name).toBe('My 2nd phone');
    expect(s.target.action).toBe('call');
    expect(s.target.messageText).toBe(defaultSettings().target.messageText);
    expect(s.schedule).toEqual({ enabled: true, start: '23:00', end: '07:30' });
    expect(s.cooldownMinutes).toBe(6);
  });
  it('dedupes watched contacts and drops invalid ones', () => {
    const s = normalizeSettings({
      watched: [
        { name: 'Alice (Manager)', onMessage: false },
        { name: 'alice  (manager)' },
        { name: '' },
        null,
        { name: 'Ops Group', keywords: 'down, outage' },
      ],
    });
    expect(s.watched).toEqual([
      { name: 'Alice (Manager)', onMessage: false, onCall: true, keywords: [] },
      { name: 'Ops Group', onMessage: true, onCall: true, keywords: ['down', 'outage'] },
    ]);
  });
  it('caps the watched list', () => {
    const watched = Array.from({ length: MAX_WATCHED + 20 }, (_, i) => ({ name: `Contact ${i}` }));
    expect(normalizeSettings({ watched }).watched).toHaveLength(MAX_WATCHED);
  });
  it('drops unknown keys', () => {
    expect(normalizeSettings({ evil: 1 })).not.toHaveProperty('evil');
  });
});

describe('migrateSettings', () => {
  it('upgrades v1 shapes', () => {
    const s = normalizeSettings({
      watched: ['Alice (Manager)'],
      attempts: 2,
      gapSeconds: 30,
      ringSeconds: 20,
      targetName: 'My 2nd phone',
    });
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.watched[0]).toEqual({ name: 'Alice (Manager)', onMessage: true, onCall: true, keywords: [] });
    expect(s.escalation).toEqual({ attempts: 2, gapSeconds: 30, ringSeconds: 20 });
    expect(s.target.name).toBe('My 2nd phone');
  });
  it('leaves current versions alone', () => {
    const m = migrateSettings({ schemaVersion: SCHEMA_VERSION, watched: [{ name: 'X' }] });
    expect(m.watched).toEqual([{ name: 'X' }]);
  });
});

describe('findProblems', () => {
  it('flags missing target, empty list and self-trigger', () => {
    expect(findProblems(defaultSettings())).toHaveLength(2);
    const s = normalizeSettings({ target: { name: 'Alice (Manager)' }, watched: [{ name: 'alice (manager)' }] });
    expect(findProblems(s).join(' ')).toMatch(/trigger itself/);
  });
  it('is empty for a good config', () => {
    const s = normalizeSettings({ target: { name: 'My 2nd phone' }, watched: [{ name: 'Alice (Manager)' }] });
    expect(findProblems(s)).toEqual([]);
  });
});

describe('message template and import/export', () => {
  it('renders {contact}', () => {
    expect(renderMessage('Wake: {contact}!', 'Alice (Manager)')).toBe('Wake: Alice (Manager)!');
  });
  it('round-trips through export/import', () => {
    const s = normalizeSettings({ armed: true, target: { name: 'My 2nd phone' }, watched: [{ name: 'Alice (Manager)' }] });
    expect(importSettings(exportSettings(s))).toEqual(s);
  });
  it('rejects bad imports', () => {
    expect(() => importSettings('{nope')).toThrow(/JSON/);
    expect(() => importSettings('[]')).toThrow();
    expect(() => importSettings('{"app":"other"}')).toThrow(/Not a WA Wake Alert/);
  });
});
