import { h, clear, send, renderLog, hydrateIcons, enterActivatesToggles, icon, healthOf, setPill, plural, formatDuration, createToaster, twoClickConfirm, wireStepper, switchEl } from '../ui/dom.js';
import { LOG_LABELS } from '../lib/log.js';
import { normalizeSettings, findProblems, exportSettings, importSettings, renderMessage, MAX_WATCHED } from '../lib/settings.js';
import { parseKeywords, sameName } from '../lib/text.js';
import { attachCombobox } from '../ui/combobox.js';

const $ = (id) => document.getElementById(id);

hydrateIcons();
enterActivatesToggles();
const toast = createToaster($('toast'), 2500);
let settings = normalizeSettings({});
let logEntries = [];
let seenCount = 0;
let rowSeq = 0;

// ---- Saving -------------------------------------------------------------------

/**
 * Read-modify-write so we never overwrite a concurrent change (e.g. the
 * popup's arm switch). Saves are queued so two quick edits can't race.
 */
let saveQueue = Promise.resolve();
function save(mutator, message) {
  const run = async () => {
    const { settings: stored } = await chrome.storage.local.get('settings');
    const next = normalizeSettings(mutator(normalizeSettings(stored)));
    await chrome.storage.local.set({ settings: next });
    settings = next;
    renderProblems();
    if (message !== false) toast(message || 'Saved');
    return next;
  };
  const p = saveQueue.then(run, run);
  saveQueue = p.catch(() => {});
  return p;
}

// ---- Rendering ---------------------------------------------------------------

function renderProblems() {
  const list = findProblems(settings);
  clear($('problems'));
  for (const p of list) $('problems').append(h('li', { text: p }));
  $('problems-box').hidden = list.length === 0;
  renderTargetError();
}

function renderHealth(state) {
  setPill($('health-pill'), healthOf(state), $('health'));
}

function renderArmed() {
  $('armed').checked = settings.armed;
  $('armed-label').textContent = settings.armed ? 'Armed' : 'Disarmed';
  $('arm-control').dataset.state = settings.armed ? 'on' : 'off';
}

function triggerText(w) {
  if (w.onMessage && w.onCall) return w.keywords.length ? `Calls, and messages with ${plural(w.keywords.length, 'keyword')}` : 'Wakes on messages and calls';
  if (w.onMessage) return w.keywords.length ? `Messages with ${plural(w.keywords.length, 'keyword')}` : 'Wakes on messages only';
  if (w.onCall) return 'Wakes on calls only';
  return 'Never wakes you: both triggers are off';
}

function firstLetter(name) {
  const ch = Array.from(name.replace(/^[^\p{L}\p{N}]+/u, ''))[0] || '#';
  return ch.toLocaleUpperCase();
}

