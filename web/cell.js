// Draws one cycle: soft at first, and as blocks once it's pointed at.
import { homesOf, layOut, stepsOf } from './blocks.js';
import { el } from './dom.js';
import { cloud, shade } from './haze.js';

const OUTSIDE = '@outside';

// The styles that code has to know, from tokens.css.
export function readLook() {
  const style = getComputedStyle(document.documentElement);
  const text = name => style.getPropertyValue(`--${name}`).trim();
  const number = name => parseFloat(text(name));
  return {
    softness: number('softness'), height: number('cell-height'), gap: number('cell-gap'), label: number('label-size'),
    friend: text('friend'), week: text('week'),
  };
}

const ruler = document.createElement('canvas').getContext('2d');
function widthOf(text, size, weight = 400) {
  ruler.font = `${weight} ${size}px system-ui`;
  return ruler.measureText(text).width;
}

const part = value => `${(value * 100).toFixed(2)}%`;

// Blocks for the whole cell. Zoomed in, `zoom` is the size it's drawn at, { w, h, text }, and the answer
// lists the parts too small to hold their name.
function drawBlocks(parent, { parts, colors, placed, size, look, zoom }) {
  const box = el('div', 'sharp', parent);
  const steps = stepsOf(parts);
  const top = placed.length ? Math.max(...placed.map(({ y, h }) => y + h)) : 0;
  const unlabeled = [];
  if (top < 0.97) el('div', 'area rest', box).style.bottom = top ? `calc(${part(top)} + var(--gap))` : '0';
  for (const { project, group, name, text, x, y, w, h } of placed) {
    const node = el('div', 'area', box);
    const { css, light } = shade(colors[group], steps.get(project));
    if (group === OUTSIDE) node.classList.add('hollow'); else node.style.background = css;
    // A gap between blocks, and none at the rim.
    const right = x + w > 0.999 ? '0px' : 'var(--gap)';
    const above = y + h > top - 0.001 ? '0px' : 'var(--gap)';
    Object.assign(node.style, { left: part(x), bottom: part(y), width: `calc(${part(w)} - ${right})`, height: `max(1px, calc(${part(h)} - ${above}))` });
    const ink = light && group !== OUTSIDE ? 'dark' : '';
    if (!name) continue;
    if (!zoom) {
      // Only whole names. A clipped one says nothing.
      const needs = widthOf(name, look.label) + 12;
      if (h * size.h > look.label * 1.7 && needs < w * size.w) el('span', needs < w * size.w / 2 ? ink : `${ink} tight`, node, name);
      continue;
    }
    const room = w * zoom.w - zoom.text * 1.5;
    if (widthOf(name, zoom.text, 600) < room && h * zoom.h > zoom.text * 3.4) {
      const label = el('span', ink, node);
      el('b', '', label, name);
      el('i', '', label, text);
    } else if (widthOf(`${name} ${text}`, zoom.text) < room && h * zoom.h > zoom.text * 1.7) el('span', `${ink} line`, node, `${name} ${text}`);
    else unlabeled.push({ name, text, color: group === OUTSIDE ? null : css });
  }
  return unlabeled;
}

const waiting = new WeakMap(); // halves whose blocks haven't been needed yet

// `parts` come from partsOf, `size` is the cell in pixels.
export function drawCell(parent, { parts, percent, colors, size, look, zoom }) {
  const level = Math.min(1, (percent ?? 0) / 100);
  const placed = layOut(parts, { ...size, level });
  if (zoom) return drawBlocks(parent, { parts, colors, placed, size, look, zoom });
  if (placed.length) {
    const bands = [...Map.groupBy(parts, ({ group }) => group)]
      .map(([id, list]) => ({ id, color: colors[id], share: list.reduce((sum, { share }) => sum + share, 0) }));
    const haze = el('div', 'haze', parent);
    haze.style.backgroundImage = cloud(bands, level, look.softness, homesOf(placed));
    el('div', 'grain', haze);
  }
  waiting.set(parent, () => drawBlocks(parent, { parts, colors, placed, size, look }));
  return [];
}

// Brings everything in `area` into focus, and lets go of what was in focus before.
export function sharpen(area, chart) {
  for (const old of chart.querySelectorAll('.lit')) if (old !== area) old.classList.remove('lit');
  if (!area || area.classList.contains('lit')) return;
  for (const half of area.querySelectorAll('.half')) {
    waiting.get(half)?.();
    waiting.delete(half);
  }
  void area.offsetWidth; // so that blocks drawn just now start out of focus
  area.classList.add('lit');
}

// One part that fills the cycle, where there's nothing to tell apart.
export const plain = (percent, text, name = '') => (percent > 0 ? [{ project: 'all', group: 'all', name, text, share: 1, rank: 0 }] : []);
