// MV3 service worker. All listeners are registered synchronously at the top
// level so the browser can wake the worker for them.

import { createController, HEALTH_ALARM } from './lib/controller.js';

const controller = createController(chrome);

// Alarms are not guaranteed to survive browser updates/restarts: re-check
// on every service-worker start.
controller.ensureAlarm();

chrome.runtime.onInstalled.addListener(() => {
  controller.init();
});

chrome.runtime.onStartup.addListener(() => {
  controller.init();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  controller
    .handleMessage(msg, sender)
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true; // keep the channel open for the async response
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === HEALTH_ALARM) controller.checkHealth();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.settings || changes.runtime)) controller.updateBadge();
});

// chrome.notifications is not available in Safari.
if (chrome.notifications && chrome.notifications.onClicked) {
  chrome.notifications.onClicked.addListener((id) => {
    controller.focusWhatsApp();
    chrome.notifications.clear(id);
  });
}
