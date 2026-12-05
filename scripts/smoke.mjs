// Real-browser smoke test: loads extension/ into a headless Chromium with a
// brand-new throwaway profile and checks that the manifest loads, the
// service worker starts, and the popup and options pages work without
// console errors or CSP violations.
//
// Safety: it never opens web.whatsapp.com or any other website. Only
// chrome://extensions and the extension's own pages are visited, and all
// host names are mapped to an unreachable address as a backstop.
//
// Usage: npm run smoke
//   CHROME_PATH=/path/to/chromium npm run smoke   (pick the browser)
//   SMOKE_PROFILE=/some/dir npm run smoke         (pick the profile dir)
// Exits 0 with "skipped" when no Chromium-based browser is installed (CI).

/* global chrome -- used only inside page.evaluate() callbacks, which run in the browser */
import { existsSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');

function findBrowser() {
  const candidates = [process.env.CHROME_PATH, '/snap/bin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
  for (const c of candidates) if (c && existsSync(c)) return c;
  for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
    try {
      const p = execFileSync('which', [name], { encoding: 'utf8' }).trim();
      if (p) return p;
    } catch {
      // not installed
    }
  }
  return null;
}

let puppeteer;
try {
  puppeteer = (await import('puppeteer-core')).default;
} catch {
  console.log('smoke: skipped (puppeteer-core is not installed)');
  process.exit(0);
}
const executablePath = findBrowser();
if (!executablePath) {
  console.log('smoke: skipped (no Chromium-based browser found; set CHROME_PATH)');
  process.exit(0);
}

// Snap Chromium can only write under $HOME, so default to a gitignored
// folder inside the repo when the browser is a snap.
const isSnap = executablePath.startsWith('/snap/') || executablePath === '/usr/bin/chromium-browser';
let profile = process.env.SMOKE_PROFILE;
let removeProfile = false;
if (!profile) {
  if (isSnap) {
    profile = join(ROOT, '.tmp-profile');
    rmSync(profile, { recursive: true, force: true });
    mkdirSync(profile, { recursive: true });
  } else {
    profile = mkdtempSync(join(tmpdir(), 'wa-wake-smoke-'));
  }
  removeProfile = true;
}

const failures = [];
const check = (cond, msg) => {
  if (cond) console.log('  ok   ' + msg);
  else {
    console.log('  FAIL ' + msg);
    failures.push(msg);
  }
};

const consoleProblems = [];
function watchPage(page, label) {
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warn') consoleProblems.push(`${label} console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleProblems.push(`${label} pageerror: ${e.message}`));
}

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  userDataDir: profile,
  pipe: true,
  enableExtensions: [EXT],
  args: [
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    `--disable-extensions-except=${EXT}`,
  ],
});