/** One watched chat row. Updates itself in place so focus is never lost. */
function watchRow(initial) {
  const n = ++rowSeq;
  let w = initial;
  const ids = { m: `w${n}-msg`, c: `w${n}-call`, k: `w${n}-kw`, kh: `w${n}-kw-help`, err: `w${n}-err` };

  const sub = h('span', { class: 'watch-sub' });
  const err = h('p', { id: ids.err, class: 'error-msg', hidden: true, text: 'Turn on messages or calls, otherwise this chat never wakes you.' });
  const chips = h('span', { class: 'chips', attrs: { role: 'list', 'aria-label': 'Keywords' } });
  const kwInput = h('input', {
    type: 'text',
    id: ids.k,
    maxLength: 100,
    placeholder: 'Add a keyword, then press Enter',
    attrs: { 'aria-describedby': ids.kh, autocomplete: 'off' },
  });
  const kwHelp = h('p', { id: ids.kh, class: 'help' });
  const li = h('li', { class: 'watch-item' });

  const update = async (patch, message) => {
    w = { ...w, ...patch };
    refresh();
    await save((s) => ({ ...s, watched: s.watched.map((x) => (sameName(x.name, w.name) ? { ...x, ...patch } : x)) }), message);
  };

  function renderChips() {
    clear(chips);
    w.keywords.forEach((k) => {
      chips.append(
        h('span', { class: 'chip', attrs: { role: 'listitem' } }, [
          h('span', { class: 'chip-text', text: k, attrs: { title: k } }),
          h('button', {
            type: 'button',
            attrs: { 'aria-label': `Remove keyword ${k}` },
            on: {
              click: () => {
                update({ keywords: w.keywords.filter((x) => x !== k) }, `Keyword "${k}" removed`);
                kwInput.focus();
              },
            },
          }, [icon('x')]),
        ]),
      );
    });
  }

  function refresh() {
    sub.textContent = triggerText(w);
    const invalid = !w.onMessage && !w.onCall;
    err.hidden = !invalid;
    li.classList.toggle('is-invalid', invalid);
    kwInput.disabled = !w.onMessage;
    kwInput.placeholder = w.keywords.length ? 'Add another keyword' : 'Any message (or add keywords)';
    kwHelp.textContent = w.onMessage
      ? 'Only messages containing one of these words wake you. Leave empty for any message. Calls ignore keywords.'
      : 'Keywords only apply to messages, which are off for this chat.';
    renderChips();
  }

  function addKeywords(text) {
    const add = parseKeywords(text).filter((k) => !w.keywords.some((x) => x.toLowerCase() === k.toLowerCase()));
    kwInput.value = '';
    if (add.length) update({ keywords: parseKeywords([...w.keywords, ...add]) }, add.length === 1 ? `Keyword "${add[0]}" added` : 'Keywords added');
  }

  kwInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addKeywords(kwInput.value);
    } else if (e.key === 'Backspace' && !kwInput.value && w.keywords.length) {
      update({ keywords: w.keywords.slice(0, -1) }, 'Keyword removed');
    }
  });
  kwInput.addEventListener('blur', () => kwInput.value.trim() && addKeywords(kwInput.value));
  // Pasting "a, b, c" or the old comma-separated format still works.
  kwInput.addEventListener('change', () => kwInput.value.includes(',') && addKeywords(kwInput.value));

  const chipBox = h('div', { class: 'chip-input', on: { click: (e) => e.target === e.currentTarget && kwInput.focus() } }, [chips, kwInput]);

  li.append(
    h('div', { class: 'watch-head' }, [
      h('span', { class: 'avatar', text: firstLetter(w.name), attrs: { 'aria-hidden': 'true' } }),
      h('div', { class: 'watch-title' }, [h('span', { class: 'name', text: w.name, attrs: { title: w.name } }), sub]),
      h('button', {
        type: 'button',
        class: 'btn btn-ghost btn-icon danger',
        title: 'Remove',
        attrs: { 'aria-label': 'Remove ' + w.name },
        on: { click: () => removeWatched(w.name, li) },
      }, [icon('trash')]),
    ]),
    h('div', { class: 'watch-body' }, [
      h('fieldset', { class: 'watch-triggers' }, [
        h('legend', { class: 'field-label small', text: 'Wake me for' }),
        withIcon(switchEl({ id: ids.m, checked: w.onMessage, label: 'Messages', describedBy: ids.err, onChange: (v) => update({ onMessage: v }) }), 'message'),
        withIcon(switchEl({ id: ids.c, checked: w.onCall, label: 'Calls', describedBy: ids.err, onChange: (v) => update({ onCall: v }) }), 'phone'),
      ]),
      h('div', { class: 'field watch-keywords' }, [
        h('label', { class: 'field-label', attrs: { for: ids.k } }, ['Keywords ', h('span', { class: 'opt', text: '(optional)' })]),
        chipBox,
        kwHelp,
      ]),
      err,
    ]),
  );
  refresh();
  return li;
}

function withIcon(label, name) {
  const text = label.querySelector('.switch-text');
  text.prepend(icon(name));
  return label;
}

async function removeWatched(name, li) {
  const list = [...$('watched').children];
  const idx = list.indexOf(li);
  await save((s) => ({ ...s, watched: s.watched.filter((x) => !sameName(x.name, name)) }), `Removed ${name}`);
  renderWatched();
  // Keep keyboard focus nearby: the next row's remove button, or the add field.
  const buttons = $('watched').querySelectorAll('.watch-head .btn');
  (buttons[Math.min(idx, buttons.length - 1)] || $('add-name')).focus();
}

function renderWatched() {
  const ul = $('watched');
  clear(ul);
  $('watched-count').textContent = String(settings.watched.length);
  $('watched-count').className = settings.watched.length ? 'badge badge-accent' : 'badge';
  $('watched-count').setAttribute('aria-label', plural(settings.watched.length, 'watched chat'));
  if (!settings.watched.length) {
    ul.append(
      h('li', { class: 'empty' }, [
        h('span', { class: 'empty-icon' }, [icon('users', 'icon-lg')]),
        h('p', { class: 'empty-title', text: 'No watched chats yet' }),
        h('p', { text: 'Add the people or groups who should be able to wake you, for example "Alice (Manager)".' }),
      ]),
    );
    return;
  }
  for (const w of settings.watched) ul.append(watchRow(w));
}

