// Captures screenshots of the popup and options page in light and dark
// themes, with placeholder data, into docs/screenshots/.
//
// Same safety model as scripts/smoke.mjs: a throwaway profile, only the
// extension's own pages are opened, and every host name resolves to nothing.
// States that need a live WhatsApp tab (logged in, a running wake-up, a
// selector report) are simulated by answering those few messages inside the
// screenshot page itself; nothing in extension/ is changed for it.
//
// Usage: npm run screenshots   (CHROME_PATH=/path/to/chromium to pick a browser)

/* global chrome -- used only inside page.evaluate() callbacks */
import { existsSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
const OUT = join(ROOT, 'docs', 'screenshots');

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

const puppeteer = (await import('puppeteer-core')).default;
const executablePath = findBrowser();
if (!executablePath) {
  console.log('screenshots: no Chromium-based browser found; set CHROME_PATH');
  process.exit(1);
}
const isSnap = executablePath.startsWith('/snap/') || executablePath === '/usr/bin/chromium-browser';
let profile;
if (isSnap) {
  profile = join(ROOT, '.tmp-profile');
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
} else {
  profile = mkdtempSync(join(tmpdir(), 'wa-wake-shots-'));
}
mkdirSync(OUT, { recursive: true });

// ---- Placeholder data ------------------------------------------------------
const MIN = 60_000;
function sampleLog(now) {
  return [
    { t: now - 190 * MIN, type: 'armed' },
    { t: now - 150 * MIN, type: 'ignored', chat: 'Family group', detail: 'message: no-keyword' },
    { t: now - 95 * MIN, type: 'health', detail: 'logged-out' },
    { t: now - 90 * MIN, type: 'health', detail: 'ok' },
    { t: now - 42 * MIN, type: 'trigger', chat: 'Alice (Manager)', detail: 'call' },
    { t: now - 41 * MIN, type: 'wake', detail: 'calling #1' },
    { t: now - 40 * MIN, type: 'wake', detail: 'finished: answered' },
    { t: now - 12 * MIN, type: 'ignored', chat: 'On-call rota (Ops)', detail: 'message: cooldown' },
  ];
}
const SETTINGS = {
  schemaVersion: 2,
  armed: true,
  watched: [
    { name: 'Alice (Manager)', onMessage: true, onCall: true, keywords: [] },
    { name: 'On-call rota (Ops)', onMessage: true, onCall: false, keywords: ['urgent', 'server down', 'P1'] },
    { name: 'Family group with a very long name that will not fit on one line', onMessage: false, onCall: true, keywords: [] },
  ],
  target: { name: 'My 2nd phone', action: 'both', messageText: 'WAKE UP! Urgent WhatsApp from {contact}.' },
  escalation: { attempts: 4, gapSeconds: 60, ringSeconds: 45 },
  cooldownMinutes: 10,
  schedule: { enabled: true, start: '23:00', end: '07:30' },
  alerts: { notification: true, sound: true, soundSeconds: 30 },
  watchdog: { enabled: true },
};
const SEEN = ['Alice (Manager)', 'Bob (Ops lead)', 'Family group', 'My 2nd phone', 'On-call rota (Ops)'];
const SELECTOR_REPORT = {
  chatList: '#pane-side', qrCode: null, loading: null, chatRow: '[role="listitem"]', rowTitle: 'span[dir="auto"][title]',
  rowUnread: '[aria-label*="unread"]', rowPreview: 'span[title]', rowTime: 'div._ak8i', rowMissedCallIcon: null,
  incomingCall: null, incomingCallAccept: null, incomingCallerName: null, searchBox: '[aria-label="Search input textbox"]',
  searchClear: null, messageResultMarker: null, openChatHeader: '#main header', openChatTitle: '#main header span[title]',
  composer: 'footer [contenteditable="true"]', sendButton: null, voiceCallButton: '[aria-label="Voice call"]',
  callMenuButton: null, callMenuVoiceItem: null, endCallButton: null, callTimer: null, callContainer: null,
};

/** Runs in the page before its scripts: answers WhatsApp-dependent messages. */
function installFakes(fake) {
  if (!fake) return;
  const real = chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.runtime.sendMessage = async (msg, ...rest) => {
    if (msg && msg.type === 'ui:checkHealth') return { ok: true, status: fake.health || 'unknown' };
    if (msg && msg.type === 'ui:selectorReport' && fake.report) return { ok: true, report: fake.report };
    const res = await real(msg, ...rest);
    if (msg && msg.type === 'ui:getState' && res && res.runtime) {
      if (fake.tabOpen !== undefined) res.tabOpen = fake.tabOpen;
      if (fake.health) res.runtime.health = { ...res.runtime.health, status: fake.health };
      if (fake.wake) res.runtime.wake = fake.wake;
    }
    return res;
  };
  window.__fakesInstalled = true;
}

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  userDataDir: profile,
  pipe: true,
  enableExtensions: [EXT],
  args: ['--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND', `--disable-extensions-except=${EXT}`],
});