try {
  console.log(`smoke: ${await browser.version()} (${executablePath})`);

  const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 15000 });
  const extId = new URL(swTarget.url()).host;
  check(Boolean(extId), `service worker started (extension id ${extId})`);
  const worker = await swTarget.worker();
  worker.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warn') consoleProblems.push(`service worker console.${m.type()}: ${m.text()}`);
  });

  // Manifest warnings and runtime errors as chrome://extensions shows them.
  const mgmt = await browser.newPage();
  await mgmt.goto('chrome://extensions/');
  const info = await mgmt.evaluate(async (id) => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    const all = await chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true });
    const e = all.find((x) => x.id === id);
    return e && { state: e.state, warnings: e.installWarnings, manifestErrors: e.manifestErrors, runtimeErrors: e.runtimeErrors.map((r) => r.message) };
  }, extId);
  check(info && info.state === 'ENABLED', 'extension is enabled');
  check(info && info.warnings.length === 0, 'no install warnings ' + JSON.stringify(info && info.warnings));
  check(info && info.manifestErrors.length === 0, 'no manifest errors ' + JSON.stringify(info && info.manifestErrors));

  const cspHook = () => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  };

  // ---- Options page ----------------------------------------------------
  const opts = await browser.newPage();
  watchPage(opts, 'options');
  await opts.evaluateOnNewDocument(cspHook);
  const optionsUrl = `chrome-extension://${extId}/options/options.html`;
  await opts.goto(optionsUrl);
  await opts.waitForFunction(() => document.querySelector('#problems li'));
  // Service worker state after start-up (read from an extension page:
  // the worker itself may already be idle).
    const sw = await opts.evaluate(async () => ({
    badge: await chrome.action.getBadgeText({}),
    alarm: Boolean(await chrome.alarms.get('wa-health')),
    permissions: (await chrome.permissions.getAll()).permissions,
  }));
  check(sw.badge === 'OFF', `badge shows OFF when disarmed (got "${sw.badge}")`);
  check(sw.alarm, 'health watchdog alarm is registered');
  check(JSON.stringify(sw.permissions.sort()) === JSON.stringify(['alarms', 'notifications', 'storage']), 'granted permissions are storage, alarms, notifications');

  await opts.type('#add-name', 'Alice (Manager)');
  await opts.click('#add-form button[type="submit"]');
  await opts.waitForFunction(() => document.querySelector('#watched .name')?.textContent === 'Alice (Manager)');
  await opts.type('#target-name', 'My 2nd phone');
  await opts.$eval('#target-name', (el) => el.dispatchEvent(new Event('change', { bubbles: true })));
  await opts.click('label[for="action-both"]');
  await opts.waitForFunction(() => document.getElementById('message-field').hidden === false);
  await opts.$eval('#esc-attempts', (el) => {
    el.value = '99';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 500));
  check((await opts.$eval('#esc-attempts', (el) => el.value)) === '20', 'out-of-range attempts are clamped to 20');

  await opts.reload();
  await opts.waitForFunction(() => document.querySelector('#watched .name'));
  const persisted = await opts.evaluate(() => ({
    watched: Array.from(document.querySelectorAll('#watched .name'), (e) => e.textContent),
    target: document.getElementById('target-name').value,
    action: document.querySelector('input[name="target-action"]:checked')?.value,
    problems: Array.from(document.querySelectorAll('#problems li'), (e) => e.textContent),
  }));
  check(JSON.stringify(persisted.watched) === '["Alice (Manager)"]', 'watched chat persists after reload');
  check(persisted.target === 'My 2nd phone' && persisted.action === 'both', 'wake target and action persist after reload');
  check(persisted.problems.length === 0, 'no setup problems listed once configured ' + JSON.stringify(persisted.problems));

  // Import from text: untrusted JSON is validated and never arms.
  await opts.$eval('details', (d) => (d.open = true));
  await opts.$eval('#json', (el) => {
    el.value = JSON.stringify({ app: 'wa-wake-alert', schemaVersion: 2, armed: true, watched: [{ name: 'Bob' }, 'junk', { name: '<img src=x onerror=alert(1)>' }], target: { name: 'My 2nd phone', action: 'evil' } });
  });
  await opts.click('#import-text');
  await opts.waitForFunction(() => document.querySelectorAll('#watched .name').length === 2);
  const imported = await opts.evaluate(() => ({
    names: Array.from(document.querySelectorAll('#watched .name'), (e) => e.textContent),
    imgs: document.querySelectorAll('#watched img').length,
    armed: document.getElementById('armed').checked,
    action: document.querySelector('input[name="target-action"]:checked')?.value,
  }));
  check(imported.imgs === 0 && imported.names[1] === '<img src=x onerror=alert(1)>', 'imported names are rendered as text');
  check(imported.armed === false && imported.action === 'call', 'import does not arm and rejects an invalid action');

  // Restore a known config for the popup checks.
  await opts.$eval('#json', (el) => {
    el.value = JSON.stringify({ schemaVersion: 2, watched: [{ name: 'Alice (Manager)' }], target: { name: 'My 2nd phone', action: 'call' } });
  });
  await opts.click('#import-text');
  await opts.waitForFunction(() => document.querySelectorAll('#watched .name').length === 1);
  check((await opts.evaluate(() => window.__csp)).length === 0, 'options page: no CSP violations');

  // ---- Popup page ------------------------------------------------------
  const popup = await browser.newPage();
  watchPage(popup, 'popup');
  await popup.evaluateOnNewDocument(cspHook);
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
  await popup.waitForFunction(() => document.getElementById('sum-target').textContent === 'My 2nd phone');
  const p1 = await popup.evaluate(() => ({
    watched: document.getElementById('sum-watched').textContent,
    target: document.getElementById('sum-target').textContent,
    setupHidden: document.getElementById('setup-card').hidden,
    wakeCardDisplay: getComputedStyle(document.getElementById('wake-card')).display,
    health: document.getElementById('health').textContent,
  }));
  check(p1.watched === '1 chat' && p1.target === 'My 2nd phone' && p1.setupHidden, 'popup summary shows the configuration');
  check(p1.wakeCardDisplay === 'none', 'popup Stop card is hidden when idle');
  check(p1.health === 'WhatsApp Web tab is not open', `popup reports no WhatsApp tab (got "${p1.health}")`);

  // Arm: with no WhatsApp tab the watchdog must flag a problem.
  await popup.click('#armed');
  await popup.waitForFunction(() => document.getElementById('armed-label').textContent === 'Armed');
  await new Promise((r) => setTimeout(r, 500));
  const armedBadge = await popup.evaluate(() => chrome.action.getBadgeText({}));
  check(armedBadge === '!', `badge shows ! when armed without a WhatsApp tab (got "${armedBadge}")`);

  // Test wake-up (two clicks) must fail safely: no WhatsApp tab exists.
  await popup.click('#test');
  await popup.click('#test');
  await popup.waitForFunction(() => document.getElementById('toast').textContent.length > 0);
  const toast = await popup.$eval('#toast', (el) => el.textContent);
  check(toast === 'WhatsApp Web tab is not open.', `test wake-up refuses without a WhatsApp tab (got "${toast}")`);

  await popup.click('#armed');
  await popup.waitForFunction(() => document.getElementById('armed-label').textContent === 'Disarmed');
  check((await popup.evaluate(() => window.__csp)).length === 0, 'popup page: no CSP violations');

  const pages = (await browser.pages()).map((p) => p.url());
  check(!pages.some((u) => /^https?:/.test(u)), 'no website was opened');

  const runtimeErrors = await mgmt.evaluate(async (id) => {
    const all = await chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true });
    return all.find((x) => x.id === id).runtimeErrors.map((r) => r.message);
  }, extId);
  check(runtimeErrors.length === 0, 'no runtime errors recorded by chrome://extensions ' + JSON.stringify(runtimeErrors));
  check(consoleProblems.length === 0, 'no console errors or warnings' + (consoleProblems.length ? ':\n       ' + consoleProblems.join('\n       ') : ''));
} catch (e) {
  failures.push(String((e && e.stack) || e));
  console.log('  FAIL ' + String((e && e.stack) || e));
} finally {
  await browser.close();
  if (removeProfile) rmSync(profile, { recursive: true, force: true });
}

if (failures.length) {
  console.log(`smoke: ${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('smoke: all checks passed');
