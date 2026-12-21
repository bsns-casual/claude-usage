// A day runs 6am to 6am, local time, so a late night stays with the day it began.
// Shared by the server and the page.
export const DAY_STARTS_AT = 6;

const pad = number => String(number).padStart(2, '0');
const name = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function dayOf(time) {
  const date = new Date(time);
  const before = date.getHours() < DAY_STARTS_AT ? 1 : 0;
  return name(new Date(date.getFullYear(), date.getMonth(), date.getDate() - before));
}

// 6am on that day.
export function dayStart(day) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, DAY_STARTS_AT);
}

// Steps by calendar date, not by 24 hours: two days a year are 23 or 25 hours long.
export function addDays(day, count) {
  const [year, month, date] = day.split('-').map(Number);
  return name(new Date(year, month - 1, date + count));
}

export const daySpan = day => ({ start: dayStart(day), end: dayStart(addDays(day, 1)) });

export function lastDays(count, now) {
  const today = dayOf(now);
  return Array.from({ length: count }, (_, i) => addDays(today, i - count + 1));
}

// 6pm, 2:50am
export function clock(time) {
  const at = new Date(time);
  const minutes = at.getMinutes() ? `:${pad(at.getMinutes())}` : '';
  return `${at.getHours() % 12 || 12}${minutes}${at.getHours() < 12 ? 'am' : 'pm'}`;
}
