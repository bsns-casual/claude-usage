import { COLORS, MAX_GROUPS, NEXT_COLORS } from './colors.js';
import { el } from './dom.js';
import { exportText, tokenText } from './layout.js';

const GENERAL = 'general';

// A dialog with a title, a line or two about it (or null), a scrolling middle, and Cancel beside one main button.
// `save` may throw; its message is shown and the dialog stays open. With no `save`, the one button closes.
function openPanel(title, about, saveText, save) {
  const dialog = el('dialog', '', document.body);
  const form = el('form', '', dialog);
  el('h2', '', form, title);
  if (about) el('p', 'about', form, about);
  const content = el('div', 'content', form);
  const buttons = el('div', 'buttons', form);
  const error = el('p', 'error', buttons);
  error.setAttribute('role', 'alert');
  const close = () => { dialog.close(); dialog.remove(); };
  if (save) smallButton(buttons, 'Cancel', close);
  const main = el('button', 'main', buttons, saveText);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    error.textContent = '';
    main.disabled = true;
    try {
      await save?.();
      close();
    } catch (problem) {
      error.textContent = problem.message;
    } finally {
      main.disabled = false;
    }
  });
  dialog.addEventListener('close', () => dialog.remove()); // closed with Escape
  dialog.setAttribute('aria-label', title);
  dialog.showModal();
  return { content };
}

function smallButton(parent, text, run) {
  const button = el('button', '', parent, text);
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

// `onSave` is given { groups, projects } and throws if they're refused.
export function openProjects(data, onSave) {
  const groups = structuredClone(data.groups.groups);
  const chosen = { ...data.groups.projects };
  const started = groups.some(group => group.id.startsWith('start-')) ? ' Your biggest projects start with a group each.' : '';
  const { content } = openPanel('Projects', `Only visible to you. Groups and project names stay on this Mac.${started}`, 'Save', () => onSave({ groups, projects: chosen }));

  el('h3', '', content, 'Groups');
  const groupRows = el('div', '', content);
  const add = smallButton(content, 'Add group', () => {
    const names = new Set(groups.map(group => group.name));
    let name = 'New group';
    for (let i = 2; names.has(name); i++) name = `New group ${i}`;
    const used = new Set(groups.map(group => group.color));
    const color = NEXT_COLORS.find(one => !used.has(one)) ?? NEXT_COLORS[0];
    const group = { id: `g-${crypto.randomUUID().slice(0, 8)}`, name, color };
    groups.splice(groups.findIndex(one => one.id === GENERAL), 0, group);
    draw();
    const input = groupRows.querySelector(`[data-id="${group.id}"] input[type=text]`);
    input.focus();
    input.select();
  });
  const full = el('p', 'note', content, `${MAX_GROUPS} groups at most. Past that, colors start to look alike.`);
  el('h3', '', content, 'Projects');
  const projectRows = el('div', '', content);

  function drawGroups() {
    add.hidden = groups.length >= MAX_GROUPS;
    full.hidden = !add.hidden;
    groupRows.replaceChildren(...groups.map(group => {
      const row = el('div', 'row group');
      row.dataset.id = group.id;
      const name = el('input', '', row);
      name.type = 'text';
      name.maxLength = 24;
      name.value = group.name;
      name.setAttribute('aria-label', 'Group name');
      name.addEventListener('input', () => { group.name = name.value; });
      name.addEventListener('change', drawProjects);
      const swatches = el('div', 'swatches', row);
      swatches.setAttribute('role', 'radiogroup');
      swatches.setAttribute('aria-label', 'Color');
      // A color that's no longer offered stays a choice for a group that has it.
      const offered = Object.values(COLORS).includes(group.color) ? COLORS : { ...COLORS, 'Earlier color': group.color };
      for (const [colorName, color] of Object.entries(offered)) {
        const swatch = el('input', '', swatches);
        swatch.type = 'radio';
        swatch.name = `color-${group.id}`;
        swatch.checked = color === group.color;
        swatch.style.background = color;
        swatch.setAttribute('aria-label', colorName);
        swatch.addEventListener('change', () => { group.color = color; });
      }
      if (group.id === GENERAL) el('span', 'blank', row);
      else {
        smallButton(row, 'Delete', () => {
          groups.splice(groups.indexOf(group), 1);
          for (const [project, id] of Object.entries(chosen)) if (id === group.id) delete chosen[project];
          draw();
        }).setAttribute('aria-label', `Delete ${group.name}`);
      }
      return row;
    }));
  }

  function drawProjects() {
    projectRows.replaceChildren(...data.projects.map(({ name, tokens }) => {
      const row = el('div', 'row');
      el('span', 'name', row, name);
      el('span', 'amount', row, tokenText(tokens));
      const menu = el('select', '', row);
      menu.setAttribute('aria-label', `Group for ${name}`);
      for (const group of groups) {
        const option = el('option', '', menu, group.name);
        option.value = group.id;
        option.selected = group.id === (chosen[name] ?? GENERAL);
      }
      menu.addEventListener('change', () => { chosen[name] = menu.value; });
      return row;
    }));
    if (!data.projects.length) el('p', 'note', projectRows, 'No projects yet');
  }

  function draw() { drawGroups(); drawProjects(); }
  draw();

  if (data.unknownModels.length) {
    el('h3', '', content, 'Models with no known price');
    for (const { model, pricedAs } of data.unknownModels) el('p', 'note', content, `${model}, priced as ${pricedAs}`);
  }
}

// Shows exactly what will be in the file before it's saved. Nothing is sent anywhere.
export function openExport(share) {
  const text = exportText(share);
  const about = 'All project names and types are removed. Only the percentage per cycle is shared, with its date and your plan.';
  const { content } = openPanel('Share yours', about, 'Save', () => {
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = 'usage-export.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  });
  const preview = el('pre', '', content, text);
  preview.tabIndex = 0;
  preview.setAttribute('aria-label', 'File contents');
}

// `onImport` is given { label, data } and throws if they're refused.
export function openImport(friend, onImport) {
  const title = friend ? 'Replace comparison' : 'Add comparison';
  const about = `Choose the usage-export.json file someone sent you. Only you can see it.${
    friend ? ` You can compare with one person at a time, so this replaces ${friend.label}.` : ''}`;
  const { content } = openPanel(title, about, friend ? 'Replace' : 'Add', async () => {
    const [chosen] = file.files;
    if (!chosen) throw new Error('Choose a file');
    let data;
    try {
      if (chosen.size > 1024 * 1024) throw new Error();
      data = JSON.parse(await chosen.text());
    } catch {
      throw new Error('Not a usage file');
    }
    await onImport({ label: name.value, data });
  });
  const field = (text, type) => {
    const label = el('label', 'row', content);
    el('span', 'caption', label, text);
    const input = el('input', '', label);
    input.type = type;
    return input;
  };
  const file = field('File', 'file');
  file.accept = '.json,application/json';
  const name = field('Name', 'text');
  name.maxLength = 24;
}

export function openRemove(friend, onRemove) {
  const { content } = openPanel(`Remove ${friend.label}`, null, 'Remove', onRemove);
  el('p', 'note', content, 'Deletes the imported file.');
}

export function openNotice(title, text) {
  const { content } = openPanel(title, null, 'Close', null);
  el('p', 'note', content, text);
}
