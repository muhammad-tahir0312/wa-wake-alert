import { h, clear, send, renderLog, HEALTH_TEXT } from '../ui/dom.js';
import { LOG_LABELS } from '../lib/log.js';

const $ = (id) => document.getElementById(id);
let testArmedUntil = 0;
let testTimer = null;

function toast(text, cls) {
  const t = $('toast');
  t.textContent = text || '';
  t.className = 'toast small ' + (cls || '');
}

async function render() {
  const state = await send('ui:getState');
  if (!state || !state.settings) {
    toast('Could not reach the extension background.', 'danger-text');
    return;
  }
  const { settings, runtime, problems, log } = state;

  $('armed').checked = settings.armed;
  $('armed-label').textContent = settings.armed ? 'Armed' : 'Disarmed';

  const wake = runtime.wake || {};
  $('wake-card').hidden = !wake.active;
  if (wake.active) {
    const phase = wake.phase === 'calling' ? `calling ${settings.target.name} (attempt ${wake.attempt} of ${settings.escalation.attempts})` : wake.phase || 'starting';
    $('wake-status').textContent = `Because of ${wake.contact}: ${phase}`;
  }

  const health = !state.tabOpen ? 'no-tab' : runtime.health?.status || 'unknown';
  const [text, cls] = HEALTH_TEXT[health] || [health, 'warn'];
  $('health').textContent = text;
  $('health').className = cls;
  $('open-wa').textContent = state.tabOpen ? 'Show WhatsApp' : 'Open WhatsApp';

  const n = settings.watched.length;
  $('summary').textContent = settings.target.name
    ? `Watching ${n} chat${n === 1 ? '' : 's'}. Wake target: ${settings.target.name} (${settings.target.action}).`
    : `Watching ${n} chat${n === 1 ? '' : 's'}. No wake target yet.`;

  clear($('problems'));
  for (const p of problems) $('problems').append(h('li', { text: p }));

  $('test').disabled = !settings.target.name || Boolean(wake.active);
  renderLog($('log'), log, LOG_LABELS, 6);
}

$('armed').addEventListener('change', async (e) => {
  const res = await send('ui:setArmed', { armed: e.target.checked });
  if (!res || !res.ok) toast('Could not change the switch.', 'danger-text');
  render();
});

$('stop').addEventListener('click', async () => {
  await send('ui:stop');
  toast('Stopped.', 'ok');
  render();
});

// Two-step confirmation: a test really calls / messages the wake target.
$('test').addEventListener('click', async () => {
  const btn = $('test');
  if (Date.now() > testArmedUntil) {
    testArmedUntil = Date.now() + 5000;
    btn.textContent = 'Click again to really call';
    btn.classList.add('danger');
    clearTimeout(testTimer);
    testTimer = setTimeout(() => {
      btn.textContent = 'Test wake-up';
      btn.classList.remove('danger');
    }, 5000);
    return;
  }
  testArmedUntil = 0;
  clearTimeout(testTimer);
  btn.textContent = 'Test wake-up';
  btn.classList.remove('danger');
  const res = await send('ui:testWake');
  toast(res && res.ok ? 'Test wake-up started.' : (res && res.error) || 'Test failed.', res && res.ok ? 'ok' : 'danger-text');
  render();
});

$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('open-wa').addEventListener('click', () => send('ui:focusWhatsApp'));

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') render();
});

render();
send('ui:checkHealth').then(render);
