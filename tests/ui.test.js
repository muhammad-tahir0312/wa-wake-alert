// Smoke tests for the options page and popup in jsdom with a mocked chrome.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createChromeMock } from './helpers/chrome-mock.js';
import { createController } from '../extension/lib/controller.js';

function loadPage(path) {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', path), 'utf8');
  const body = /<body>([\s\S]*)<\/body>/.exec(html)[1].replace(/<script[\s\S]*?<\/script>/g, '');
  document.body.innerHTML = body;
}

const flush = () => new Promise((r) => setTimeout(r, 20));

function wire(chrome) {
  const controller = createController(chrome);
  chrome.runtime.sendMessage = vi.fn((msg) =>
    controller.handleMessage(msg, { id: 'test-extension-id', url: 'chrome-extension://test-extension-id/options/options.html' }),
  );
  chrome.runtime.openOptionsPage = vi.fn();
  return controller;
}

describe('options page', () => {
  let chrome;
  beforeEach(async () => {
    vi.resetModules();
    chrome = createChromeMock({ tabs: [] });
    chrome._store().seenChats = ['Alice (Manager)', '<img src=x onerror=alert(1)>'];
    wire(chrome);
    vi.stubGlobal('chrome', chrome);
    loadPage('options/options.html');
    await import('../extension/options/options.js');
    await flush();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('offers seen chat names in a dropdown when the field is focused, as plain text', () => {
    const input = document.getElementById('add-name');
    input.dispatchEvent(new Event('focus'));
    const list = document.getElementById(input.getAttribute('aria-controls'));
    expect(list.hidden).toBe(false);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    const options = [...list.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options).toContain('Alice (Manager)');
    expect(document.querySelector('img')).toBeNull();
  });

  it('filters suggestions as you type and picks one with the keyboard', () => {
    const input = document.getElementById('add-name');
    input.dispatchEvent(new Event('focus'));
    input.value = 'ali';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const list = document.getElementById(input.getAttribute('aria-controls'));
    const options = [...list.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options.every((n) => n.toLowerCase().includes('ali'))).toBe(true);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(input.value).toBe(options[0]);
    expect(list.hidden).toBe(true);
  });

  it('adds and removes a watched chat, rendering names as text', async () => {
    const input = document.getElementById('add-name');
    input.value = '<b>Ops Group</b>';
    document.getElementById('add-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(chrome._store().settings.watched).toEqual([{ name: '<b>Ops Group</b>', onMessage: true, onCall: true, keywords: [] }]);
    expect(document.querySelector('#watched b')).toBeNull();
    expect(document.querySelector('#watched .name').textContent).toBe('<b>Ops Group</b>');
    document.querySelector('#watched button').click();
    await flush();
    expect(chrome._store().settings.watched).toEqual([]);
  });

  it('saves and clamps escalation values', async () => {
    const el = document.getElementById('esc-attempts');
    el.value = '99';
    el.dispatchEvent(new Event('change'));
    await flush();
    expect(chrome._store().settings.escalation.attempts).toBe(20);
    expect(el.value).toBe('20');
  });

  it('adds and removes keywords as chips, rendered as text', async () => {
    const input = document.getElementById('add-name');
    input.value = 'Alice (Manager)';
    document.getElementById('add-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    const kw = document.querySelector('#watched .chip-input input');
    kw.value = '<i>urgent</i>';
    kw.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    expect(chrome._store().settings.watched[0].keywords).toEqual(['<i>urgent</i>']);
    expect(document.querySelector('#watched i')).toBeNull();
    expect(document.querySelector('#watched .chip-text').textContent).toBe('<i>urgent</i>');
    document.querySelector('#watched .chip button').click();
    await flush();
    expect(chrome._store().settings.watched[0].keywords).toEqual([]);
  });

  it('refuses a duplicate chat with an inline error', async () => {
    const input = document.getElementById('add-name');
    for (const name of ['Alice (Manager)', 'alice (manager)']) {
      input.value = name;
      document.getElementById('add-form').dispatchEvent(new Event('submit', { cancelable: true }));
      await flush();
    }
    expect(chrome._store().settings.watched).toHaveLength(1);
    expect(document.getElementById('add-error').hidden).toBe(false);
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('saves the action from the segmented control and shows the message field only when needed', async () => {
    expect(document.getElementById('message-field').hidden).toBe(true);
    const both = document.getElementById('action-both');
    both.checked = true;
    both.dispatchEvent(new Event('change'));
    await flush();
    expect(chrome._store().settings.target.action).toBe('both');
    expect(document.getElementById('message-field').hidden).toBe(false);
  });

  it('says when a number was adjusted to the allowed range', async () => {
    const el = document.getElementById('esc-ring');
    el.value = '5';
    el.dispatchEvent(new Event('input'));
    expect(el.getAttribute('aria-invalid')).toBe('true');
    el.dispatchEvent(new Event('change'));
    await flush();
    expect(chrome._store().settings.escalation.ringSeconds).toBe(10);
    expect(document.getElementById('esc-ring-msg').textContent).toMatch(/Adjusted to 10, the minimum/);
  });

  it('imports settings without arming', async () => {
    document.getElementById('json').value = JSON.stringify({ armed: true, target: { name: 'My 2nd phone' } });
    document.getElementById('import-text').click();
    await flush();
    expect(chrome._store().settings.target.name).toBe('My 2nd phone');
    expect(chrome._store().settings.armed).toBe(false);
  });
});

describe('popup', () => {
  let chrome;
  beforeEach(async () => {
    vi.resetModules();
    chrome = createChromeMock({ tabs: [] });
    chrome._store().settings = { target: { name: 'My 2nd phone' }, watched: [{ name: 'Alice (Manager)' }] };
    wire(chrome);
    vi.stubGlobal('chrome', chrome);
    loadPage('popup/popup.html');
    await import('../extension/popup/popup.js');
    await flush();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows status and arms via the switch', async () => {
    expect(document.getElementById('health').textContent).toMatch(/not open/);
    expect(document.getElementById('sum-watched').textContent).toBe('1 chat');
    expect(document.getElementById('sum-target').textContent).toBe('My 2nd phone');
    expect(document.getElementById('sum-action').textContent).toBe('Call');
    expect(document.getElementById('setup-card').hidden).toBe(true);
    const sw = document.getElementById('armed');
    sw.checked = true;
    sw.dispatchEvent(new Event('change'));
    await flush();
    expect(chrome._store().settings.armed).toBe(true);
    expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '!' });
  });

  it('needs a second click before a test wake-up', async () => {
    expect(document.getElementById('test-label').textContent).toBe('Test wake-up');
    const btn = document.getElementById('test');
    btn.click();
    await flush();
    expect(btn.textContent).toMatch(/again/);
    expect(chrome._store().log).toBeUndefined();
    btn.click();
    await flush();
    expect(document.getElementById('toast').textContent).toMatch(/not open/);
  });
});

describe('popup first run', () => {
  beforeEach(async () => {
    vi.resetModules();
    const chrome = createChromeMock({ tabs: [] });
    wire(chrome);
    vi.stubGlobal('chrome', chrome);
    loadPage('popup/popup.html');
    await import('../extension/popup/popup.js');
    await flush();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('guides the user through setup and disables the test', () => {
    expect(document.getElementById('setup-card').hidden).toBe(false);
    expect(document.getElementById('summary-card').hidden).toBe(true);
    expect(document.getElementById('step-watch').classList.contains('is-done')).toBe(false);
    expect(document.getElementById('test').disabled).toBe(true);
    expect(document.getElementById('armed-label').textContent).toBe('Disarmed');
  });
});
