// Accessible name-suggestion combobox (WAI-ARIA 1.2 "list autocomplete").
// Replaces <datalist>, whose dropdown is easy to miss and can't be styled.
// Option labels are chat names (untrusted): rendered with textContent only.

let seq = 0;

/**
 * @param {HTMLInputElement} input
 * @param {{ getOptions: () => string[], onPick?: (name: string) => void, emptyText?: () => string, max?: number }} o
 */
export function attachCombobox(input, o) {
  const max = o.max || 50;
  const id = 'cb-list-' + ++seq;
  const wrap = input.parentElement;
  wrap.classList.add('combo');
  const list = document.createElement('ul');
  list.id = id;
  list.className = 'combo-list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  wrap.append(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', id);
  input.setAttribute('autocomplete', 'off');

  let items = [];
  let active = -1;
  let picking = false;

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function setActive(i) {
    const nodes = list.querySelectorAll('[role="option"]');
    nodes.forEach((n, k) => n.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    active = i;
    if (i >= 0 && nodes[i]) {
      input.setAttribute('aria-activedescendant', nodes[i].id);
      if (typeof nodes[i].scrollIntoView === 'function') nodes[i].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function render() {
    const term = input.value.trim().toLocaleLowerCase();
    const all = o.getOptions();
    items = (term ? all.filter((n) => n.toLocaleLowerCase().includes(term)) : all).slice(0, max);
    while (list.firstChild) list.firstChild.remove();
    if (!items.length) {
      const text = o.emptyText ? o.emptyText(term) : '';
      if (!text) return close();
      const li = document.createElement('li');
      li.className = 'combo-empty';
      li.textContent = text;
      list.append(li);
    } else {
      items.forEach((name, i) => {
        const li = document.createElement('li');
        li.id = id + '-' + i;
        li.className = 'combo-option';
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        li.textContent = name;
        // mousedown (not click) so the input doesn't lose focus first.
        li.addEventListener('mousedown', (e) => {
          e.preventDefault();
          pick(i);
        });
        list.append(li);
      });
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    active = -1;
  }

  function pick(i) {
    const name = items[i];
    if (name === undefined) return;
    input.value = name;
    close();
    picking = true; // our own input event below must not reopen the list
    input.dispatchEvent(new Event('input', { bubbles: true }));
    picking = false;
    if (o.onPick) o.onPick(name);
  }

  input.addEventListener('focus', render);
  input.addEventListener('click', () => (list.hidden ? render() : null));
  input.addEventListener('input', () => {
    if (!picking) render();
  });
  input.addEventListener('blur', () => setTimeout(close, 0));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (list.hidden) render();
      if (items.length) setActive(Math.min(active + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) setActive(Math.max(active - 1, 0));
    } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
      e.preventDefault(); // pick instead of submitting the form
      pick(active);
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      close();
    }
  });

  return { refresh: () => (document.activeElement === input ? render() : null), close };
}
