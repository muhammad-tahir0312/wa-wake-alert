// Load the classic content scripts (in manifest order) into this test's
// global scope. They attach to globalThis.WAWA.
import '../../extension/content/namespace.js';
import '../../extension/content/selectors.js';
import '../../extension/content/detector.js';
import '../../extension/content/escalation.js';
import '../../extension/content/actions.js';
import '../../extension/content/alarm.js';
import '../../extension/content/wake.js';

export const WAWA = globalThis.WAWA;
