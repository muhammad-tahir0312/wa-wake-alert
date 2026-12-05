/*
 * Content script entry point (runs in every https://web.whatsapp.com/* tab).
 *
 * - Watches the chat list, the call overlay and the document title with
 *   MutationObservers (throttled), and reports activity to the service
 *   worker. It never opens a watched chat, so nothing is marked as read.
 * - Executes wake-ups on request from the service worker.
 */
'use strict';
(function () {
  const NS = (globalThis.WAWA = globalThis.WAWA || {});
  if (NS.started) return;
  NS.started = true;

  const { detector, selectors } = NS;
  const SCAN_THROTTLE_MS = 400;
  const tracker = detector.createTracker({ settleMs: typeof NS.settleMs === 'number' ? NS.settleMs : 10000 });
  const sentNames = new Set();
  let lastAppState = '';
  let lastConnected = false;
  let scanTimer = null;
  let lastScan = 0;
  let collecting = false;

  function send(message) {
    try {
      const p = chrome.runtime.sendMessage(message);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Extension was reloaded/updated: this old content script is orphaned.
      observer.disconnect();
    }
  }

  const runner = NS.wake.createRunner({
    report(progress) {
      send(Object.assign({ type: 'wa:wakeProgress' }, progress));
      if (progress.phase === 'finished' && progress.detail === 'answered') NS.alarm.stop();
    },
  });

  function scan() {
    scanTimer = null;
    lastScan = Date.now();
    const appState = detector.getAppState();
    if (appState !== lastAppState) {
      lastAppState = appState;
      send({ type: 'wa:status', state: appState });
    }

    // Call state (also works in a separate call window without a chat list).
    const checkCall = runner.isActive() || lastConnected || appState !== 'chats';
    const connected = checkCall ? detector.isCallConnected() : false;
    if (connected !== lastConnected) {
      lastConnected = connected;
      if (connected) {
        if (runner.isActive()) runner.answered();
        else send({ type: 'wa:callState', connected: true });
      }
    }

    if (appState !== 'chats') return;

    const rows = detector.readRows();
    const events = tracker
      .update(rows, { suppressNewRows: runner.isBusy() || collecting })
      .concat(tracker.updateIncoming(detector.readIncomingCall()));
    for (const ev of events) send(Object.assign({ type: 'wa:activity' }, ev));

    const fresh = [];
    for (const r of rows) {
      if (!sentNames.has(r.name) && sentNames.size < 1000) {
        sentNames.add(r.name);
        fresh.push(r.name);
      }
    }
    if (fresh.length) send({ type: 'wa:seenChats', names: fresh });
  }

  function scheduleScan() {
    if (scanTimer) return;
    const wait = Math.max(0, SCAN_THROTTLE_MS - (Date.now() - lastScan));
    scanTimer = setTimeout(scan, wait);
  }

  // One observer on the app root catches chat-list updates, the incoming
  // call overlay and login/logout screen changes. The callback does no DOM
  // work itself; it only schedules a throttled scan.
  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'title', 'data-icon'],
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;
    switch (msg.type) {
      case 'status:query':
        sendResponse({
          state: detector.getAppState(),
          unreadTitle: detector.parseTitleCount(document.title),
          waking: runner.isActive(),
          hasChatList: Boolean(selectors.q('chatList')),
        });
        return false;
      case 'selectors:report':
        sendResponse({ report: selectors.report() });
        return false;
      case 'wake:start': {
        const c = msg.config || {};
        const started = runner.start({
          target: String(c.target || ''),
          action: c.action,
          messageText: String(c.messageText || ''),
          attempts: c.attempts,
          gapMs: c.gapMs,
          ringMs: c.ringMs,
        });
        if (started && c.soundSeconds > 0) NS.alarm.play(c.soundSeconds);
        sendResponse({ started });
        return false;
      }
      case 'chats:collect': {
        // Rows scrolled into view while collecting are treated as already
        // seen (suppressNewRows), so this can never trigger a wake-up.
        if (collecting || runner.isActive() || detector.getAppState() !== 'chats') {
          sendResponse({ ok: false, error: runner.isActive() ? 'waking' : collecting ? 'busy' : 'not-ready' });
          return false;
        }
        collecting = true;
        detector
          .collectChatNames()
          .then((names) => sendResponse({ ok: true, names }))
          .catch(() => sendResponse({ ok: false, error: 'failed' }))
          .finally(() => {
            collecting = false;
          });
        return true; // async response
      }
      case 'wake:stop':
        runner.stop();
        NS.alarm.stop();
        sendResponse({ ok: true });
        return false;
      case 'wake:callState':
        if (msg.connected) runner.answered();
        return false;
      case 'call:hangup':
        // Sent to OTHER WhatsApp windows when the call UI opened elsewhere.
        if (!runner.isActive()) sendResponse(NS.actions.hangUp());
        return false;
      default:
        return false;
    }
  });

  scan();
})();
