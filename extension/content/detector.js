/*
 * Read-only detection of WhatsApp activity from the DOM.
 *
 * Nothing in this file clicks, focuses or opens anything: reading the chat
 * list never marks messages as read.
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});
  const { q, qa, TEXT } = NS.selectors;

  /** 'chats' | 'qr' | 'loading' | 'unknown' */
  function getAppState(doc) {
    const d = doc || document;
    if (q('chatList', d)) return 'chats';
    if (q('qrCode', d)) return 'qr';
    if (q('loading', d)) return 'loading';
    return 'unknown';
  }

  /** "(3) WhatsApp" -> 3, "WhatsApp" -> 0 */
  function parseTitleCount(title) {
    const m = TEXT.titleCount.exec(String(title || ''));
    return m ? Number(m[1]) : 0;
  }

  function textOf(el) {
    if (!el) return '';
    return (el.getAttribute('title') || el.textContent || '').trim();
  }

  // Live WhatsApp (Dec 2026) draws icons as <svg><title>wds-ic-...</title>
  // instead of data-icon attributes. Treat any icon whose title mentions
  // "miss" as a missed call. Verified live: the Calls tab draws missed calls
  // with "ic-phone-callback-filled" (outgoing calls are "...call-made...").
  function hasMissedSvgIcon(row) {
    for (const t of row.querySelectorAll('svg title')) {
      if (/miss|callback/i.test(t.textContent || '')) return true;
    }
    return false;
  }

  // Fallback when no badge selector matches (WhatsApp changes attributes
  // often): a number-only bubble in the row's second line that is not part
  // of the message preview text.
  function unreadBubble(row) {
    const area = row.querySelector('[data-testid="cell-frame-secondary"]');
    if (!area) return 0;
    for (const el of area.querySelectorAll('span, div')) {
      if (el.children.length || el.closest('span[title]')) continue;
      const t = (el.textContent || '').trim();
      if (/^\d{1,4}$/.test(t)) return Number(t);
    }
    return 0;
  }

  function parseUnread(el) {
    if (!el) return 0;
    const label = el.getAttribute('aria-label') || '';
    const m = TEXT.unreadCount.exec(label) || TEXT.unreadCount.exec(el.textContent || '');
    if (m) return Number(m[1]);
    // A badge without a number ("marked as unread") still counts as unread.
    return 1;
  }

  // Visual order: WhatsApp's virtual list positions rows with translateY,
  // so DOM order may differ from what the user sees.
  function rowOffset(el, fallback) {
    let node = el;
    for (let i = 0; i < 3 && node; i++) {
      const tf = node.style && node.style.transform;
      const m = tf && /translateY\((-?[\d.]+)px\)/.exec(tf);
      if (m) return Number(m[1]);
      node = node.parentElement;
    }
    return fallback;
  }

  /**
   * Parse the visible chat list.
   * @returns {{ name: string, unread: number, time: string, preview: string, missedCall: boolean, position: number }[]}
   */
  /**
   * Names of ALL chats, not just the ~20 rows WhatsApp renders at once.
   * Verified live (Dec 2026): #pane-side is the scroll container of a
   * virtualised list (about 75 px per chat). Scroll it top to bottom in
   * steps, read the rendered rows at each step, then restore the user's
   * scroll position. Read-only apart from scrolling; opens nothing.
   * @returns {Promise<string[]>}
   */
  async function collectChatNames({ stepDelayMs = 150, maxMs = 60000, max = 1000 } = {}) {
    const list = q('chatList');
    if (!list) return [];
    const scroller = list.closest('#pane-side') || list;
    const start = scroller.scrollTop;
    const names = new Map();
    const grab = () => {
      for (const r of readRows()) {
        const key = NS.normalizeName(r.name);
        if (key && !names.has(key)) names.set(key, r.name);
      }
    };
    const t0 = Date.now();
    try {
      grab();
      let y = 0;
      while (y < scroller.scrollHeight && names.size < max && Date.now() - t0 < maxMs) {
        y += Math.max(200, Math.floor(scroller.clientHeight * 0.8));
        scroller.scrollTop = y;
        await NS.sleep(stepDelayMs);
        grab();
      }
    } finally {
      scroller.scrollTop = start;
    }
    return Array.from(names.values()).slice(0, max);
  }

  function readRows(doc) {
    const list = q('chatList', doc || document);
    if (!list) return [];
    const rows = qa('chatRow', list);
    const parsed = [];
    rows.forEach((row, domIndex) => {
      // "Messages" search hits are not chats (their title is the sender).
      if (q('messageResultMarker', row) || (row.matches && row.matches('[data-testid^="chatlist-message-"]'))) return;
      const titleEl = q('rowTitle', row);
      const name = titleEl ? (titleEl.getAttribute('title') || NS.elementName(titleEl)).trim() : '';
      if (!name) return;
      let previewEl = q('rowPreview', row);
      if (!previewEl || previewEl === titleEl) {
        const spans = Array.from(row.querySelectorAll('span[title]')).filter((s) => s !== titleEl);
        previewEl = spans.length ? spans[spans.length - 1] : null;
      }
      const preview = textOf(previewEl);
      const timeEl = q('rowTime', row);
      parsed.push({
        name,
        unread: q('rowUnread', row) ? parseUnread(q('rowUnread', row)) : unreadBubble(row),
        time: timeEl ? (timeEl.textContent || '').trim().slice(0, 40) : '',
        preview,
        missedCall: Boolean(q('rowMissedCallIcon', row)) || hasMissedSvgIcon(row) || TEXT.missedCall.test(preview),
        offset: rowOffset(row, domIndex * 1000),
      });
    });
    parsed.sort((a, b) => a.offset - b.offset);
    // Position in the WHOLE list, not among the rendered rows: when the
    // virtual list is scrolled, the first rendered row may be row 100.
    // Estimate the row height as the median gap between offsets (robust to
    // one row sitting off the grid, e.g. mid-animation).
    const gaps = [];
    for (let i = 1; i < parsed.length; i++) {
      const gap = parsed[i].offset - parsed[i - 1].offset;
      if (gap > 0) gaps.push(gap);
    }
    gaps.sort((a, b) => a - b);
    const unit = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 72;
    return parsed.map((r) => ({
      name: r.name,
      unread: r.unread,
      time: r.time,
      preview: r.preview,
      missedCall: r.missedCall,
      position: Math.max(0, Math.round(r.offset / unit)),
    }));
  }

  /**
   * Detect the incoming-call UI. Returns null or { callerName }.
   * Read-only: the extension never answers or declines calls.
   */
  function readIncomingCall(doc) {
    const d = doc || document;
    const box = q('incomingCall', d);
    if (!box) return null;
    let callerName = textOf(q('incomingCallerName', box));
    if (!callerName) {
      const label = box.getAttribute('aria-label') || '';
      const m = /call from (.+)$/i.exec(label);
      if (m) callerName = m[1].trim();
    }
    return { callerName };
  }

  /** Is a call of ours connected (a running duration timer is visible)? */
  function isCallConnected(doc) {
    const d = doc || document;
    const timer = q('callTimer', d);
    if (timer && TEXT.duration.test(timer.textContent || '')) return true;
    if (!q('endCallButton', d)) return false;
    // Look for a duration-like text near the end-call button. Clock times
    // ("10:41") in the chat list or message bubbles look the same, so never
    // climb into a container that holds the chat list or a conversation.
    const end = q('endCallButton', d);
    const list = q('chatList', d);
    const convo = q('openChatHeader', d);
    let container = end;
    for (let i = 0; i < 5 && container.parentElement; i++) {
      const parent = container.parentElement;
      if ((list && parent.contains(list)) || (convo && parent.contains(convo) && !convo.contains(end))) break;
      container = parent;
    }
    const nodes = container.querySelectorAll('span, div');
    for (const s of nodes) {
      if (s.children.length !== 0 || !TEXT.duration.test(s.textContent || '')) continue;
      if (s.closest('[role="row"], [role="listitem"], [data-id], .message-in, .message-out')) continue;
      return true;
    }
    return false;
  }

  /**
   * Turns successive chat-list snapshots into activity events.
   *
   * The first snapshot is a baseline (no events). After that a watched-or-not
   * chat produces an event only when its unread counter goes UP. Preview or
   * time changes alone are ignored, because your own outgoing messages and
   * calls change those too. Rows that scroll away keep their last record, so
   * search filtering does not cause false triggers. A chat seen for the first
   * time after the baseline counts only if it is near the top of the list
   * (new messages move a chat to the top).
   */
  function createTracker(options) {
    // settleMs: after the first scan keep recording without firing for a
    // while, in case WhatsApp renders/syncs the list progressively on load.
    const opts = Object.assign({ newRowMaxPosition: 5, settleMs: 0, now: () => Date.now() }, options || {});
    let settledAt = 0;
    const records = new Map();
    let baselined = false;
    let lastIncoming = '';

    function update(rows, ctx) {
      const suppressNew = Boolean(ctx && ctx.suppressNewRows);
      const events = [];
      for (const row of rows) {
        const key = NS.normalizeName(row.name);
        const prev = records.get(key);
        if (baselined && opts.now() >= settledAt) {
          const fire = prev
            ? row.unread > prev.unread
            : row.unread > 0 && !suppressNew && row.position <= opts.newRowMaxPosition;
          if (fire) {
            events.push({
              chatName: row.name,
              kind: row.missedCall ? 'call' : 'message',
              preview: row.preview,
              source: 'chat-list',
            });
          }
        }
        records.set(key, { name: row.name, unread: row.unread, time: row.time });
      }
      if (rows.length && !baselined) {
        baselined = true;
        settledAt = opts.now() + opts.settleMs;
      }
      return events;
    }

    function updateIncoming(incoming) {
      if (!incoming) {
        lastIncoming = '';
        return [];
      }
      const key = NS.normalizeName(incoming.callerName) || '?';
      if (key === lastIncoming) return [];
      lastIncoming = key;
      if (!incoming.callerName) return [];
      return [{ chatName: incoming.callerName, kind: 'call', preview: '', source: 'incoming-call' }];
    }

    return {
      update,
      updateIncoming,
      get baselined() {
        return baselined;
      },
      seenNames() {
        return Array.from(records.values(), (r) => r.name);
      },
    };
  }

  NS.detector = { getAppState, parseTitleCount, readRows, readIncomingCall, isCallConnected, createTracker, collectChatNames };
})();