const shots = [];
try {
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  const base = `chrome-extension://${extId}`;

  // Right after start-up Chromium can swap an extension page's frame while
  // it loads, so page work is retried a few times.
  async function retry(label, fn) {
    for (let i = 1; ; i++) {
      try {
        return await fn();
      } catch (e) {
        if (i >= 3) throw e;
        console.log(`  retrying ${label}: ${e.message}`);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }
  async function seed(data) {
    await retry('seed', async () => {
      const page = await browser.newPage();
      try {
        await page.goto(`${base}/options/options.html`, { waitUntil: 'load' });
        await page.evaluate(async (d) => {
          await chrome.storage.local.clear();
          await chrome.storage.local.set(d);
        }, data);
      } finally {
        await page.close().catch(() => {});
      }
    });
  }

  const capture = (name, o) => retry(name, () => captureOnce(name, o));
  async function captureOnce(name, { path, width, height, theme, fake, fullPage = true, before }) {
    const page = await browser.newPage();
    try {
      await shoot(page, name, { path, width, height, theme, fake, fullPage, before });
    } finally {
      await page.close().catch(() => {});
    }
  }
  async function shoot(page, name, { path, width, height, theme, fake, fullPage, before }) {
    // Popups are small, so they get 2x pixels; the long options page stays at 1x.
    const deviceScaleFactor = width < 400 ? 2 : 1;
    page.on('pageerror', (e) => console.log(`  ${name}: pageerror ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && console.log(`  ${name}: console ${m.text()}`));
    await page.setViewport({ width, height, deviceScaleFactor });
    await page.emulateMediaFeatures([
      { name: 'prefers-color-scheme', value: theme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ]);
    await page.evaluateOnNewDocument(installFakes, fake || null);
    await page.goto(`${base}/${path}`);
    if (fake && !(await page.evaluate(() => window.__fakesInstalled === true))) throw new Error(`${name}: fakes not installed`);
    await new Promise((r) => setTimeout(r, 600));
    if (before) await before(page);
    const file = join(OUT, `${name}-${theme}.png`);
    if (width < 400) {
      // Chrome caps popups at 600px tall: report any state that needs to scroll.
      const m = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      const notes = [];
      if (m.h > 600) notes.push(`${m.h}px tall (popup cap is 600px)`);
      if (m.w > m.cw) notes.push(`horizontal overflow ${m.w}px > ${m.cw}px`);
      if (notes.length) console.log(`  note ${name}-${theme}: ${notes.join(', ')}`);
    }
    if (fullPage) {
      // Grow the viewport to the whole page instead of using fullPage, so
      // sticky headers are drawn once, at the top, where they belong.
      await page.evaluate(() => window.scrollTo(0, 0));
      const full = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewport({ width, height: Math.max(height, full), deviceScaleFactor });
      await new Promise((r) => setTimeout(r, 200));
    }
    await page.screenshot({ path: file });
    shots.push(file);
  }

  const now = Date.now();
  const configured = { settings: SETTINGS, log: sampleLog(now), seenChats: SEEN };
  const popup = { path: 'popup/popup.html', width: 368, height: 600 };
  const okFake = { tabOpen: true, health: 'ok' };

  for (const theme of ['light', 'dark']) {
    // First run: nothing configured.
    await seed({ seenChats: SEEN });
    await capture('popup-first-run', { ...popup, theme, fake: { tabOpen: true, health: 'unknown' } });
    await capture('options-first-run', { path: 'options/options.html', width: 1280, height: 800, theme, fake: { tabOpen: true, health: 'unknown' } });

    // Configured, armed, WhatsApp logged in.
    await seed(configured);
    await capture('popup-armed', { ...popup, theme, fake: okFake });
    await capture('popup-waking', {
      ...popup,
      theme,
      fake: { ...okFake, wake: { active: true, contact: 'Alice (Manager)', phase: 'calling', attempt: 2, startedAt: now } },
    });
    await capture('popup-no-tab', { ...popup, theme, fake: { tabOpen: false } });
    await capture('popup-confirm-test', { ...popup, theme, fake: okFake, before: (page) => page.click('#test') });
    const runSelectorCheck = async (page) => {
      await page.click('#selectors');
      await page.waitForSelector('#selector-report li');
      await new Promise((r) => setTimeout(r, 200));
    };
    await capture('options', { path: 'options/options.html', width: 1280, height: 800, theme, fake: { ...okFake, report: SELECTOR_REPORT }, before: runSelectorCheck });
    await capture('options-top', { path: 'options/options.html', width: 1280, height: 800, theme, fake: okFake, fullPage: false });
    await capture('options-narrow', { path: 'options/options.html', width: 420, height: 800, theme, fake: { ...okFake, report: SELECTOR_REPORT }, before: runSelectorCheck });
  }

  // Validation and feedback states, light theme only.
  await seed({ ...configured, settings: { ...SETTINGS, watched: [...SETTINGS.watched, { name: 'Bob (Ops lead)', onMessage: false, onCall: false, keywords: [] }] } });
  await capture('options-states', {
    path: 'options/options.html',
    width: 1280,
    height: 800,
    theme: 'light',
    fake: okFake,
    before: async (page) => {
      await page.type('#add-name', 'alice (manager)');
      await page.click('#add-form button[type="submit"]');
      await page.$eval('#esc-attempts', (el) => {
        el.value = '99';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.$eval('#esc-gap', (el) => {
        el.value = '3';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.click('#test');
      await new Promise((r) => setTimeout(r, 300));
    },
  });

  const pages = (await browser.pages()).map((p) => p.url());
  if (pages.some((u) => /^https?:/.test(u))) throw new Error('a website was opened');
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
for (const f of shots) console.log('  wrote ' + f.slice(ROOT.length + 1));
console.log(`screenshots: ${shots.length} files`);
