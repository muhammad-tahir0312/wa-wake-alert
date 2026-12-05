import { describe, it, expect, beforeEach } from 'vitest';
import { WAWA } from './helpers/load-content.js';
import { mount, fixture } from './helpers/fixtures.js';

const { actions } = WAWA;

/**
 * Make the synthetic fixture behave a little like WhatsApp:
 * typing in search filters rows; clicking a row opens that chat;
 * the voice call button shows an outgoing-call UI.
 */
function simulateWhatsApp() {
  const calls = [];
  const sent = [];
  const search = document.querySelector('[aria-label="Search input textbox"]');
  search.addEventListener('input', () => {
    const term = search.textContent.toLowerCase();
    for (const r of document.querySelectorAll('[role="listitem"]')) {
      r.hidden = false;
      if (term && !r.querySelector('span[title]').getAttribute('title').toLowerCase().includes(term)) r.remove();
    }
  });
  document.querySelector('#pane-side').addEventListener('mousedown', (e) => {
    const r = e.target.closest('[role="listitem"]');
    if (!r) return;
    const name = r.querySelector('span[title]').getAttribute('title');
    const t = document.querySelector('#main header span[title]');
    t.setAttribute('title', name);
    t.textContent = name;
  });
  document.querySelector('[aria-label="Voice call"]').addEventListener('click', () => {
    calls.push(document.querySelector('#main header span[title]').getAttribute('title'));
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.id = 'outgoing';
    const status = document.createElement('span');
    status.textContent = 'Calling';
    const end = document.createElement('button');
    end.setAttribute('aria-label', 'End call');
    end.addEventListener('click', () => box.remove());
    box.append(status, end);
    document.body.appendChild(box);
  });
  const composer = document.querySelector('[aria-label="Type a message"]');
  composer.addEventListener('input', () => {
    if (!document.querySelector('[aria-label="Send"]') && composer.textContent) {
      const b = document.createElement('button');
      b.setAttribute('aria-label', 'Send');
      b.addEventListener('click', () => {
        sent.push({ to: document.querySelector('#main header span[title]').getAttribute('title'), text: composer.textContent });
        composer.textContent = '';
        b.remove();
      });
      composer.parentElement.appendChild(b);
    }
  });
  return { calls, sent };
}

beforeEach(() => {
  mount('chat-list.html');
  actions.TIMEOUTS.search = 800;
  actions.TIMEOUTS.openChat = 800;
  actions.TIMEOUTS.button = 500;
  actions.TIMEOUTS.callUi = 500;
});