let seenNames = [];
function renderSeen(names) {
  seenCount = names.length;
  seenNames = names.slice().sort((a, b) => a.localeCompare(b));
  addCombo.refresh();
  targetCombo.refresh();
  $('seen-help').textContent = seenCount
    ? `${plural(seenCount, 'chat name')} remembered from your chat list, used only for suggestions.`
    : 'No names remembered yet. They are collected from your chat list for suggestions.';
  $('clear-seen').disabled = seenCount === 0;
}

function renderTargetError() {
  const clash = settings.target.name && settings.watched.some((w) => sameName(w.name, settings.target.name));
  $('target-error').textContent = clash ? 'This chat is also in your watched list, so it would wake itself. Pick a different chat.' : '';
  $('target-error').hidden = !clash;
  if (clash) $('target-name').setAttribute('aria-invalid', 'true');
  else $('target-name').removeAttribute('aria-invalid');
}

const ACTION_HELP = {
  call: 'Places voice calls to the wake target, repeating as set under Escalation.',
  message: 'Sends one message to the wake target. No calls are placed.',
  both: 'Sends the message first, then places voice calls.',
};

function renderTarget() {
  const a = settings.target.action;
  for (const r of document.querySelectorAll('input[name="target-action"]')) r.checked = r.value === a;
  $('action-help').textContent = ACTION_HELP[a];
  $('message-field').hidden = a === 'call';
  const example = settings.watched[0] ? settings.watched[0].name : 'Alice (Manager)';
  const preview = $('message-preview');
  clear(preview);
  preview.append(h('span', { class: 'preview-label', text: 'Preview' }), renderMessage($('target-message').value || settings.target.messageText, example));
}

function renderEscalation() {
  const e = settings.escalation;
  const calls = settings.target.action !== 'message';
  const total = e.attempts * e.ringSeconds + (e.attempts - 1) * e.gapSeconds;
  $('esc-summary').textContent = calls
    ? `Up to ${plural(e.attempts, 'call')} of ${e.ringSeconds} s each, ${e.gapSeconds} s apart: about ${formatDuration(total)} in total if you don't answer.`
    : 'Your action is "Message", so these call settings are not used.';
  for (const id of ['esc-attempts', 'esc-gap', 'esc-ring']) $(id).closest('.field').classList.toggle('is-off', !calls);
}

function renderSchedule() {
  const s = settings.schedule;
  $('sched-times').classList.toggle('is-off', !s.enabled);
  $('sched-start').disabled = !s.enabled;
  $('sched-end').disabled = !s.enabled;
  let summary = '';
  if (s.enabled) {
    if (s.start === s.end) summary = 'All day (start equals end)';
    else if (s.start > s.end) summary = `Overnight, ${s.start} to ${s.end} next day`;
    else summary = `Daily, ${s.start} to ${s.end}`;
  }
  $('sched-summary').textContent = summary;
}

function renderAlerts() {
  $('alert-sound-secs').disabled = !settings.alerts.sound;
  $('alert-sound-secs').closest('.sound-secs').classList.toggle('is-off', !settings.alerts.sound);
}

const steppers = [];

function fillForm() {
  renderArmed();
  $('target-name').value = settings.target.name;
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
  renderTarget();
  renderEscalation();
  renderSchedule();
  renderAlerts();
  renderProblems();
  for (const sync of steppers) sync();
}

/** Re-render dependent bits after a field save, without rebuilding the form. */
function refreshDerived() {
  renderTarget();
  renderEscalation();
  renderSchedule();
  renderAlerts();
  for (const sync of steppers) sync();
}

function logFilter() {
  const v = (document.querySelector('input[name="log-filter"]:checked') || {}).value || 'all';
  return v === 'all' ? null : (d) => d.group === v;
}

function renderEvents() {
  const empty = logEntries.length ? 'No events match this filter.' : 'No events yet. Activity from watched chats and wake-ups will show here.';
  renderLog($('log'), logEntries, LOG_LABELS, 200, logFilter(), empty);
  $('clear-log').disabled = logEntries.length === 0;
}

