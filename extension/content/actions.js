/*
 * DOM actions: open the wake-target chat, send a message, place and end a
 * voice call.
 *
 * Safety rules enforced here:
 *  - Only the configured wake target is ever opened, messaged or called.
 *    The open chat's header is re-checked for an EXACT name match right
 *    before every send/call click; ambiguous search results abort.
 *  - Incoming calls are never answered or declined: hangUp() refuses to
 *    click anything while an incoming-call UI is visible.
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});
  const { q, qa } = NS.selectors;

  const TIMEOUTS = { search: 6000, openChat: 6000, button: 4000, callUi: 8000, incomingClear: 90000 };

  class ActionError extends Error {
    constructor(code, message) {
      super(message || code);
      this.code = code;
    }
  }

  function fire(el, type, Ctor) {
    const Ev = Ctor || MouseEvent;
    el.dispatchEvent(new Ev(type, { bubbles: true, cancelable: true, button: 0 }));
  }

  /**
   * Click like a user does: WhatsApp listens to pointer/mouse down on some
   * elements. Events bubble UP only, so the click must land on (or inside)
   * the element carrying the handler. Verified live (Dec 2026): a click
   * dispatched on a chat row's outer [role="row"] does nothing, while the
   * same click on the chat name inside it opens the chat. So never escalate
   * to the row; only escalate to real buttons/menu items.
   */
  function click(el) {
    const target = (el.closest && el.closest('button, [role="button"], [role="menuitem"]')) || el;
    const Pointer = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    fire(target, 'pointerdown', Pointer);
    fire(target, 'mousedown');
    fire(target, 'pointerup', Pointer);
    fire(target, 'mouseup');
    if (typeof target.click === 'function') target.click();
    else fire(target, 'click');
  }

  /** Replace the text of an <input> or contenteditable, the way typing would. */
  function setText(el, text) {
    el.focus();
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    // contenteditable (WhatsApp uses a Lexical editor): execCommand keeps
    // the editor's internal state in sync. Fall back for engines without it.
    let ok = false;
    const focused = document.activeElement === el || el.contains(document.activeElement);
    try {
      // execCommand acts on whatever has focus: only use it on our element.
      if (focused) {
        document.execCommand('selectAll', false);
        ok = text ? document.execCommand('insertText', false, text) : document.execCommand('delete', false);
      }
    } catch {
      ok = false;
    }
    if (!text) {
      if (!ok || (el.textContent || '') !== '') {
        el.textContent = '';
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      }
      return;
    }
    if (ok && hasText(el, text)) return;
    // execCommand can report success without the editor (Lexical) noticing,
    // e.g. in a background tab. Fall back to what the editor listens to: a
    // paste with the text, then a beforeinput insertText.
    if (text && !hasText(el, text)) {
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      } catch {
        // ClipboardEvent/DataTransfer unavailable in this engine.
      }
    }
    if (text && !hasText(el, text)) {
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
    }
    if (!hasText(el, text)) {
      el.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
  }

  function hasText(el, text) {
    const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
    return norm(el.textContent || '').includes(norm(text));
  }

  function openChatName() {
    const header = q('openChatHeader');
    if (!header) return '';
    const t = q('openChatTitle', header);
    return NS.elementName(t);
  }

  function isTargetOpen(name) {
    return NS.sameName(openChatName(), name);
  }

  /**
   * Text to type in WhatsApp's search box. Its search doesn't match emoji
   * (verified live: "Name ❤️" finds nothing, "Name" finds the chat), so type
   * the name without pictographs. The exact full-name check still runs on
   * the results, so this can't select a different chat.
   */
  function searchQuery(name) {
    const q = String(name).replace(/\p{Extended_Pictographic}|\u200D|\uFE0E|\uFE0F/gu, '').replace(/\s+/g, ' ').trim();
    return q || String(name);
  }

  function isMessageResult(row) {
    const marker = NS.selectors.S.messageResultMarker || [];
    return marker.some((sel) => {
      try {
        return row.matches(sel) || Boolean(row.querySelector(sel));
      } catch {
        return false;
      }
    });
  }

  /** Exact-name rows currently shown in the chat list / search results. */
  function exactRows(name) {
    const list = q('chatList');
    if (!list) return [];
    return qa('chatRow', list).filter((row) => {
      if (isMessageResult(row)) return false;
      const t = q('rowTitle', row);
      return t && NS.sameName(NS.elementName(t), name);
    });
  }

  function clearSearch() {
    const btn = q('searchClear');
    if (btn) {
      click(btn);
      return;
    }
    const box = q('searchBox');
    if (box) setText(box, '');
  }

  /** Open the target chat via the search box. Throws ActionError. */
  async function openChat(name) {
    if (!name) throw new ActionError('no-target', 'No wake target configured');
    if (isTargetOpen(name)) return;
    // WhatsApp re-renders the search box now and then: wait briefly for it.
    const box = q('searchBox') || (await NS.waitFor(() => q('searchBox'), TIMEOUTS.button, 'search box').catch(() => null));
    if (!box) throw new ActionError('no-search-box', 'Search box not found (selectors may be outdated)');
    // Focusing can make WhatsApp swap in a new input element: re-query after.
    box.focus();
    await NS.sleep(50);
    const liveBox = q('searchBox') || box;
    setText(liveBox, searchQuery(name));
    try {
      await NS.waitFor(() => exactRows(name).length > 0, TIMEOUTS.search, 'search result');
    } catch {
      clearSearch();
      throw new ActionError('target-not-found', 'Target chat not found in search results');
    }
    // Let results settle, then insist on exactly one exact match.
    await NS.sleep(300);
    const rows = exactRows(name);
    if (rows.length !== 1) {
      clearSearch();
      throw new ActionError('target-ambiguous', 'Several chats have the target name; refusing to guess');
    }
    click(q('rowTitle', rows[0]) || rows[0]);
    try {
      await NS.waitFor(() => isTargetOpen(name), TIMEOUTS.openChat, 'chat to open');
    } finally {
      clearSearch();
    }
  }

  function assertTargetOpen(name, signal) {
    if (signal && signal.aborted) throw new ActionError('aborted', 'Stopped');
    if (!isTargetOpen(name)) throw new ActionError('wrong-chat', 'Open chat is not the wake target; aborting');
  }

  /** Send `text` to the target chat. Resolves true or throws ActionError. */
  async function sendMessage(name, text, signal) {
    await openChat(name);
    assertTargetOpen(name, signal);
    const composer = await NS.waitFor(() => q('composer'), TIMEOUTS.button, 'message box').catch(() => null);
    if (!composer) throw new ActionError('no-composer', 'Message box not found');
    // Clearing the search box moves focus there; give the editor focus back.
    composer.focus();
    await NS.sleep(150);
    setText(composer, text);
    let send = await NS.waitFor(() => q('sendButton'), TIMEOUTS.button, 'send button').catch(() => null);
    if (!send) {
      // One retry: re-focus and type again (the editor may have mounted late).
      composer.focus();
      await NS.sleep(300);
      setText(q('composer') || composer, text);
      send = await NS.waitFor(() => q('sendButton'), TIMEOUTS.button, 'send button').catch(() => null);
    }
    if (!send) throw new ActionError('no-send-button', 'Send button not found (the message box did not accept the text)');
    assertTargetOpen(name, signal);
    click(send);
    return true;
  }

  /**
   * Start a voice call to the target. `signal` (an AbortSignal) is checked
   * right before every click, so Stop cancels an attempt in progress. Resolves { localUi } where localUi is
   * true if the call UI appeared in this tab (it may open in a separate
   * window instead). Throws ActionError if the call button cannot be found.
   */
  async function placeVoiceCall(name, signal) {
    // Starting a call while someone (e.g. the watched contact) is calling in
    // could implicitly decline their call. Wait for the incoming call to end.
    if (NS.detector.readIncomingCall()) {
      const cleared = await NS.waitFor(() => !NS.detector.readIncomingCall(), TIMEOUTS.incomingClear, 'incoming call to end').catch(() => false);
      if (!cleared) throw new ActionError('incoming-call-active', 'An incoming call is still ringing; not placing a call over it');
    }
    await openChat(name);
    assertTargetOpen(name, signal);
    // Only ever look inside the open chat's header (just verified to be the
    // target). A page-wide search could find a call button that belongs to
    // someone else, e.g. in a calls list or another panel.
    const header = q('openChatHeader');
    if (!header) throw new ActionError('wrong-chat', 'Chat header not found; aborting');
    let btn = q('voiceCallButton', header);
    if (!btn) {
      const menu = q('callMenuButton', header);
      if (!menu) throw new ActionError('no-call-button', 'Voice call button not found (calling may be unavailable in this browser)');
      assertTargetOpen(name, signal);
      click(menu);
      btn = await NS.waitFor(() => q('callMenuVoiceItem'), TIMEOUTS.button, 'voice call menu item').catch(() => null);
      if (!btn) throw new ActionError('no-call-button', 'Voice call menu item not found');
    }
    assertTargetOpen(name, signal);
    click(btn);
    const ui = await NS.waitFor(() => q('endCallButton'), TIMEOUTS.callUi, 'call UI').catch(() => null);
    return { localUi: Boolean(ui) };
  }

  /** End OUR outgoing call. Never touches an incoming call. */
  function hangUp() {
    // Never risk clicking "Decline": refuse if an incoming-call UI is visible,
    // or if any "Accept call" control exists (in case the incoming-call
    // container selectors no longer match the live page).
    if (NS.detector.readIncomingCall() || q('incomingCallAccept')) return { ok: false, code: 'incoming-call-present' };
    const incomingBox = q('incomingCall');
    const btn = qa('endCallButton').find((b) => !(incomingBox && incomingBox.contains(b)));
    if (!btn) return { ok: false, code: 'no-end-button' };
    click(btn);
    return { ok: true };
  }

  NS.actions = { searchQuery, isMessageResult, ActionError, click, setText, openChat, sendMessage, placeVoiceCall, hangUp, isTargetOpen, openChatName, TIMEOUTS };
})();
