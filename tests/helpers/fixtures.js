import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

export function fixture(name) {
  return readFileSync(join(dir, name), 'utf8');
}

/** Replace the document body with a fixture (tests only; trusted local HTML). */
export function mount(name) {
  document.body.innerHTML = fixture(name);
}

export function row(key) {
  return document.querySelector(`[data-fixture="${key}"]`);
}

/** Simulate WhatsApp updating a chat row. */
export function setUnread(key, count, preview) {
  const r = row(key);
  let badge = r.querySelector('[aria-label*="unread"]');
  if (count > 0) {
    if (!badge) {
      badge = document.createElement('span');
      r.lastElementChild.appendChild(badge);
    }
    badge.setAttribute('aria-label', `${count} unread message${count > 1 ? 's' : ''}`);
    badge.textContent = String(count);
  } else if (badge) {
    badge.remove();
  }
  if (preview !== undefined) {
    const spans = r.querySelectorAll('span[title]');
    const p = spans[spans.length - 1];
    p.setAttribute('title', preview);
    p.textContent = preview;
  }
}
