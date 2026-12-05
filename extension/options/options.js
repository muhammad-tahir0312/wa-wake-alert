import { h, clear, send, renderLog } from '../ui/dom.js';
import { LOG_LABELS } from '../lib/log.js';
import { normalizeSettings, findProblems, exportSettings, importSettings } from '../lib/settings.js';
import { parseKeywords, sameName } from '../lib/text.js';

const $ = (id) => document.getElementById(id);
let settings = normalizeSettings({});
let toastTimer = null;

function toast(text, cls) {
  const t = $('toast');
  t.textContent = text;
  t.className = 'toast small ' + (cls || 'ok');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.textContent = ''), 4000);
}

/** Read-modify-write so we never overwrite a concurrent change (e.g. the popup's arm switch). */
async function save(mutator, message) {
  const { settings: stored } = await chrome.storage.local.get('settings');
  const next = normalizeSettings(mutator(normalizeSettings(stored)));
  await chrome.storage.local.set({ settings: next });
  settings = next;
  renderProblems();
  if (message !== false) toast(message || 'Saved.');
}

function renderProblems() {
  clear($('problems'));
  for (const p of findProblems(settings)) $('problems').append(h('li', { text: p }));
}

function renderWatched() {
  const ul = $('watched');
  clear(ul);
  if (!settings.watched.length) {
    ul.append(h('li', { class: 'muted', text: 'No watched chats yet.' }));
    return;
  }
  settings.watched.forEach((w, i) => {
    const id = 'w' + i;
    const update = (patch) => save((s) => ({ ...s, watched: s.watched.map((x) => (sameName(x.name, w.name) ? { ...x, ...patch } : x)) }));
    ul.append(
      h('li', {}, [
        h('span', { class: 'name', text: w.name }),
        h('button', {
          type: 'button',
          text: 'Remove',
          attrs: { 'aria-label': 'Remove ' + w.name },
          on: { click: () => save((s) => ({ ...s, watched: s.watched.filter((x) => !sameName(x.name, w.name)) }), 'Removed.').then(renderWatched) },
        }),
        h('div', { class: 'opts' }, [
          h('label', { attrs: { for: id + 'm' } }, [
            h('input', { type: 'checkbox', id: id + 'm', checked: w.onMessage, on: { change: (e) => update({ onMessage: e.target.checked }) } }),
            ' Messages',
          ]),
          h('label', { attrs: { for: id + 'c' } }, [
            h('input', { type: 'checkbox', id: id + 'c', checked: w.onCall, on: { change: (e) => update({ onCall: e.target.checked }) } }),
            ' Calls',
          ]),
          h('label', { attrs: { for: id + 'k' }, class: 'small', text: 'Keywords' }),
          h('input', {
            type: 'text',
            id: id + 'k',
            value: w.keywords.join(', '),
            placeholder: 'any message (or: urgent, server down)',
            maxLength: 1000,
            on: { change: (e) => update({ keywords: parseKeywords(e.target.value) }) },
          }),
        ]),
      ]),
    );
  });
}

function renderSeen(names) {
  const dl = $('seen-chats');
  clear(dl);
  for (const n of names.slice().sort((a, b) => a.localeCompare(b))) dl.append(h('option', { value: n }));
}

function fillForm() {
  $('armed').checked = settings.armed;
  $('armed-label').textContent = settings.armed ? 'Armed' : 'Disarmed';
  $('target-name').value = settings.target.name;
  $('target-action').value = settings.target.action;
  $('target-message').value = settings.target.messageText;
  $('esc-attempts').value = settings.escalation.attempts;
  $('esc-gap').value = settings.escalation.gapSeconds;
  $('esc-ring').value = settings.escalation.ringSeconds;
  $('cooldown').value = settings.cooldownMinutes;
  $('sched-enabled').checked = settings.schedule.enabled;
  $('sched-start').value = settings.schedule.start;
  $('sched-end').value = settings.schedule.end;
  $('alert-notify').checked = settings.alerts.notification;
  $('alert-sound').checked = settings.alerts.sound;
  $('alert-sound-secs').value = settings.alerts.soundSeconds;
  $('watchdog').checked = settings.watchdog.enabled;
  renderWatched();
  renderProblems();
}

async function load() {
  const state = await send('ui:getState');
  if (!state || !state.settings) {
    toast('Could not reach the extension background.', 'danger-text');
    return;
  }
  settings = state.settings;
  fillForm();
  renderSeen(state.seenChats || []);
  renderLog($('log'), state.log, LOG_LABELS);
}

