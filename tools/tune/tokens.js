// What the control panel offers for each token in web/tokens.css.
// `at` lists the parts of the page a token affects, so clicking one can find its settings.
// HINTS says where to look when none of those parts is on screen. The ones in ALWAYS can be on screen
// and still not show the change.
export const HINTS = {
  'page-width': 'Only shows when the window is wider than the page',
  'block-gap': 'Point at a cycle to see this',
  'label-size': 'Point at a cycle to see this',
  'hollow': 'Point at a cycle with use outside Claude Code to see this',
  'faded': 'Faded cycles are ones that recording missed. Showing it on one cycle',
  'sharpen-time': 'Point at a cycle to see this',
  'relax-time': 'Point at a cycle, then leave it, to see this',
  'dim': 'Point at a cycle to see this',
  'zoom-width': 'Click a cycle to see this',
  'zoom-time': 'Click a cycle to see this',
  'zoom-blur': 'Shows in the real page. Windows here leave the panel usable, so nothing is blurred',
  'zoom-shade': 'Shows in the real page. Windows here leave the panel usable, so they shade differently',
  'friend': 'Turn Compare on to see this',
  'friend-haze': 'Turn Compare on to see this',
  'slide-time': 'Press Play the slide to see this',
  'slide-ease': 'Press Play the slide to see this',
  'hour-height': 'Open Hours to see this',
  'hour-gap': 'Open Hours and point at a day to see this',
  'hour-blur': 'Open Hours to see this',
  'week': 'Open Weeks to see this',
  'grid': 'Open Hours to see this',
  'button': 'Open Projects to see this, or turn Compare off',
  'button-radius': 'Open Projects to see this',
  'selected': 'Open Projects to see this',
  'selected-ink': 'Open Projects to see this',
  'window': 'Open Projects to see this',
  'window-radius': 'Open Projects to see this',
  'field': 'Open Projects to see this',
  'field-radius': 'Open Projects to see this',
};
export const ALWAYS = new Set(['page-width', 'block-gap', 'label-size', 'hollow', 'sharpen-time', 'relax-time', 'dim', 'zoom-width', 'zoom-time', 'zoom-blur', 'zoom-shade', 'slide-time', 'slide-ease']);
const color = (name, label, at) => ({ name, label, at, type: 'color' });
const size = (name, label, at, min, max, step = 1, unit = 'px') => ({ name, label, at, type: 'number', min, max, step, unit });

export const EASES = {
  'Smooth': 'cubic-bezier(0.4, 0, 0.2, 1)',
  'Gentle': 'cubic-bezier(0.25, 0.1, 0.25, 1)',
  'Fast start': 'cubic-bezier(0, 0, 0.2, 1)',
  'Slow start': 'cubic-bezier(0.4, 0, 1, 1)',
  'Springy': 'cubic-bezier(0.34, 1.4, 0.64, 1)',
  'Even': 'linear',
};

