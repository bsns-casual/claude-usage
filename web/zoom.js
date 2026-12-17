// The zoomed view. A cycle grows out of its place in the chart, and goes back there when closed.
import { clock } from './days.js';
import { el } from './dom.js';
import { tokenText } from './layout.js';

const SHAPE = 1.86; // a cycle's width over its height at 7 days
const AROUND = 170; // room for the text under the picture, and some air
const still = matchMedia('(prefers-reduced-motion: reduce)');

// `find(key)` gives { node, read, draw } for a cycle in the chart, or null if it isn't there any more.
// `keys()` lists those that can be opened, oldest first.
export function makeZoom(dialog, { find, keys, speak }) {
  const picture = dialog.querySelector('#picture');
  const about = dialog.querySelector('#about');
  let key = null;
  let byKey = false;
  let leaving = false;

  function fill() {
    const { read, draw } = find(key);
    const style = getComputedStyle(document.documentElement);
    const w = Math.round(document.body.clientWidth * parseFloat(style.getPropertyValue('--zoom-width')) / 100);
    const h = Math.round(Math.max(120, Math.min(w / SHAPE, innerHeight - AROUND)));
    const text = Math.max(13, Math.min(24, w / 52));
    dialog.style.width = `${w}px`;
    dialog.style.setProperty('--zoom-text', `${text}px`);
    dialog.setAttribute('aria-label', speak(read));
    picture.style.height = `${h}px`;
    picture.classList.toggle('both', read.friend !== undefined);
    picture.replaceChildren();
    const unlabeled = draw(picture, { w, h, text });

    const top = el('div');
    el('span', '', top, read.when);
    el('b', '', top, read.what);
    const below = el('div', 'quiet');
    const rest = el('span', 'rest', below);
    for (const { name, text: amount, color } of unlabeled) {
      const item = el('span', '', rest);
      const mark = el('i', color ? '' : 'hollow', item);
      if (color) mark.style.background = color;
      item.append(`${name} ${amount}`);
    }
    el('span', '', below, [read.hitAt && `Hit limit ${clock(read.hitAt)}`, read.tokens && tokenText(read.tokens)].filter(Boolean).join(', '));
    about.replaceChildren(top, below);
  }

  // What puts the picture exactly on its cell.
  function onCell(node) {
    const from = node.getBoundingClientRect();
    const to = picture.getBoundingClientRect();
    return { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` };
  }
  const words = () => dialog.querySelectorAll('.area span, #about');
  const zoomTime = () => (still.matches ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom-time')));

  function open(next, withKeyboard) {
    key = next;
    byKey = withKeyboard;
    fill();
    dialog.showModal();
    const timing = { duration: zoomTime(), easing: 'cubic-bezier(.3, 0, .1, 1)' };
    picture.animate([onCell(find(key).node), { transform: 'none' }], timing);
    for (const word of words()) word.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], { duration: timing.duration });
  }

  async function close() {
    if (leaving || !dialog.open) return;
    const node = find(key)?.node;
    const duration = zoomTime() * 0.7;
    if (node && duration) {
      leaving = true;
      dialog.classList.add('leaving');
      const timing = { duration, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' };
      const fades = [...words()].map(word => word.animate([{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }], timing));
      const move = picture.animate([{ transform: 'none' }, onCell(node)], timing);
      await move.finished.catch(() => {});
      dialog.close();
      for (const one of [move, ...fades]) one.cancel();
      dialog.classList.remove('leaving');
      leaving = false;
    } else dialog.close();
    find(key)?.node.focus({ preventScroll: true, focusVisible: byKey });
  }

  dialog.addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step || leaving) return;
    const all = keys();
    const next = all[all.indexOf(key) + step];
    if (!next) return;
    key = next;
    fill();
  });

  return {
    open,
    // After the chart was drawn again, or the window changed size.
    refresh() {
      if (!dialog.open || leaving) return;
      if (find(key)) fill(); else dialog.close();
    },
  };
}
