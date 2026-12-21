// Times when Claude's limits were temporarily larger. Shared by the server and the page.
// Claude Code's report doesn't mention these, so each one is copied here from its announcement.
import { clock } from './days.js';

const PROMOS = [
  // https://support.claude.com/en/articles/19096155-holiday-2026-usage-promotion
  { from: Date.parse('2026-12-21T11:00:00-08:00'), to: Date.parse('2027-01-03T16:00:00-08:00'), times: 2 },
];

const DAY = 24 * 60 * 60 * 1000;
const ms = time => new Date(time).getTime();

// How much further use went at that moment: 2 means it counted half as much.
export function timesAt(time) {
  const at = ms(time);
  return PROMOS.find(({ from, to }) => at >= from && at < to)?.times ?? 1;
}

export function promoIn(start, end) {
  return PROMOS.find(({ from, to }) => ms(start) < to && ms(end) > from) ?? null;
}

const label = ({ times }) => `${times}x limits`;
export const shortDate = time => `${new Date(time).getDate()} ${new Date(time).toLocaleDateString('en-US', { month: 'short' })}`;

// "2x limits", and from or until when, if only part of a cycle or week was covered.
export function promoText({ start, end }) {
  const promo = promoIn(start, end);
  if (!promo) return '';
  const say = ms(end) - ms(start) > DAY ? shortDate : clock;
  const parts = [label(promo)];
  if (ms(start) < promo.from) parts.push(`from ${say(promo.from)}`);
  if (ms(end) > promo.to) parts.push(`until ${say(promo.to)}`);
  return parts.join(' ');
}

export function promoNow(now) {
  const promo = promoIn(now, ms(now) + 1);
  return promo ? `${label(promo)} until ${shortDate(promo.to)}` : '';
}

// Which of the days or weeks shown an offer touched, as runs to draw a line under.
export function promoRuns(spans) {
  const runs = [];
  let last = null;
  spans.forEach(({ start, end }, i) => {
    const promo = promoIn(start, end);
    if (promo && promo === last) runs.at(-1).count++;
    else if (promo) {
      const less = promo.times === 2 ? 'half as much' : `1/${promo.times} as much`;
      const about = `Use counted ${less}, from ${clock(promo.from)} on ${shortDate(promo.from)} to ${clock(promo.to)} on ${shortDate(promo.to)}`;
      runs.push({ from: i, count: 1, text: label(promo), short: `${promo.times}x`, about });
    }
    last = promo;
  });
  return runs;
}