export const GROUPS = [
  { title: 'Page', tokens: [
    color('page', 'Background', 'html, body'),
    size('page-width', 'Page width', 'main', 700, 1800, 10),
    size('page-padding', 'Page padding', 'html, body', 8, 120),
  ] },
  { title: 'Text', tokens: [
    color('ink', 'Main text', 'h1, main button, .value, .source.recorded, .recorded, #readout, dialog h2, .name'),
    color('quiet', 'Quiet text', '#status, main button, .legend, #readout, .axis, .about, dialog h3'),
    size('title-size', 'Title size', 'h1', 12, 40),
    size('text-size', 'Text size', '#status, button, .legend, .toggle, #readout', 9, 20, 0.5),
    size('axis-size', 'Dates and hours size', '.axis', 8, 18, 0.5),
  ] },
  { title: 'Cycles', tokens: [
    color('empty', 'Empty cycle', '.block, .run'),
    size('softness', 'Softness', '.block', 0, 1, 0.05, ''),
    size('cell-height', 'Height', '.block', 30, 160),
    size('cell-gap', 'Gap between cycles', '.block, .stack, .cycles', 0, 24),
    size('cell-radius', 'Corners', '.block, .run', 0, 30),
    size('block-gap', 'Gap between blocks', '.block', 0, 8, 0.5),
    size('label-size', 'Names in blocks', '.block', 8, 18, 0.5),
    color('hollow', 'Outside Claude Code', '.hollow, .block'),
    size('faded', 'Faded estimate', '.faded', 0.1, 1, 0.05, ''),
  ] },
  { title: 'On hover', tokens: [
    size('sharpen-time', 'Time to sharpen', '.block, .track, .run', 0, 2000, 50, 'ms'),
    size('relax-time', 'Time to soften again', '.block, .track, .run', 0, 3000, 50, 'ms'),
    size('dim', 'Rest of the day', '.block', 0.1, 1, 0.05, ''),
  ] },
  { title: 'Zoomed in', tokens: [
    size('zoom-width', 'Width, of the window', '#picture, #about', 30, 95, 1, 'vw'),
    size('zoom-time', 'Time to grow', '#picture', 0, 2000, 20, 'ms'),
    size('zoom-blur', 'Blur behind', '#zoom', 0, 60),
    size('zoom-shade', 'Shade behind', '#zoom', 0, 1, 0.01, ''),
  ] },
  { title: 'Comparison', tokens: [
    color('friend', 'Their color', '.theirs, .friend'),
    size('friend-haze', 'Their haze', '.theirs', 0.1, 1, 0.05, ''),
    size('slide-time', 'Slide', '.toggle', 0, 2000, 50, 'ms'),
    { name: 'slide-ease', label: 'Slide feel', at: '.toggle', type: 'ease' },
  ] },
  { title: 'Hours and weeks', tokens: [
    size('hour-height', 'Hours: height', '.track, .run', 6, 60),
    size('hour-gap', 'Hours: gap between quarters', '.track, .run', 0, 6, 0.5),
    size('hour-blur', 'Hours: softness', '.track, .run', 0, 40),
    color('week', 'Weeks', '.weeks .block'),
  ] },
  { title: 'Lines', tokens: [
    color('line', 'Estimated line', '.source, .rule'),
    color('grid', 'Hours grid', '.track, .grid'),
  ] },
  { title: 'Limit mark', tokens: [
    color('hit', 'Color', '.cross, .hit, .x, .failing'),
    size('mark-size', 'Size', '.cross, .hit', 6, 36),
    size('mark-weight', 'Thickness', '.cross, .hit', 0.5, 6, 0.1, ''),
    size('mark-edge', 'Dark edge', '.cross, .hit', 0, 10, 0.1, ''),
  ] },
  { title: 'Switch and windows', tokens: [
    color('toggle-on', 'Compare switch, on', '.toggle'),
    color('button', 'Button', 'dialog button, .toggle'),
    size('button-radius', 'Button corners', 'dialog button', 0, 99),
    color('selected', 'Main button', 'dialog .main'),
    color('selected-ink', 'Main button text', 'dialog .main'),
    color('window', 'Window', 'dialog'),
    size('window-radius', 'Window corners', 'dialog', 0, 48),
    color('field', 'Fields', 'input, select, pre'),
    size('field-radius', 'Field corners', 'input, select', 0, 20),
  ] },
];

export const TOKENS = GROUPS.flatMap(group => group.tokens);

// Is this a value the panel could have made? Anything else never reaches the stylesheet.
export function isValid(token, value) {
  if (typeof value !== 'string') return false;
  if (token.type === 'color') return /^#[0-9a-f]{6}$/.test(value);
  if (token.type === 'ease') return Object.values(EASES).includes(value);
  const [, number, unit] = /^(-?\d+(?:\.\d+)?)([a-z]*)$/.exec(value) ?? [];
  return number !== undefined && unit === token.unit && Number(number) >= token.min && Number(number) <= token.max;
}
