import { h, clear, send, renderLog, hydrateIcons, enterActivatesToggles, healthOf, setPill, plural, createToaster, twoClickConfirm, icon } from '../ui/dom.js';
import { LOG_LABELS } from '../lib/log.js';

const $ = (id) => document.getElementById(id);
const ACTION_SHORT = { call: 'Call', message: 'Message', both: 'Message + call' };

hydrateIcons();
enterActivatesToggles();
const toast = createToaster($('toast'));
let current = null;

function setStep(li, done) {
  li.classList.toggle('is-done', done);
  const mark = li.querySelector('.step-mark');
  clear(mark);
  if (done) mark.append(icon('check'));
  li.querySelector('.step-sr').textContent = done ? ' (done)' : ' (to do)';
}

async function render() {
  const state = await send('ui:getState');
  if (!state || !state.settings) {
    toast('Could not reach the extension background.', 'danger');
    return;
  }
  current = state;
  const { settings, runtime, problems, log } = state;
  const n = settings.watched.length;
  const target = settings.target.name;
  const setupDone = n > 0 && Boolean(target);

  // Active wake-up
  const wake = runtime.wake || {};
  $('wake-card').hidden = !wake.active;
  if (wake.active) {
    const total = settings.escalation.attempts;
    const who = wake.test ? 'Test wake-up' : `Because ${wake.contact || 'a watched chat'} got in touch`;
    let phase = 'Starting';
    if (wake.phase === 'calling') phase = `Calling ${target}, attempt ${wake.attempt} of ${total}`;
    else if (wake.phase === 'message-sent') phase = `Message sent to ${target}`;
    else if (wake.phase === 'error') phase = 'A step failed, still trying';
    else if (wake.phase && wake.phase !== 'starting') phase = wake.phase;
    $('wake-status').textContent = `${who}. ${phase}.`;
    const done = Math.min(total, Number(wake.attempt) || 0);
    $('wake-progress').setAttribute('aria-valuemax', String(total));
    $('wake-progress').setAttribute('aria-valuenow', String(done));
    $('wake-progress').setAttribute('aria-valuetext', `Attempt ${done} of ${total}`);
    $('wake-bar').style.width = `${Math.max(6, (done / total) * 100)}%`;
  }

  // Arm state + WhatsApp health
  const health = healthOf(state);
  $('armed').checked = settings.armed;
  $('armed-label').textContent = settings.armed ? 'Armed' : 'Disarmed';
  const problem = settings.armed && (health.tone === 'danger' || health.tone === 'warn' || !setupDone);
  $('arm-card').dataset.state = !settings.armed ? 'off' : problem ? 'problem' : 'on';
  const kinds = settings.watched.some((w) => w.onMessage) && settings.watched.some((w) => w.onCall) ? 'messages and calls' : settings.watched.some((w) => w.onCall) ? 'calls' : 'messages';
  $('armed-help').textContent = !settings.armed
    ? 'Turn on to start watching WhatsApp Web.'
    : !setupDone
      ? 'Armed, but setup is not finished.'
      : `Watching ${plural(n, 'chat')} for ${kinds}.`;
  setPill($('health-pill'), health, $('health'));
  $('health-hint').textContent = health.status === 'ok' ? 'Everything looks good.' : health.hint;
  $('open-wa-label').textContent = state.tabOpen ? 'Show' : 'Open';
  $('open-wa').setAttribute('aria-label', state.tabOpen ? 'Show the WhatsApp Web tab' : 'Open WhatsApp Web in a new tab');

  // First-run checklist vs summary
  $('setup-card').hidden = setupDone;
  // While a wake-up runs, keep the popup short so Stop is never below the fold.
  $('summary-card').hidden = !setupDone || Boolean(wake.active);
  $('events-card').hidden = Boolean(wake.active) || !setupDone;
  setStep($('step-watch'), n > 0);
  setStep($('step-target'), Boolean(target));
  $('sum-watched').textContent = plural(n, 'chat');
  $('sum-watched').classList.toggle('is-missing', n === 0);
  $('sum-target').textContent = target || 'Not set';
  $('sum-target').title = target || '';
  $('sum-target').classList.toggle('is-missing', !target);
  $('sum-action').textContent = ACTION_SHORT[settings.target.action] || settings.target.action;

  // Remaining problems (setup steps are already covered by the checklist)
  const rest = setupDone ? problems : problems.filter((p) => !/^No (wake target|watched)/.test(p));
  clear($('problems'));
  for (const p of rest) $('problems').append(h('li', { text: p }));
  $('problems-box').hidden = rest.length === 0;

  $('test').disabled = !target || Boolean(wake.active);
  $('test').title = !target ? 'Choose a wake target in Settings first' : wake.active ? 'A wake-up is already running' : '';
  renderLog($('log'), log, LOG_LABELS, 3, null, 'Nothing has happened yet.');
}

$('armed').addEventListener('change', async (e) => {
  const res = await send('ui:setArmed', { armed: e.target.checked });
  if (!res || !res.ok) toast('Could not change the switch.', 'danger');
  render();
});

$('stop').addEventListener('click', async () => {
  await send('ui:stop');
  toast('Wake-up stopped.', 'ok');
  render();
});

// Two-step confirmation: a test really calls / messages the wake target.
twoClickConfirm($('test'), {
  label: $('test-label'),
  idleText: 'Test wake-up',
  confirmText: 'Click again to confirm',
  seconds: 5,
  onState: (confirming) => {
    const target = current && current.settings.target.name;
    $('test-hint').textContent = confirming && target ? `This really contacts "${target}".` : '';
    $('test-hint').hidden = !confirming;
  },
  onConfirm: async () => {
    const res = await send('ui:testWake');
    toast(res && res.ok ? 'Test wake-up started.' : (res && res.error) || 'Test failed.', res && res.ok ? 'ok' : 'danger');
    render();
  },
});

const openOptions = () => chrome.runtime.openOptionsPage();
$('options').addEventListener('click', openOptions);
$('setup-open').addEventListener('click', openOptions);
$('see-all').addEventListener('click', openOptions);
$('open-wa').addEventListener('click', () => send('ui:focusWhatsApp'));

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') render();
});

render();
send('ui:checkHealth').then(render);
