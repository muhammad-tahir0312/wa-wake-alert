// Validates extension/manifest.json and scans the extension source for
// forbidden patterns (network calls, eval, innerHTML...).
// Usage: node scripts/validate-manifest.mjs   (exit code 1 on problems)
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, relative } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const EXT = join(ROOT, 'extension');

export const ALLOWED_PERMISSIONS = ['storage', 'alarms', 'notifications'];
export const ALLOWED_HOSTS = ['https://web.whatsapp.com/*'];

const FORBIDDEN = [
  [/\bfetch\s*\(/, 'fetch()'],
  [/XMLHttpRequest/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bEventSource\b/, 'EventSource'],
  [/sendBeacon/, 'navigator.sendBeacon'],
  [/\beval\s*\(/, 'eval()'],
  [/new\s+Function\s*\(/, 'new Function()'],
  [/\.innerHTML\b/, 'innerHTML'],
  [/\.outerHTML\b/, 'outerHTML'],
  [/insertAdjacentHTML/, 'insertAdjacentHTML'],
  [/document\.write\s*\(/, 'document.write'],
  [/importScripts\s*\(/, 'importScripts'],
  [/https?:\/\/(?!web\.whatsapp\.com)[a-z0-9.-]+\.[a-z]{2,}/i, 'remote URL'],
  [/chrome\.storage\.sync/, 'chrome.storage.sync'],
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

/** @returns {string[]} list of problems */
export function validate(manifest, extDir = EXT) {
  const problems = [];
  const fileExists = (p) => existsSync(join(extDir, p));
  const need = (cond, msg) => {
    if (!cond) problems.push(msg);
  };

  need(manifest.manifest_version === 3, 'manifest_version must be 3');
  need(typeof manifest.name === 'string' && manifest.name.length > 0, 'name is required');
  need(/^\d+(\.\d+){0,3}$/.test(manifest.version || ''), 'version must be 1-4 dot-separated integers');
  need(typeof manifest.description === 'string' && manifest.description.length <= 132, 'description required, max 132 chars');

  for (const p of manifest.permissions || []) need(ALLOWED_PERMISSIONS.includes(p), `permission not allowed: ${p}`);
  need(!(manifest.optional_permissions || []).length, 'no optional_permissions expected');
  const hosts = manifest.host_permissions || [];
  need(hosts.length === 1 && hosts[0] === ALLOWED_HOSTS[0], 'host_permissions must be exactly https://web.whatsapp.com/*');
  need(!manifest.externally_connectable, 'externally_connectable must not be set');
  need(!manifest.web_accessible_resources, 'web_accessible_resources must not be set');

  const bg = manifest.background || {};
  need(bg.service_worker && fileExists(bg.service_worker), 'background.service_worker missing');
  need(bg.type === 'module', 'background.type must be "module"');

  for (const cs of manifest.content_scripts || []) {
    need(JSON.stringify(cs.matches) === JSON.stringify(ALLOWED_HOSTS), 'content_scripts.matches must be only https://web.whatsapp.com/*');
    for (const f of cs.js || []) need(fileExists(f), `content script missing: ${f}`);
  }

  const csp = manifest.content_security_policy?.extension_pages || '';
  need(/script-src 'self'(;|$)/.test(csp), "CSP must have script-src 'self' only");
  need(!/unsafe-|wasm-unsafe|data:|blob:|https?:/.test(csp), 'CSP must not allow unsafe-*, data:, blob: or remote sources');
  need(/object-src 'none'/.test(csp), "CSP must set object-src 'none'");
  need(/connect-src 'none'/.test(csp), "CSP must set connect-src 'none'");
  need(!manifest.content_security_policy?.sandbox, 'no sandbox CSP expected');

  const pages = [manifest.action?.default_popup, manifest.options_ui?.page].filter(Boolean);
  for (const p of pages) need(fileExists(p), `page missing: ${p}`);
  for (const icons of [manifest.icons || {}, manifest.action?.default_icon || {}]) {
    for (const f of Object.values(icons)) need(fileExists(f), `icon missing: ${f}`);
  }
  need(manifest.icons && manifest.icons['128'], 'a 128px icon is required');

  // Source scan.
  for (const file of walk(extDir)) {
    const rel = relative(extDir, file);
    if (!/\.(js|html|css|json)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const [re, label] of FORBIDDEN) {
      if (rel === 'manifest.json' && label === 'remote URL') continue;
      if (re.test(text)) problems.push(`${rel}: forbidden ${label}`);
    }
    if (rel.endsWith('.html')) {
      need(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(text), `${rel}: inline <script> not allowed`);
      need(!/\son[a-z]+\s*=/i.test(text), `${rel}: inline event handler not allowed`);
      need(!/<(script|link)[^>]+(src|href)=["']https?:/i.test(text), `${rel}: remote asset not allowed`);
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
  const problems = validate(manifest);
  if (problems.length) {
    console.error('Manifest validation FAILED:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
  console.log(`Manifest OK: ${manifest.name} ${manifest.version} (permissions: ${manifest.permissions.join(', ')}; host: ${manifest.host_permissions.join(', ')})`);
}
