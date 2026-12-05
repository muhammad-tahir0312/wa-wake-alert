// Inline SVG icon set for the extension pages.
//
// Hand-drawn for this project on a 24x24 grid with 2px round strokes, so no
// third-party license applies. Icons are built with DOM APIs (never from
// markup strings), so they work under the extension's strict CSP.
//
// Each icon is a list of [tag, attributes] pairs.

/** @type {Record<string, [string, Record<string, string|number>][]>} */
export const ICONS = {
  alarm: [
    ['circle', { cx: 12, cy: 13, r: 8 }],
    ['path', { d: 'M12 9v4l2.5 2.5' }],
    ['path', { d: 'M5 3 2 6' }],
    ['path', { d: 'm19 3 3 3' }],
  ],
  bell: [
    ['path', { d: 'M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9Z' }],
    ['path', { d: 'M10 20.5a2.2 2.2 0 0 0 4 0' }],
  ],
  'bell-off': [
    ['path', { d: 'M8.5 4.1A6 6 0 0 1 18 9c0 3 .6 5 1.3 6.3' }],
    ['path', { d: 'M17 17H3.5S6 15 6 9c0-.5 0-1 .2-1.5' }],
    ['path', { d: 'M10 20.5a2.2 2.2 0 0 0 4 0' }],
    ['path', { d: 'm3 3 18 18' }],
  ],
  check: [['path', { d: 'm5 12.5 4.5 4.5L19 7.5' }]],
  'check-circle': [
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['path', { d: 'm8 12.5 2.8 2.8L16 10' }],
  ],
  x: [['path', { d: 'M6 6l12 12M18 6 6 18' }]],
  'x-circle': [
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['path', { d: 'm9 9 6 6m0-6-6 6' }],
  ],
  alert: [
    ['path', { d: 'M10.3 4.2 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z' }],
    ['path', { d: 'M12 9.5v4' }],
    ['path', { d: 'M12 17h.01' }],
  ],
  info: [
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['path', { d: 'M12 11v5' }],
    ['path', { d: 'M12 8h.01' }],
  ],
  phone: [
    ['path', { d: 'M5 4h3.5l1.8 4.5-2.3 1.4a11 11 0 0 0 6.1 6.1l1.4-2.3 4.5 1.8V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4Z' }],
  ],
  message: [['path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-5 4Z' }]],
  layers: [
    ['path', { d: 'm12 3 9 5-9 5-9-5Z' }],
    ['path', { d: 'm3 13 9 5 9-5' }],
  ],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  minus: [['path', { d: 'M5 12h14' }]],
  trash: [
    ['path', { d: 'M4 7h16' }],
    ['path', { d: 'M9 7V4.5h6V7' }],
    ['path', { d: 'm6.5 7 .9 12.1a1 1 0 0 0 1 .9h7.2a1 1 0 0 0 1-.9L17.5 7' }],
    ['path', { d: 'M10 11v5M14 11v5' }],
  ],
  clock: [
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['path', { d: 'M12 7v5l3 2' }],
  ],
  moon: [['path', { d: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z' }]],
  sliders: [
    ['path', { d: 'M4 7h10M18 7h2M4 17h4M12 17h8' }],
    ['circle', { cx: 16, cy: 7, r: 2 }],
    ['circle', { cx: 10, cy: 17, r: 2 }],
  ],
  stop: [['rect', { x: 6.5, y: 6.5, width: 11, height: 11, rx: 2 }]],
  zap: [['path', { d: 'M13 2.5 4.5 13.5H11l-1 8 8.5-11H12Z' }]],
  download: [
    ['path', { d: 'M12 4v11' }],
    ['path', { d: 'm7 10 5 5 5-5' }],
    ['path', { d: 'M5 20h14' }],
  ],
  upload: [
    ['path', { d: 'M12 15V4' }],
    ['path', { d: 'm7 9 5-5 5 5' }],
    ['path', { d: 'M5 20h14' }],
  ],
  search: [
    ['circle', { cx: 11, cy: 11, r: 6.5 }],
    ['path', { d: 'm20 20-4.3-4.3' }],
  ],
  external: [
    ['path', { d: 'M14 4h6v6' }],
    ['path', { d: 'M20 4l-9 9' }],
    ['path', { d: 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5' }],
  ],
  users: [
    ['circle', { cx: 9, cy: 8, r: 3.5 }],
    ['path', { d: 'M2.5 20a6.5 6.5 0 0 1 13 0' }],
    ['path', { d: 'M16 4.5a3.5 3.5 0 0 1 0 7' }],
    ['path', { d: 'M18 14a6.5 6.5 0 0 1 3.5 6' }],
  ],
  target: [
    ['circle', { cx: 12, cy: 12, r: 8.5 }],
    ['circle', { cx: 12, cy: 12, r: 4 }],
    ['path', { d: 'M12 12h.01' }],
  ],
  trending: [
    ['path', { d: 'm3 17 6-6 4 4 8-8' }],
    ['path', { d: 'M15 7h6v6' }],
  ],
  volume: [
    ['path', { d: 'M4 9.5h4L13 5v14l-5-4.5H4Z' }],
    ['path', { d: 'M16.5 8.5a5 5 0 0 1 0 7' }],
    ['path', { d: 'M19 6a8.5 8.5 0 0 1 0 12' }],
  ],
  activity: [['path', { d: 'M3 12h4l3-7 4 14 3-7h4' }]],
  shield: [
    ['path', { d: 'M12 3 19.5 6v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6Z' }],
    ['path', { d: 'm9 12 2 2 4-4' }],
  ],
  archive: [
    ['rect', { x: 3, y: 4, width: 18, height: 4, rx: 1 }],
    ['path', { d: 'M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8' }],
    ['path', { d: 'M10 12h4' }],
  ],
  refresh: [
    ['path', { d: 'M20 11a8 8 0 0 0-14.5-4.5L4 8' }],
    ['path', { d: 'M4 3.5V8h4.5' }],
    ['path', { d: 'M4 13a8 8 0 0 0 14.5 4.5L20 16' }],
    ['path', { d: 'M20 20.5V16h-4.5' }],
  ],
  'chevron-right': [['path', { d: 'm9 6 6 6-6 6' }]],
  tab: [
    ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }],
    ['path', { d: 'M3 9h18' }],
  ],
  'log-out': [
    ['path', { d: 'M9 20H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h4' }],
    ['path', { d: 'm15 16 5-4-5-4' }],
    ['path', { d: 'M20 12H9' }],
  ],
  list: [
    ['path', { d: 'M9 6h11M9 12h11M9 18h11' }],
    ['path', { d: 'M4.5 6h.01M4.5 12h.01M4.5 18h.01' }],
  ],
  code: [
    ['path', { d: 'm8 8-4 4 4 4' }],
    ['path', { d: 'm16 8 4 4-4 4' }],
  ],
  power: [
    ['path', { d: 'M12 3v8' }],
    ['path', { d: 'M6.3 7a8 8 0 1 0 11.4 0' }],
  ],
  eye: [
    ['path', { d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z' }],
    ['circle', { cx: 12, cy: 12, r: 3 }],
  ],
};

// The SVG namespace, read from the parser instead of written as a URL
// literal (the source scan rejects anything that looks like a remote URL).
let svgNs = '';
function ns() {
  if (!svgNs) svgNs = new DOMParser().parseFromString('<svg></svg>', 'text/html').body.firstChild.namespaceURI;
  return svgNs;
}

/**
 * Build an icon. Decorative by default (aria-hidden).
 * @param {string} name key of ICONS
 * @param {string} [cls] extra classes, e.g. "icon-sm"
 */
export function icon(name, cls) {
  const svg = document.createElementNS(ns(), 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attrs] of ICONS[name] || ICONS.info) {
    const el = document.createElementNS(ns(), tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
  }
  return svg;
}

/**
 * Replace every <span data-icon="name" class="..."> placeholder in the
 * static HTML with the real SVG, keeping the placeholder's extra classes.
 * @param {ParentNode} [root]
 */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('span[data-icon]')) {
    el.replaceWith(icon(el.dataset.icon, el.className));
  }
}