async function load() {
  const state = await send('ui:getState');
  if (!state || !state.settings) {
    toast('Could not reach the extension background.', 'danger');
    return;
  }
  settings = state.settings;
  logEntries = state.log || [];
  fillForm();
  renderHealth(state);
  renderSeen(state.seenChats || []);
  renderEvents();
}

// ---- Field bindings --------------------------------------------------------------

const fields = {
  'target-name': (v, s) => ({ ...s, target: { ...s.target, name: v } }),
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

/** The stored value for a field id, used to show clamped numbers. */
function storedValue(id) {
  const s = settings;
  return {
    'esc-attempts': s.escalation.attempts,
    'esc-gap': s.escalation.gapSeconds,
    'esc-ring': s.escalation.ringSeconds,
    cooldown: s.cooldownMinutes,
    'alert-sound-secs': s.alerts.soundSeconds,
    'target-name': s.target.name,
    'target-message': s.target.messageText,
    'sched-start': s.schedule.start,
    'sched-end': s.schedule.end,
  }[id];
}

function numberMessage(el, text, kind) {
  const msg = $(el.id + '-msg');
  if (!msg) return;
  msg.textContent = text || '';
  msg.hidden = !text;
  msg.className = kind === 'note' ? 'note-msg' : 'error-msg';
  const stepper = el.closest('.stepper');
  if (stepper) stepper.classList.toggle('is-invalid', kind === 'error' && Boolean(text));
  if (kind === 'error' && text) el.setAttribute('aria-invalid', 'true');
  else el.removeAttribute('aria-invalid');
}

// Live validation while typing a number.
for (const el of document.querySelectorAll('input[type="number"]')) {
  el.addEventListener('input', () => {
    const v = el.value.trim();
    const min = Number(el.min);
    const max = Number(el.max);
    if (v === '' || !Number.isFinite(Number(v))) numberMessage(el, `Enter a number from ${min} to ${max}.`, 'error');
    else if (Number(v) < min || Number(v) > max) numberMessage(el, `Must be between ${min} and ${max}.`, 'error');
    else numberMessage(el, '', 'error');
  });
}

for (const [id, patch] of Object.entries(fields)) {
  $(id).addEventListener('change', async (e) => {
    const el = e.target;
    if (el.type === 'number' && (el.value.trim() === '' || !Number.isFinite(Number(el.value)))) {
      // Nothing usable typed: put the saved value back instead of a default.
      el.value = storedValue(id);
      numberMessage(el, `Kept ${el.value}. Enter a number from ${el.min} to ${el.max}.`, 'note');
      refreshDerived();
      return;
    }
    let value = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    if (id === 'target-name' || id === 'target-message') value = String(value);
    await save((s) => patch(value, s));
    // Show clamped / normalised values, and say so when a number was adjusted.
    const stored = storedValue(id);
    if (stored !== undefined && el.type !== 'checkbox') {
      const typed = el.value;
      el.value = stored;
      if (el.type === 'number') {
        if (String(stored) !== String(typed).trim()) {
          const why = Number(typed) > Number(el.max) ? 'the maximum' : Number(typed) < Number(el.min) ? 'the minimum' : 'the saved value';
          numberMessage(el, `Adjusted to ${stored}, ${why}.`, 'note');
        } else numberMessage(el, '', 'error');
      }
    }
    refreshDerived();
  });
}

// Live preview while typing the message.
$('target-message').addEventListener('input', renderTarget);

for (const r of document.querySelectorAll('input[name="target-action"]')) {
  r.addEventListener('change', async () => {
    if (!r.checked) return;
    await save((s) => ({ ...s, target: { ...s.target, action: r.value } }));
    refreshDerived();
  });
}

for (const root of document.querySelectorAll('.stepper')) steppers.push(wireStepper(root));

$('armed').addEventListener('change', async (e) => {
  await send('ui:setArmed', { armed: e.target.checked });
  toast(e.target.checked ? 'Armed: watching WhatsApp Web' : 'Disarmed');
  await load();
});

// ---- Chat name suggestions ------------------------------------------------------

const noSuggestions = (term) =>
  seenCount === 0
    ? 'No chats loaded yet. Click "Load chats from WhatsApp".'
    : term
      ? 'No matching chat. You can still type the exact name.'
      : '';
const addCombo = attachCombobox($('add-name'), {
  getOptions: () =>
    seenNames.filter((n) => !settings.watched.some((w) => sameName(w.name, n)) && !(settings.target.name && sameName(settings.target.name, n))),
  emptyText: noSuggestions,
});
const targetCombo = attachCombobox($('target-name'), {
  getOptions: () => seenNames.filter((n) => !settings.watched.some((w) => sameName(w.name, n))),
  emptyText: noSuggestions,
  onPick: () => $('target-name').dispatchEvent(new Event('change', { bubbles: true })),
});

let loadingChats = false;
async function loadChats(auto) {
  if (loadingChats) return;
  loadingChats = true;
  const btn = $('load-chats');
  const status = $('load-chats-status');
  btn.disabled = true;
  status.textContent = 'Reading your chat list: WhatsApp comes to the front for a few seconds…';
  try {
    const res = await send('ui:collectChats');
    if (res && res.ok) {
      status.textContent =
        res.count < 25
          ? `Found only ${plural(res.count, 'chat')}. If you have more, keep the WhatsApp tab open and visible, then click again.`
          : `Found ${plural(res.count, 'chat')}.`;
      if (!auto) toast(`Loaded ${plural(res.count, 'chat')} from WhatsApp`);
    } else {
      status.textContent = (res && res.error) || 'Could not load chats.';
    }
  } catch {
    status.textContent = 'Could not load chats.';
  } finally {
    btn.disabled = false;
    loadingChats = false;
  }
}
$('load-chats').addEventListener('click', () => loadChats(false));

// ---- Watched chats: add ---------------------------------------------------------

function addError(text) {
  $('add-error').textContent = text || '';
  $('add-error').hidden = !text;
  if (text) $('add-name').setAttribute('aria-invalid', 'true');
  else $('add-name').removeAttribute('aria-invalid');
}
$('add-name').addEventListener('input', () => addError(''));

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('add-name').value.trim();
  if (!name) return addError('Enter a chat name.');
  if (settings.watched.some((w) => sameName(w.name, name))) return addError(`"${name}" is already in the list.`);
  if (settings.target.name && sameName(settings.target.name, name)) return addError('That is your wake target. It cannot also be a watched chat.');
  if (settings.watched.length >= MAX_WATCHED) return addError(`You can watch up to ${MAX_WATCHED} chats.`);
  addError('');
  await save((s) => ({ ...s, watched: [...s.watched, { name, onMessage: true, onCall: true, keywords: [] }] }), `Added ${name}`);
  $('add-name').value = '';
  renderWatched();
  refreshDerived();
  $('add-name').focus();
});

