/*
 * Shared namespace for the content scripts.
 *
 * Static content scripts cannot be ES modules, so the content scripts are
 * classic scripts loaded in order (see manifest.json) that share one object:
 * globalThis.WAWA. This lives in the extension's isolated world, so the
 * WhatsApp page itself cannot see or modify it.
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});

  // Keep in sync with extension/lib/text.js (covered by tests).
  const INVISIBLE = new RegExp('[\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]', 'g');

  NS.normalizeName = function normalizeName(name) {
    if (typeof name !== 'string') return '';
    return name.normalize('NFC').replace(INVISIBLE, '').replace(/\uFE0E|\uFE0F/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  };

  NS.sameName = function sameName(a, b) {
    const na = NS.normalizeName(a);
    return na !== '' && na === NS.normalizeName(b);
  };

  /**
   * Visible text of a name element. WhatsApp renders emoji as <img alt>,
   * so textContent alone loses them. Walk the subtree using each image's alt
   * text; fall back to the title attribute.
   */
  NS.elementName = function elementName(el) {
    if (!el) return '';
    let out = '';
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) out += child.nodeValue;
        else if (child.nodeType === 1) {
          if (child.tagName === 'IMG') out += child.getAttribute('alt') || '';
          else walk(child);
        }
      }
    };
    walk(el);
    out = out.trim();
    return out || (el.getAttribute('title') || '').trim();
  };

  NS.sleep = function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  };

  /**
   * Resolve with fn()'s first truthy result, checking on DOM mutations and on
   * a slow interval as a safety net. Rejects after timeoutMs.
   */
  NS.waitFor = function waitFor(fn, timeoutMs, label) {
    return new Promise((resolve, reject) => {
      const first = fn();
      if (first) return resolve(first);
      let done = false;
      const finish = (value, error) => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearInterval(interval);
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(value);
      };
      const check = () => {
        try {
          const v = fn();
          if (v) finish(v);
        } catch (e) {
          finish(null, e);
        }
      };
      const observer = new MutationObserver(check);
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      const interval = setInterval(check, 250);
      const timer = setTimeout(() => finish(null, new Error('Timed out waiting for ' + (label || 'element'))), timeoutMs);
    });
  };
})();
