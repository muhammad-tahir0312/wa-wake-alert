import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { validate, EXT } from '../scripts/validate-manifest.mjs';
import { firefoxManifest, zip } from '../scripts/package.mjs';
import { inflateRawSync } from 'node:zlib';

const manifest = JSON.parse(readFileSync(`${EXT}/manifest.json`, 'utf8'));

describe('manifest', () => {
  it('passes validation', () => {
    expect(validate(manifest)).toEqual([]);
  });
  it('uses only the minimal permissions and host', () => {
    expect(manifest.permissions.sort()).toEqual(['alarms', 'notifications', 'storage']);
    expect(manifest.host_permissions).toEqual(['https://web.whatsapp.com/*']);
    expect(manifest.permissions).not.toContain('tabs');
    expect(manifest.permissions).not.toContain('scripting');
  });
  it('rejects extra permissions, extra hosts and a weak CSP', () => {
    const bad = structuredClone(manifest);
    bad.permissions.push('tabs');
    bad.host_permissions.push('<all_urls>');
    bad.content_security_policy.extension_pages = "script-src 'self' 'unsafe-eval'; object-src 'self'";
    const problems = validate(bad).join('\n');
    expect(problems).toMatch(/permission not allowed: tabs/);
    expect(problems).toMatch(/host_permissions/);
    expect(problems).toMatch(/CSP/);
  });
  it('content scripts are listed in dependency order', () => {
    const js = manifest.content_scripts[0].js;
    expect(js[0]).toBe('content/namespace.js');
    expect(js[1]).toBe('content/selectors.js');
    expect(js.at(-1)).toBe('content/main.js');
  });
});

describe('packaging', () => {
  it('adapts the manifest for Firefox', () => {
    const ff = firefoxManifest(manifest);
    expect(ff.background).toEqual({ scripts: ['background.js'], type: 'module' });
    expect(ff.browser_specific_settings.gecko.id).toMatch(/@/);
    expect(manifest.background.service_worker).toBe('background.js');
  });
  it('writes a valid zip structure', () => {
    const data = Buffer.from('hello hello hello');
    const z = zip([{ name: 'a/b.txt', data }]);
    expect(z.readUInt32LE(0)).toBe(0x04034b50);
    const nameLen = z.readUInt16LE(26);
    const compLen = z.readUInt32LE(18);
    expect(z.subarray(30, 30 + nameLen).toString()).toBe('a/b.txt');
    expect(inflateRawSync(z.subarray(30 + nameLen, 30 + nameLen + compLen)).toString()).toBe('hello hello hello');
    expect(z.readUInt32LE(z.length - 22)).toBe(0x06054b50);
  });
});