// ---- Log, diagnostics, backup -------------------------------------------------

for (const r of document.querySelectorAll('input[name="log-filter"]')) r.addEventListener('change', renderEvents);

$('clear-log').addEventListener('click', async () => {
  await send('ui:clearLog');
  toast('Event log cleared');
  load();
});

$('clear-seen').addEventListener('click', async () => {
  await send('ui:clearSeen');
  toast('Seen chat names forgotten');
  load();
});

twoClickConfirm($('test'), {
  label: $('test-label'),
  idleText: 'Test wake-up',
  confirmText: 'Click again to confirm',
  seconds: 5,
  onState: (confirming) => {
    $('test-hint').textContent = confirming ? `This will really contact "${settings.target.name || 'your wake target'}".` : '';
    $('test-hint').hidden = !confirming;
  },
  onConfirm: async () => {
    const res = await send('ui:testWake');
    toast(res && res.ok ? 'Test wake-up started. Use Stop in the popup to end it.' : (res && res.error) || 'Test failed.', res && res.ok ? 'ok' : 'danger');
    load();
  },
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
  toast('Settings exported');
});

async function doImport(text) {
  try {
    const imported = importSettings(text);
    // Importing never arms the extension by itself.
    await save(() => ({ ...imported, armed: settings.armed }), 'Settings imported');
    fillForm();
  } catch (err) {
    toast('Import failed: ' + err.message, 'danger');
  }
}

$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) await doImport(await file.text());
  e.target.value = '';
});
$('import-text').addEventListener('click', () => doImport($('json').value));

