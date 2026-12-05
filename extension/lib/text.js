// Text helpers shared by the service worker and the UI pages.
// (The content scripts carry an identical copy in content/namespace.js,
// because static content scripts cannot import ES modules.)

/**
 * Normalise a WhatsApp display name for comparison: Unicode NFC, strip
 * bidi/zero-width marks WhatsApp inserts and emoji variation selectors
 * (WhatsApp's title attribute drops U+FE0F), collapse whitespace, lower-case.
 * @param {unknown} name
 * @returns {string}
 */
export function normalizeName(name) {
  if (typeof name !== 'string') return '';
  return name
    .normalize('NFC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\uFE0E|\uFE0F/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

/** @param {unknown} a @param {unknown} b */
export function sameName(a, b) {
  const na = normalizeName(a);
  return na !== '' && na === normalizeName(b);
}

/**
 * Split a comma/newline separated keyword string into a clean array.
 * @param {string | string[]} input
 * @returns {string[]}
 */
export function parseKeywords(input) {
  const parts = Array.isArray(input) ? input : String(input ?? '').split(/[,\n]/);
  const out = [];
  for (const p of parts) {
    const k = String(p).trim();
    if (k && !out.some((x) => x.toLowerCase() === k.toLowerCase())) out.push(k.slice(0, 100));
  }
  return out.slice(0, 50);
}
