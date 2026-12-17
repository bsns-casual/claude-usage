// What a cycle is made of, and where its blocks go. No drawing here, so it can be tested without a browser.
import { STEPS } from './haze.js';

const OUTSIDE = '@outside';
const SMALL = 0.015; // of a cycle. Smaller projects are gathered into one block for each group
const LOWEST = 0.04; // of a cell, so that the lightest cycle can still be seen

const sumOf = (list, value) => list.reduce((sum, one) => sum + value(one), 0);
const text = whole => (whole ? `${whole}%` : '<1%');
const usedIn = cycle => (cycle?.percent > 0 ? Math.min(100, cycle.percent) : 0);

// Whole numbers that add up to the rounded total. The largest remainders are rounded up.
export function wholeParts(values, total) {
  const whole = values.map(Math.floor);
  let spare = Math.round(total) - whole.reduce((a, b) => a + b, 0);
  for (const i of values.map((_, i) => i).sort((a, b) => values[b] % 1 - values[a] % 1)) if (spare-- > 0) whole[i]++;
  return whole;
}

function groupTotals(cycle, groupOf) {
  const used = usedIn(cycle);
  const totals = new Map();
  if (!used) return totals;
  for (const [project, share] of Object.entries(cycle.shares)) {
    if (share > 0) totals.set(groupOf(project), (totals.get(groupOf(project)) ?? 0) + share * used);
  }
  const whole = wholeParts([...totals.values()], used);
  return new Map([...totals.keys()].map((group, i) => [group, whole[i]]));
}

// Each group's part of the limit, as text.
export const groupTexts = (cycle, groupOf) => new Map([...groupTotals(cycle, groupOf)].map(([group, whole]) => [group, text(whole)]));

// The projects in a cycle, biggest first. `text` is each one's part of the limit.
export function partsOf(cycle, { groupOf, ranks }) {
  const used = usedIn(cycle);
  const parts = [];
  for (const [group, whole] of groupTotals(cycle, groupOf)) {
    const all = Object.entries(cycle.shares).filter(([project, share]) => share > 0 && groupOf(project) === group)
      .map(([project, share]) => ({ project, name: project === OUTSIDE ? 'Outside Claude Code' : project, group, share, rank: ranks.get(project) ?? 0 }));
    const small = all.filter(({ share }) => share < SMALL);
    const mine = small.length < 2 ? all : [
      ...all.filter(({ share }) => share >= SMALL),
      { project: `@other ${group}`, name: 'Other', group, share: sumOf(small, ({ share }) => share), rank: Infinity },
    ];
    const numbers = wholeParts(mine.map(({ share }) => share * used), whole);
    parts.push(...mine.map((part, i) => ({ ...part, text: text(numbers[i]) })));
  }
  return parts.sort((a, b) => b.share - a.share);
}

// Cuts a box in two, the first part's share and the rest, across its longer side. Then the rest again.
function cut(parts, box, flip = false) {
  if (parts.length < 2) return parts.map(part => ({ ...part, ...box }));
  const [first, ...rest] = parts;
  const share = first.share / sumOf(parts, part => part.share);
  const [side, at] = box.w >= box.h ? ['w', 'x'] : ['h', 'y'];
  const size = box[side] * share;
  const one = { ...box, [side]: size };
  const two = { ...box, [side]: box[side] - size };
  if (flip) one[at] += two[side]; else two[at] += size;
  return [{ ...first, ...one }, ...cut(rest, two, !flip)];
}

// Gives each part a place in a cell `w` by `h` pixels that is `level` full. Places run from 0 to 1, from
// the bottom left, so the same blocks fit a cell of any size.
export function layOut(parts, { w, h, level }) {
  return cut(parts, { x: 0, y: 0, w, h: Math.max(level, LOWEST) * h })
    .map(part => ({ ...part, x: part.x / w, y: part.y / h, w: part.w / w, h: part.h / h }));
}

// The middle of each group's blocks, from the top left as CSS counts, and pushed outward so that glows
// don't pile up in the center.
export function homesOf(placed) {
  const out = value => Math.min(1, Math.max(0, 0.5 + (value - 0.5) * 1.35));
  return new Map([...Map.groupBy(placed, ({ group }) => group)].map(([group, list]) => {
    const area = sumOf(list, ({ w, h }) => w * h);
    const middle = (at, side) => sumOf(list, one => (one[at] + one[side] / 2) * one.w * one.h) / area;
    return [group, { x: out(middle('x', 'w')), y: out(1 - middle('y', 'h')) }];
  }));
}

// Each project's place in its group, by everything it ever used.
export function ranksOf(cycles, groupOf) {
  const totals = new Map();
  for (const cycle of cycles) {
    for (const [project, share] of Object.entries(cycle.shares)) totals.set(project, (totals.get(project) ?? 0) + share * cycle.percent);
  }
  const ranks = new Map();
  const biggest = [...totals].sort((a, b) => b[1] - a[1]);
  for (const list of Map.groupBy(biggest, ([project]) => groupOf(project)).values()) list.forEach(([project], i) => ranks.set(project, i));
  return ranks;
}

// Which step of its group's color each project gets. It's the same one everywhere, unless a bigger
// project of that group is in the same cycle and has it.
export function stepsOf(parts) {
  const taken = new Map();
  const steps = new Map();
  for (const { project, group, rank } of [...parts].sort((a, b) => a.rank - b.rank)) {
    const used = taken.get(group) ?? new Set();
    let step = Number.isFinite(rank) ? rank % STEPS : 0;
    for (let i = 0; used.has(step) && i < STEPS; i++) step = (step + 1) % STEPS;
    taken.set(group, used.add(step));
    steps.set(project, step);
  }
  return steps;
}