// Selector report: which "not found" results are expected right now.
const CORE_SELECTORS = ['chatList', 'chatRow', 'rowTitle', 'rowTime', 'searchBox'];
const SITUATIONAL = {
  qrCode: 'when logged out',
  loading: 'while WhatsApp starts',
  rowUnread: 'when a chat has unread messages',
  rowMissedCallIcon: 'after a missed call',
  rowPreview: 'in some chat rows',
  incomingCall: 'while someone is calling',
  incomingCallAccept: 'while someone is calling',
  incomingCallerName: 'while someone is calling',
  searchClear: 'when the search box has text',
  messageResultMarker: 'in search results',
  openChatHeader: 'when a chat is open',
  openChatTitle: 'when a chat is open',
  composer: 'when a chat is open',
  voiceCallButton: 'when a chat is open',
  sendButton: 'when a message is typed',
  callMenuButton: 'in some WhatsApp layouts',
  callMenuVoiceItem: 'in some WhatsApp layouts',
  endCallButton: 'during a call',
  callTimer: 'during a call',
  callContainer: 'during a call',
};

$('selectors').addEventListener('click', async () => {
  const ul = $('selector-report');
  const btn = $('selectors');
  btn.disabled = true;
  clear(ul);
  const res = await send('ui:selectorReport');
  btn.disabled = false;
  $('selector-result').hidden = false;
  const summary = $('selector-summary');
  clear(summary);
  if (!res || !res.ok) {
    summary.className = 'selector-summary danger-text';
    summary.append(icon('x-circle'), (res && res.error) || 'The check failed.');
    return;
  }
  const report = res.report;
  const missingCore = CORE_SELECTORS.filter((k) => k in report && !report[k]);
  summary.className = 'selector-summary ' + (missingCore.length ? 'warn-text' : 'ok-text');
  summary.append(
    icon(missingCore.length ? 'alert' : 'check-circle'),
    missingCore.length
      ? `${plural(missingCore.length, 'essential part')} not found: ${missingCore.join(', ')}. Reload the WhatsApp tab; if it persists, the selectors need updating.`
      : 'All essential parts found. The extension can read your chats and act.',
  );
  const row = (key) => {
    const sel = report[key];
    const why = SITUATIONAL[key];
    const state = sel ? 'found' : why ? 'waiting' : 'missing';
    return h('li', { class: state }, [
      icon(sel ? 'check-circle' : why ? 'clock' : 'x-circle', 'icon-sm'),
      h('span', { class: 'sel-key', text: key }),
      h('span', { class: 'sr-only', text: sel ? ': found' : why ? ': not on screen now' : ': not found' }),
      h('span', { class: 'sel-value', text: sel || (why ? 'appears ' + why : 'not found'), attrs: { title: sel || why || '' } }),
    ]);
  };
  const keys = Object.keys(report);
  const core = keys.filter((k) => !SITUATIONAL[k]);
  const situational = keys.filter((k) => SITUATIONAL[k]);
  ul.append(h('li', { class: 'sel-group', text: 'Needed now' }));
  for (const k of core) ul.append(row(k));
  ul.append(h('li', { class: 'sel-group', text: 'Only on certain screens (not found is normal)' }));
  for (const k of [...situational.filter((k) => report[k]), ...situational.filter((k) => !report[k])]) ul.append(row(k));
});

// ---- Side navigation: highlight the section in view ------------------------------

const navLinks = [...document.querySelectorAll('.sidenav a')];
function setCurrent(id) {
  for (const a of navLinks) {
    if (a.getAttribute('href') === '#' + id) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
}
if (typeof IntersectionObserver === 'function') {
  const visible = new Map();
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) visible.set(en.target.id, en.isIntersecting);
      const first = navLinks.map((a) => a.getAttribute('href').slice(1)).find((id) => visible.get(id));
      if (first) setCurrent(first);
    },
    { rootMargin: '-90px 0px -55% 0px' },
  );
  for (const sec of document.querySelectorAll('.section')) io.observe(sec);
}
setCurrent('sec-watched');

// ---- Live updates from other pages ------------------------------------------------

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.log) {
    logEntries = Array.isArray(changes.log.newValue) ? changes.log.newValue : [];
    renderEvents();
  }
  if (changes.runtime) send('ui:getState').then((s) => s && s.runtime && renderHealth(s));
  if (changes.seenChats) renderSeen(Array.isArray(changes.seenChats.newValue) ? changes.seenChats.newValue : []);
  if (changes.settings) {
    const next = normalizeSettings(changes.settings.newValue);
    if (next.armed !== settings.armed) {
      settings = { ...settings, armed: next.armed };
      renderArmed();
    }
  }
});

// First visit: fill the name suggestions from the WhatsApp tab automatically.
load().then(() => {
  if (seenCount === 0) loadChats(true);
});
