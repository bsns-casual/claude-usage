// A cycle out of focus. No drawing here, so it can be tested without a browser.
// Colors are mixed as oklab, where a blend of blue and orange doesn't turn to mud.

const percent = part => `${(part * 100).toFixed(1)}%`;
const css = ([l, a, b], strength = 1) => `oklab(${l.toFixed(4)} ${a.toFixed(4)} ${b.toFixed(4)} / ${strength.toFixed(3)})`;

export function oklab(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const blurFor = softness => 0.05 + softness * 0.2;

// The normal curve's running total, near enough.
function under(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail = Math.exp(-x * x / 2) * 0.3989423 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - tail : tail;
}

// How strong the haze is at a height, both from 0 to 1. Half at the cycle's own level.
export function strengthAt(height, level, softness) {
  return level >= 1 ? 1 : under((level - height) / blurFor(softness));
}

// The biggest group as a dome rising from the floor, with the others glowing in from where their blocks
// will be. `bands` are { id, color, share } and `homes` comes from homesOf.
export function cloud(bands, level, softness, homes) {
  const full = level >= 1;
  const [main, ...others] = [...bands].sort((a, b) => b.share - a.share);
  const [l, a, b] = oklab(main.color);
  const reach = full ? 1.5 : level + blurFor(softness) * 2;
  const dome = Array.from({ length: 12 }, (_, i) => i / 11).map(t => {
    const strength = full ? 1 - 0.55 * t * t : strengthAt(t * reach, level, softness) * (1 - t ** 8);
    return `${css([l + 0.06 - 0.12 * t, a, b], strength)} ${percent(t)}`;
  });
  const glows = others.filter(({ share }) => share > 0.04).map(({ id, color, share }) => {
    const size = Math.sqrt(share);
    const most = strengthAt(0, level, softness) * Math.min(1, 0.45 + share);
    const fade = [0, 0.25, 0.5, 0.75, 1].map(t => `${css(oklab(color), most * Math.cos(t * Math.PI / 2) ** 2)} ${percent(t)}`);
    const { x, y } = homes.get(id);
    return `radial-gradient(ellipse ${percent(0.3 + size)} ${percent(Math.min(1, reach) * (0.35 + size))} at ${percent(x)} ${percent(y)}, ${fade.join(', ')})`;
  });
  const x = 0.5 + (homes.get(main.id).x - 0.5) * 0.7;
  return [...glows, `radial-gradient(ellipse ${full ? '110%' : '95%'} ${percent(reach)} at ${percent(x)} 100%, ${dome.join(', ')})`].join(', ');
}

// Five steps of one color, for projects that share a group: how much lighter, and how strong the color.
// A pale color has more room below it, and a deep one more above.
const SCALES = {
  middle: [[0, 1], [-0.15, 0.95], [0.13, 0.75], [-0.23, 0.8], [0.2, 0.5]],
  pale: [[0, 1], [-0.16, 0.95], [0.1, 0.45], [-0.26, 0.8], [-0.08, 0.95]],
  deep: [[0, 1], [0.14, 0.85], [-0.1, 0.8], [0.25, 0.6], [0.34, 0.35]],
};
export const STEPS = 5;

// `light` says whether text on it has to be dark.
export function shade(color, step) {
  const [l, a, b] = oklab(color);
  const [change, strength] = SCALES[l > 0.72 ? 'pale' : l < 0.6 ? 'deep' : 'middle'][step % STEPS];
  const lab = [Math.min(0.95, l + change), a * strength, b * strength];
  return { lab, css: css(lab), light: lab[0] > 0.72 };
}