describe('actions', () => {
  it('opens the exact target chat and places a voice call', async () => {
    const sim = simulateWhatsApp();
    const res = await actions.placeVoiceCall('My 2nd phone');
    expect(sim.calls).toEqual(['My 2nd phone']);
    expect(res.localUi).toBe(true);
    expect(actions.openChatName()).toBe('My 2nd phone');
    // search box cleared afterwards
    expect(document.querySelector('[aria-label="Search input textbox"]').textContent).toBe('');
  });
  it('sends a message only to the target', async () => {
    const sim = simulateWhatsApp();
    await actions.sendMessage('My 2nd phone', 'WAKE UP');
    expect(sim.sent).toEqual([{ to: 'My 2nd phone', text: 'WAKE UP' }]);
  });
  it('refuses when the target is not found', async () => {
    const sim = simulateWhatsApp();
    await expect(actions.placeVoiceCall('Nobody Here')).rejects.toMatchObject({ code: 'target-not-found' });
    expect(sim.calls).toEqual([]);
  });
  it('refuses ambiguous exact matches', async () => {
    const sim = simulateWhatsApp();
    const dup = document.querySelector('[data-fixture="target"]').cloneNode(true);
    dup.removeAttribute('data-fixture');
    document.querySelector('[role="grid"]').appendChild(dup);
    await expect(actions.placeVoiceCall('My 2nd phone')).rejects.toMatchObject({ code: 'target-ambiguous' });
    expect(sim.calls).toEqual([]);
  });
  it('does not confuse the target with a look-alike name', async () => {
    const sim = simulateWhatsApp();
    await actions.placeVoiceCall('My 2nd phone');
    expect(sim.calls).toEqual(['My 2nd phone']);
  });
  it('aborts if the open chat changes before clicking call', async () => {
    simulateWhatsApp();
    // A buggy page that switches to a different chat when search is cleared.
    const search = document.querySelector('[aria-label="Search input textbox"]');
    search.addEventListener('input', () => {
      if (search.textContent === '') document.querySelector('#main header span[title]').setAttribute('title', 'Ops Group');
    });
    const calls = [];
    document.querySelector('[aria-label="Voice call"]').addEventListener('click', () => calls.push('x'));
    await expect(actions.placeVoiceCall('My 2nd phone')).rejects.toMatchObject({ code: 'wrong-chat' });
    expect(calls).toEqual([]);
  });
  it('fails clearly without a search box', async () => {
    document.querySelector('[aria-label="Search input textbox"]').remove();
    await expect(actions.openChat('My 2nd phone')).rejects.toMatchObject({ code: 'no-search-box' });
  });
  it('hangs up our outgoing call', async () => {
    simulateWhatsApp();
    await actions.placeVoiceCall('My 2nd phone');
    expect(actions.hangUp()).toEqual({ ok: true });
    expect(document.getElementById('outgoing')).toBeNull();
    expect(actions.hangUp()).toEqual({ ok: false, code: 'no-end-button' });
  });
  it('never clicks anything while an incoming call is shown', () => {
    document.body.insertAdjacentHTML('beforeend', fixture('incoming-call.html'));
    let clicked = false;
    document.querySelectorAll('[role="dialog"] button').forEach((b) => b.addEventListener('click', () => (clicked = true)));
    expect(actions.hangUp()).toEqual({ ok: false, code: 'incoming-call-present' });
    expect(clicked).toBe(false);
  });
  it('does not hang up when only an unrecognised incoming-call UI with Accept/Decline is shown', () => {
    // The incoming-call container selectors no longer match, but the
    // Decline button uses the same icon as "End call".
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="new-call-ui"><button aria-label="Decline"><span data-icon="call-end"></span></button><button aria-label="Accept"><span data-icon="call-accept"></span></button></div>',
    );
    let clicked = false;
    document.querySelectorAll('.new-call-ui button').forEach((b) => b.addEventListener('click', () => (clicked = true)));
    expect(actions.hangUp()).toEqual({ ok: false, code: 'incoming-call-present' });
    expect(clicked).toBe(false);
  });
  it('only uses call buttons inside the open chat header', async () => {
    const sim = simulateWhatsApp();
    document.querySelector('#main header [aria-label="Voice call"]').remove();
    // A call button elsewhere on the page (e.g. a calls list for someone else).
    const other = document.createElement('button');
    other.setAttribute('aria-label', 'Voice call');
    let otherClicked = false;
    other.addEventListener('click', () => (otherClicked = true));
    document.body.prepend(other);
    await expect(actions.placeVoiceCall('My 2nd phone')).rejects.toMatchObject({ code: 'no-call-button' });
    expect(otherClicked).toBe(false);
    expect(sim.calls).toEqual([]);
  });
  it('waits for an incoming call to end before calling out', async () => {
    const sim = simulateWhatsApp();
    actions.TIMEOUTS.incomingClear = 300;
    document.body.insertAdjacentHTML('beforeend', fixture('incoming-call.html'));
    await expect(actions.placeVoiceCall('My 2nd phone')).rejects.toMatchObject({ code: 'incoming-call-active' });
    expect(sim.calls).toEqual([]);
    actions.TIMEOUTS.incomingClear = 2000;
    const p = actions.placeVoiceCall('My 2nd phone');
    setTimeout(() => document.querySelector('[aria-label="Incoming voice call"]').remove(), 100);
    await p;
    expect(sim.calls).toEqual(['My 2nd phone']);
  });

  it('does not click call once aborted', async () => {
    const sim = simulateWhatsApp();
    const ctrl = new AbortController();
    const p = actions.placeVoiceCall('My 2nd phone', ctrl.signal);
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ code: 'aborted' });
    expect(sim.calls).toEqual([]);
  });

  it('uses the Call menu when there is no direct voice button', async () => {
    const sim = simulateWhatsApp();
    const voice = document.querySelector('[aria-label="Voice call"]');
    const menuBtn = document.createElement('button');
    menuBtn.setAttribute('aria-label', 'Call');
    voice.replaceWith(menuBtn);
    menuBtn.addEventListener('click', () => {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.setAttribute('aria-label', 'Voice call');
      item.addEventListener('click', () => sim.calls.push('menu'));
      document.body.appendChild(item);
    });
    const res = await actions.placeVoiceCall('My 2nd phone');
    expect(sim.calls).toEqual(['menu']);
    expect(res.localUi).toBe(false);
  });
});