// Generic field bindings: element id -> settings patch.
const fields = {
  'target-name': (v, s) => ({ ...s, target: { ...s.target, name: v } }),
  'target-action': (v, s) => ({ ...s, target: { ...s.target, action: v } }),
  'target-message': (v, s) => ({ ...s, target: { ...s.target, messageText: v } }),
  'esc-attempts': (v, s) => ({ ...s, escalation: { ...s.escalation, attempts: v } }),
  'esc-gap': (v, s) => ({ ...s, escalation: { ...s.escalation, gapSeconds: v } }),
  'esc-ring': (v, s) => ({ ...s, escalation: { ...s.escalation, ringSeconds: v } }),
  cooldown: (v, s) => ({ ...s, cooldownMinutes: v }),
  'sched-enabled': (v, s) => ({ ...s, schedule: { ...s.schedule, enabled: v } }),
  'sched-start': (v, s) => ({ ...s, schedule: { ...s.schedule, start: v } }),
  'sched-end': (v, s) => ({ ...s, schedule: { ...s.schedule, end: v } }),
  'alert-notify': (v, s) => ({ ...s, alerts: { ...s.alerts, notification: v } }),
  'alert-sound': (v, s) => ({ ...s, alerts: { ...s.alerts, sound: v } }),
  'alert-sound-secs': (v, s) => ({ ...s, alerts: { ...s.alerts, soundSeconds: v } }),
  watchdog: (v, s) => ({ ...s, watchdog: { enabled: v } }),
};
for (const [id, patch] of Object.entries(fields)) {
  $(id).addEventListener('change', async (e) => {
    const el = e.target;
    const value = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    await save((s) => patch(value, s));
    fillForm(); // show clamped / normalised values
  });
}

$('armed').addEventListener('change', async (e) => {
  await send('ui:setArmed', { armed: e.target.checked });
  await load();
});

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('add-name').value.trim();
  if (!name) return;
  if (settings.watched.some((w) => sameName(w.name, name))) {
    toast('Already watched.', 'warn');
    return;
  }
  await save((s) => ({ ...s, watched: [...s.watched, { name, onMessage: true, onCall: true, keywords: [] }] }), 'Added ' + name + '.');
  $('add-name').value = '';
  renderWatched();
  $('add-name').focus();
});

$('clear-log').addEventListener('click', async () => {
  await send('ui:clearLog');
  load();
});

$('clear-seen').addEventListener('click', async () => {
  await send('ui:clearSeen');
  toast('Seen chat names forgotten.');
  load();
});

let testConfirmUntil = 0;
$('test').addEventListener('click', async () => {
  const btn = $('test');
  if (Date.now() > testConfirmUntil) {
    testConfirmUntil = Date.now() + 5000;
    btn.textContent = 'Click again to really call';
    setTimeout(() => (btn.textContent = 'Test wake-up'), 5000);
    return;
  }
  testConfirmUntil = 0;
  btn.textContent = 'Test wake-up';
  const res = await send('ui:testWake');
  toast(res && res.ok ? 'Test wake-up started. Use Stop in the popup to end it.' : (res && res.error) || 'Test failed.', res && res.ok ? 'ok' : 'danger-text');
  load();
});

$('export').addEventListener('click', () => {
  const json = exportSettings(settings);
  $('json').value = json;
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = h('a', { href: url, download: 'wa-wake-alert-settings.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

async function doImport(text) {
  try {
    const imported = importSettings(text);
    // Importing never arms the extension by itself.
    await save(() => ({ ...imported, armed: settings.armed }), 'Settings imported.');
    fillForm();
  } catch (err) {
    toast('Import failed: ' + err.message, 'danger-text');
  }
}

$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) await doImport(await file.text());
  e.target.value = '';
});
$('import-text').addEventListener('click', () => doImport($('json').value));

$('selectors').addEventListener('click', async () => {
  const ul = $('selector-report');
  clear(ul);
  const res = await send('ui:selectorReport');
  if (!res || !res.ok) {
    ul.append(h('li', { class: 'danger-text', text: (res && res.error) || 'Failed.' }));
    return;
  }
  for (const [key, sel] of Object.entries(res.report)) {
    ul.append(h('li', { class: sel ? 'ok' : 'muted', text: (sel ? 'found  ' : 'absent ') + key + (sel ? '  ' + sel : '') }));
  }
  ul.append(h('li', { class: 'muted', text: 'Some keys (call buttons, incoming call) are only present in certain screens.' }));
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.log) send('ui:getState').then((s) => s && s.log && renderLog($('log'), s.log, LOG_LABELS));
  if (changes.settings) {
    const next = normalizeSettings(changes.settings.newValue);
    if (next.armed !== settings.armed) {
      settings = next;
      fillForm();
    }
  }
});

load();
