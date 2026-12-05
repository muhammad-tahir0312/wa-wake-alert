/*
 * ALL WhatsApp Web DOM knowledge lives in this file.
 *
 * WhatsApp changes its markup often. Each key below lists several CSS
 * selectors, tried in order; the first one that matches wins. Prefer, in
 * this order: aria-label / role (most stable, but language dependent),
 * data-icon / data-testid, then structural ids (#pane-side, #main).
 *
 * HOW TO UPDATE (see README "Updating selectors"):
 *   1. Open WhatsApp Web, right-click the element > Inspect.
 *   2. Find a stable attribute (aria-label, data-icon, role, title).
 *   3. Add a selector to the FRONT of the matching list below. Keep the old
 *      ones as fallbacks.
 *   4. Update tests/fixtures/*.html if the structure changed, run npm test.
 *   5. Use the popup's "Selector check" to see which keys resolve live.
 *
 * Text patterns (TEXT) only work with WhatsApp set to English; icon-based
 * selectors work in any language.
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});

  const S = {
    // --- App state -------------------------------------------------------
    // Present once logged in and the chat list rendered.
    chatList: ['#pane-side', '[aria-label="Chat list"]', '[data-testid="chat-list"]', 'div[role="grid"][aria-label]'],
    // Login screen with the QR code.
    qrCode: ['canvas[aria-label*="Scan"]', '[data-ref] canvas', '[data-testid="qrcode"]', 'div[data-ref]'],
    // Startup / "loading your chats" screen.
    loading: ['progress', '[data-testid="intro-md-beta-logo-dark"]', '#startup'],

    // --- Chat list -------------------------------------------------------
    // One row per chat (WhatsApp virtualises the list: rows are recycled).
    chatRow: ['[role="listitem"]', '[role="row"]', '[data-testid="cell-frame-container"]'],
    // The chat display name inside a row. The first span[title] is the name.
    rowTitle: ['[data-testid="cell-frame-title"] span[title]', 'span[dir="auto"][title]', 'span[title]'],
    // Unread counter bubble inside a row (aria-label like "3 unread messages").
    rowUnread: [
      'span[aria-label*="unread message" i]',
      '[data-testid="icon-unread-count"]',
      'span[aria-label*="unread" i]',
    ],
    // Last message preview text inside a row.
    rowPreview: ['[data-testid="last-msg-status"] span[title]', 'div[role="gridcell"] + div span[title]', 'span[title]'],
    // Last activity time inside a row ("10:42", "Yesterday").
    rowTime: ['[data-testid="cell-frame-primary-detail"]', 'div[role="gridcell"] > div:last-child', 'div._ak8i'],
    // Missed-call icon inside a row preview.
    rowMissedCallIcon: [
      '[data-icon="miss-call"]',
      '[data-icon="missed-call"]',
      '[data-icon="call-missed"]',
      '[data-icon="miss-video"]',
      '[data-icon="missed-video-call"]',
    ],

    // --- Incoming call (NEVER clicked by the extension) ------------------
    incomingCall: [
      '[aria-label*="Incoming voice call" i]',
      '[aria-label*="Incoming video call" i]',
      '[data-testid="incoming-call"]',
      '[role="dialog"]:has([data-icon="call-accept"])',
      '[role="dialog"]:has([aria-label="Accept"])',
    ],
    incomingCallAccept: ['[data-icon="call-accept"]', 'button[aria-label="Accept"]', '[aria-label*="Accept" i]'],
    incomingCallerName: ['[data-testid="call-caller-name"]', 'span[title]', 'h1', 'span[dir="auto"]'],

    // --- Acting ----------------------------------------------------------
    // Verified live (Dec 2026): an <input data-tab="3"> whose aria-label
    // ("Search or start a new chat") becomes EMPTY once text is typed.
    searchBox: [
      '#side input[data-tab="3"]',
      'div[contenteditable="true"][aria-label*="Search" i]',
      'input[aria-label*="Search" i]',
      'div[contenteditable="true"][data-tab="3"]',
      '#side div[contenteditable="true"]',
      '#side input[type="text"]',
    ],
    searchClear: [
      '#side button[aria-label="End icon button"]',
      'button[aria-label="Cancel search"]',
      '[data-icon="x-alt"]',
      '[data-icon="search-cancel"]',
      'button[aria-label*="Clear" i]',
    ],
    // Search results reuse chatRow / rowTitle. Verified live (Dec 2026):
    // the "Messages" section of search results also uses rows whose title
    // is the sender's name; those rows contain this marker and must never
    // be treated as chats.
    messageResultMarker: ['[data-testid^="chatlist-message-"]'],
    openChatHeader: ['#main header', '[data-testid="conversation-header"]', 'div[role="main"] header'],
    // The chat name. Verified live (Dec 2026): the name is the first
    // span[dir="auto"] in the header and has NO title attribute; the first
    // span[title] in the header is the "last seen ..." subtitle, so it must
    // not come first here.
    openChatTitle: ['span[dir="auto"]', 'div[role="button"] span', 'span[title]'],
    composer: [
      'footer div[contenteditable="true"][aria-label*="message" i]',
      'footer div[contenteditable="true"][data-tab="10"]',
      '#main footer div[contenteditable="true"]',
      'div[contenteditable="true"][aria-placeholder*="message" i]',
    ],
    sendButton: ['button[aria-label="Send"]', '[data-icon="send"]', '[data-icon="wds-ic-send-filled"]', 'span[data-icon*="send"]'],
    // Voice call button in the open chat's header.
    voiceCallButton: [
      'button[aria-label="Voice call"]',
      '[aria-label="Voice call"]',
      'button[title="Voice call"]',
      '[data-icon="voice-call"]',
      '[data-icon="audio-call"]',
    ],
    // Newer layouts: a "Call" button that opens a menu with Voice / Video.
    callMenuButton: ['button[aria-label="Call"]', '[aria-label="Call"]', '[data-icon="call"]'],
    callMenuVoiceItem: ['[role="menuitem"][aria-label*="Voice" i]', '[role="button"][aria-label*="Voice call" i]', 'li [data-icon="voice-call"]'],
    // Outgoing/active call UI.
    endCallButton: ['button[aria-label="End call"]', '[aria-label="End call"]', '[data-icon="call-end"]', '[aria-label="Leave call"]', '[data-icon="end-call"]'],
    // Elements that may contain the running call duration (e.g. "0:07").
    callTimer: ['[data-testid="call-duration"]', '[aria-label*="Call duration" i]', '[role="timer"]'],
    // Container of the call UI, scanned for a duration-looking text.
    callContainer: ['[data-testid="call-window"]', '[aria-label*="call" i][role="dialog"]', '[role="dialog"]', '#app'],
  };

  const TEXT = {
    missedCall: /^(missed (voice|video|group voice|group video) call|missed call)/i,
    missedCallAnywhere: /\bmissed (voice |video |group voice |group video )?call\b/i,
    callPreview: /\b(voice|video) call\b/i,
    duration: /^\s*\d{1,2}:\d{2}(:\d{2})?\s*$/,
    unreadCount: /(\d+)/,
    titleCount: /^\((\d+)\)/,
    ringing: /^(calling|ringing)/i,
  };

  function safeQuery(root, selector, all) {
    try {
      return all ? Array.from(root.querySelectorAll(selector)) : root.querySelector(selector);
    } catch {
      // :has() or other syntax not supported by this engine: skip.
      return all ? [] : null;
    }
  }

  /** First element matching any selector of `key` (in priority order). */
  function q(key, root) {
    const list = S[key];
    if (!list) throw new Error('Unknown selector key: ' + key);
    const base = root || document;
    for (const sel of list) {
      const el = safeQuery(base, sel, false);
      if (el) return el;
    }
    return null;
  }

  /** All elements for the first selector of `key` that matches anything. */
  function qa(key, root) {
    const list = S[key];
    if (!list) throw new Error('Unknown selector key: ' + key);
    const base = root || document;
    for (const sel of list) {
      const els = safeQuery(base, sel, true);
      if (els.length) return els;
    }
    return [];
  }

  /** Diagnostics: which selector (if any) currently resolves for each key. */
  function report(root) {
    const base = root || document;
    const out = {};
    for (const key of Object.keys(S)) {
      out[key] = S[key].find((sel) => safeQuery(base, sel, false)) || null;
    }
    return out;
  }

  NS.selectors = { S, TEXT, q, qa, report };
})();
