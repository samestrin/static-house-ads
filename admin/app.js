// The editor page. Every value from the manifest is set as text or as an input
// value, never as HTML.
import { renderCard } from '../src/render.js';
import { validateManifest } from '../build/validate.js';
import { toForm, fromForm, groupErrors, newCreative, copyCreative, flightText } from './model.js';
import { lanes } from './board.js';

const GROUPS = [
  ['where', 'Where it shows'],
  ['when', 'When it runs'],
  ['priority', 'Priority'],
  ['says', 'What it says'],
];

const FIELDS = [
  { group: 'where', name: 'slots', label: 'Slots', kind: 'chips', placeholder: 'Add slot', hint: 'Click a slot to turn it on or off, or type a new one.' },
  { group: 'where', name: 'include_sites', label: 'Only on sites', kind: 'chips', placeholder: 'Add site', hint: 'Host names. Empty means every site.' },
  { group: 'where', name: 'exclude_sites', label: 'Never on sites', kind: 'chips', placeholder: 'Add site' },
  { group: 'where', name: 'tags', label: 'Tags', kind: 'chips', placeholder: 'Add tag', hint: 'When set, the slot must share a tag.' },
  { group: 'when', name: 'start_at', label: 'Start (your local time)', type: 'datetime-local' },
  { group: 'when', name: 'end_at', label: 'End (your local time)', type: 'datetime-local' },
  { group: 'priority', name: 'tier', label: 'Tier', type: 'number', hint: 'Lower wins. Default 2.' },
  { group: 'priority', name: 'weight', label: 'Weight', type: 'number', hint: 'Share within the tier. Default 1.' },
  { group: 'says', name: 'id', label: 'ID', hint: 'Unique. Letters, digits, - and _. Used as the UTM campaign.' },
  { group: 'says', name: 'url', label: 'Link', type: 'url', hint: 'Must start with https://' },
  { group: 'says', name: 'title', label: 'Title' },
  { group: 'says', name: 'body', label: 'Body', kind: 'textarea' },
  { group: 'says', name: 'cta', label: 'Button text' },
  { group: 'says', name: 'image', label: 'Image', hint: 'An https URL, or a path under assets/' },
  { group: 'says', name: 'image_alt', label: 'Image description' },
  { group: 'says', name: 'sponsored', label: 'Sponsored', hint: 'Adds a Sponsored label and rel="sponsored".', type: 'checkbox' },
];

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== undefined) el.setAttribute(k, v);
  }
  el.append(...children.filter(Boolean));
  return el;
}

function previewBase() {
  try {
    return new URL('/', location.href).href;
  } catch {
    return 'http://localhost/';
  }
}

export async function mount(root, { fetch = window.fetch.bind(window), now = Date.now, timeZone } = {}) {
  const state = { manifest: null, creatives: [], selected: -1, touched: new Set(), saved: '', etag: '', confirmDelete: false, saving: false };

  const message = h('p', { class: 'ed-message', role: 'status' });
  const reload = h('button', { class: 'ed-reload', type: 'button', text: 'Reload', hidden: true, onclick: () => location.reload() });
  const banner = h('div', { class: 'ed-banner' }, message, reload);
  const dirty = h('span', { class: 'ed-dirty', text: 'Unsaved changes', hidden: true });
  const saveHint = h('span', { class: 'ed-save-hint', text: 'Fix the problems first', hidden: true });
  const ok = h('p', { class: 'ed-ok', text: 'No problems' });
  const save = h('button', { class: 'ed-save', type: 'button', text: 'Save', onclick: () => doSave() });
  const board = h('section', { class: 'ed-board', 'aria-label': 'Cards by slot' });
  const flight = h('p', { class: 'ed-flight', 'aria-live': 'polite' });
  const errors = h('ul', { class: 'ed-errors' });
  const preview = h('div', { class: 'ed-preview' });
  const empty = h('p', { class: 'ed-empty', text: 'No cards yet. Add one to start.', hidden: true });
  const copy = h('button', { class: 'ed-copy', type: 'button', text: 'Copy card', onclick: () => doCopy() });
  const del = h('button', { class: 'ed-delete', type: 'button', text: 'Delete card', onclick: () => doDelete() });
  const form = h('form', { class: 'ed-form', onsubmit: (e) => e.preventDefault(), oninput: onEdit, onchange: onEdit });

  const splitList = (v) => String(v).split(/[\s,]+/).filter(Boolean);
  const chipFields = {};

  // A list field: chips (or slot toggles) plus a text box. The value lives in a
  // hidden input with the field's name, so the form logic reads it like any
  // other field, and an edit marks only this field as touched.
  function chipField(f, id) {
    const hidden = h('input', { type: 'hidden', name: f.name });
    const entry = h('input', { id, class: 'ed-chips__input', type: 'text', placeholder: f.placeholder, autocomplete: 'off' });
    const box = h('div', { class: 'ed-chips', 'data-chips': f.name });
    const items = () => splitList(hidden.value);
    const set = (list) => {
      hidden.value = list.join(', ');
      draw();
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const add = (tokens) => {
      const cur = items();
      const next = [...cur];
      for (const t of tokens) if (!next.includes(t)) next.push(t);
      if (next.length !== cur.length) set(next);
    };
    const commit = () => {
      const tokens = splitList(entry.value);
      entry.value = '';
      add(tokens);
    };
    function draw() {
      const list = items();
      const focused = box.contains(document.activeElement) ? document.activeElement : null;
      const keep = focused?.classList.contains('ed-slot') ? focused.textContent : null;
      let parts;
      if (f.name === 'slots') {
        const known = [];
        for (const c of state.creatives) for (const s of Array.isArray(c.slots) ? c.slots : []) if (typeof s === 'string' && !known.includes(s)) known.push(s);
        for (const s of list) if (!known.includes(s)) known.push(s);
        parts = known.map((name) => {
          const on = list.includes(name);
          return h('button', {
            type: 'button',
            class: 'ed-slot',
            'aria-pressed': String(on),
            text: name,
            onclick: () => set(on ? list.filter((x) => x !== name) : [...list, name]),
          });
        });
      } else {
        parts = list.map((v) =>
          h(
            'span',
            { class: 'ed-chip' },
            h('span', { class: 'ed-chip__text', text: v }),
            h('button', {
              type: 'button',
              class: 'ed-chip__x',
              'data-value': v,
              'aria-label': `Remove ${v}`,
              text: '×',
              onclick: () => set(items().filter((x) => x !== v)),
            }),
          ),
        );
      }
      // Swap the chips but never move the text box: moving it drops focus,
      // and the next keys (a space) would scroll the page instead.
      for (const n of [...box.childNodes]) if (n !== entry) n.remove();
      if (entry.parentNode !== box) box.append(entry);
      for (const n of parts) box.insertBefore(n, entry);
      if (focused && focused !== entry) {
        const same = keep !== null && parts.find((b) => b.textContent === keep);
        (same || entry).focus();
      }
    }
    entry.addEventListener('input', () => {
      const v = entry.value;
      if (!/[\s,]/.test(v)) return;
      const tokens = v.split(/[\s,]+/);
      const rest = /[\s,]$/.test(v) ? '' : tokens.pop();
      entry.value = rest;
      add(tokens.filter(Boolean));
    });
    entry.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Backspace' && entry.value === '' && items().length) {
        set(items().slice(0, -1));
      }
    });
    entry.addEventListener('blur', commit);
    chipFields[f.name] = draw;
    return h('div', { class: 'ed-field ed-field--chips' }, h('label', { for: id, text: f.label }), hidden, box, f.hint ? h('small', { text: f.hint }) : null);
  }

  const groups = {};
  for (const [key, title] of GROUPS) {
    groups[key] = h('div', { class: 'ed-group__grid' });
    form.append(h('section', { class: `ed-group ed-group--${key}` }, h('h3', { text: title }), groups[key]));
  }

  for (const f of FIELDS) {
    const id = `ed-f-${f.name}`;
    const into = groups[f.group];
    if (f.kind === 'chips') {
      into.append(chipField(f, id));
      continue;
    }
    const input =
      f.kind === 'textarea'
        ? h('textarea', { id, name: f.name, rows: '3' })
        : h('input', {
            id,
            name: f.name,
            type: f.type || 'text',
            step: f.type === 'datetime-local' ? '1' : undefined,
            role: f.type === 'checkbox' ? 'switch' : undefined,
          });
    const hint = f.hint ? h('small', { text: f.hint }) : null;
    into.append(
      f.type === 'checkbox'
        ? h('label', { class: 'ed-field ed-field--switch' }, input, h('span', { class: 'ed-switch', 'aria-hidden': 'true' }), h('span', { text: f.label }), hint)
        : h('div', { class: 'ed-field' }, h('label', { for: id, text: f.label }), input, hint),
    );
    if (f.name === 'end_at') into.append(flight);
  }

  root.replaceChildren(
    h(
      'div',
      { class: 'ed-app' },
      h('header', { class: 'ed-header' }, h('h1', { text: 'Static House Ads' }), dirty),
      board,
      h(
        'main',
        { class: 'ed-sheet' },
        banner,
        empty,
        h(
          'div',
          { class: 'ed-sheet__body' },
          h('section', { class: 'ed-edit' }, form),
          h(
            'aside',
            { class: 'ed-side' },
            h('h2', { text: 'Preview' }),
            h(
              'div',
              { class: 'ed-sketch' },
              h('div', { class: 'ed-sketch__page', 'aria-hidden': 'true' }, ...['t', 'l', 'm', 'l', 's', 'l', 'm'].map((k) => h('span', { class: `ed-bar ed-bar--${k}` }))),
              h('div', { class: 'ed-sketch__slot' }, h('span', { class: 'ed-pin', 'aria-hidden': 'true' }), preview),
            ),
            h('div', { class: 'ed-problems' }, h('h2', { text: 'Problems' }), errors, ok),
          ),
        ),
      ),
      h('div', { class: 'ed-dock' }, copy, del, saveHint, save),
    ),
  );

  const snapshot = () => JSON.stringify(state.creatives);
  const allErrors = () => groupErrors({ ...state.manifest, creatives: state.creatives });

  function readForm() {
    const values = {};
    for (const f of FIELDS) {
      const el = form.elements.namedItem(f.name);
      values[f.name] = f.type === 'checkbox' ? el.checked : el.value;
    }
    return values;
  }

  function fillForm() {
    const c = state.creatives[state.selected];
    form.hidden = !c;
    empty.hidden = state.creatives.length > 0;
    if (!c) return;
    const values = toForm(c);
    for (const f of FIELDS) {
      const el = form.elements.namedItem(f.name);
      if (f.type === 'checkbox') {
        el.checked = values[f.name];
        continue;
      }
      if (f.type === 'datetime-local') {
        // A date picker blanks a value it cannot read, which would drop the
        // date on the next edit. Show such a value as text so it survives.
        const raw = values[f.name];
        el.type = raw && Number.isNaN(Date.parse(raw)) ? 'text' : 'datetime-local';
      }
      if (f.type === 'number') {
        // Same for a number box: anything but a real number shows as text.
        el.type = c[f.name] === undefined || typeof c[f.name] === 'number' ? 'number' : 'text';
      }
      el.value = values[f.name];
      if (chipFields[f.name]) chipFields[f.name]();
    }
  }

  function tileTitle(t, slot) {
    const parts = [];
    if (t.errors) parts.push(`${t.errors} problem${t.errors > 1 ? 's' : ''}; not shown until fixed.`);
    else if (t.share > 0) parts.push(`Gets ${Math.round(t.share * 100)}% of ${slot} today.`);
    else if (t.fallback) parts.push('Fallback: shows only when no higher-tier card can.');
    else parts.push(t.status === 'scheduled' ? 'Scheduled: not started yet.' : t.status === 'expired' ? 'Expired.' : 'Not shown.');
    if (t.limited) parts.push('Shows only on pages that match its sites or tags.');
    return parts.join(' ');
  }

  function renderTile(t, slot) {
    const cls = ['ed-item', `ed-item--${t.status}`];
    if (t.index === state.selected) cls.push('is-selected');
    if (t.sponsored) cls.push('ed-item--sponsored');
    if (t.fallback) cls.push('ed-item--fallback');
    if (t.limited) cls.push('ed-item--limited');
    if (t.invalid) cls.push('ed-item--invalid');
    const tile = h(
      'button',
      {
        type: 'button',
        class: cls.join(' '),
        title: tileTitle(t, slot ?? 'no slot'),
        'data-index': String(t.index),
        'aria-current': t.index === state.selected ? 'true' : undefined,
        onclick: () => select(t.index),
      },
      h('span', { class: 'ed-item__title', text: t.title }),
      h('span', { class: 'ed-item__id', text: t.id || '(no id)' }),
      h('span', { class: `ed-status ed-status--${t.status}`, text: t.status }),
      t.errors ? h('span', { class: 'ed-item__errors', text: String(t.errors) }) : null,
    );
    // Set through the CSSOM: the page CSP blocks inline style attributes.
    if (t.share > 0) tile.style.flexGrow = String(Math.round(t.share * 10000) / 100);
    return tile;
  }

  // Redrawing the board replaces its buttons. If one had focus, put focus on
  // the tile for the same card (in the same lane when it is still there), or
  // on the selected card's tile after Add.
  function renderBoard(errs) {
    const focused = board.contains(document.activeElement) ? document.activeElement : null;
    const lane = focused?.closest('.ed-lane')?.dataset.slot;
    const index = focused?.dataset.index ?? String(state.selected);
    drawBoard(errs);
    if (!focused) return;
    const tiles = [...board.querySelectorAll(`.ed-item[data-index="${index}"]`)];
    const target = tiles.find((t) => t.closest('.ed-lane').dataset.slot === lane) || tiles[0] || board.querySelector('.ed-add');
    target?.focus();
  }

  function drawBoard(errs) {
    const addTile = (large) =>
      h('button', {
        type: 'button',
        class: large ? 'ed-add ed-add--large' : 'ed-add',
        text: large ? '+ Add your first card' : '+ Add card',
        onclick: () => doAdd(),
      });
    const data = lanes(state.creatives, { now: now(), errorsByIndex: errs.byIndex });
    if (!data.length) return board.replaceChildren(addTile(true));
    board.replaceChildren(
      ...data.map(({ slot, tiles }, i) => {
        const track = [];
        let notched = false;
        for (const t of tiles) {
          if (t.fallback && !notched) {
            notched = true;
            track.push(h('span', { class: 'ed-lane__notch', text: 'fallback' }));
          }
          track.push(renderTile(t, slot));
        }
        if (i === 0) track.push(addTile(false));
        return h('div', { class: 'ed-lane', 'data-slot': slot ?? '' }, h('span', { class: 'ed-lane__name', text: slot ?? '(no slot)' }), ...track);
      }),
    );
  }

  function renderPreview(errs) {
    const c = state.creatives[state.selected];
    if (!c) return preview.replaceChildren();
    if ((errs.byIndex[state.selected] || []).length) {
      return preview.replaceChildren(h('p', { text: 'Fix the errors to see a preview.' }));
    }
    try {
      const [card] = validateManifest({ version: 1, creatives: [c] });
      preview.replaceChildren(renderCard(card, { host: 'preview.localhost', base: previewBase() }));
    } catch (e) {
      preview.replaceChildren(h('p', { text: `No preview: ${e.message}` }));
    }
  }

  function refresh() {
    const errs = allErrors();
    renderBoard(errs);
    const sel = state.creatives[state.selected];
    flight.textContent = sel ? flightText(sel, now(), { timeZone }) : '';
    errors.replaceChildren(
      ...[...errs.general, ...(errs.byIndex[state.selected] || [])].map((m) => h('li', { text: m })),
    );
    renderPreview(errs);
    const hasErrors = errs.general.length > 0 || Object.keys(errs.byIndex).length > 0;
    save.disabled = hasErrors || state.saving;
    save.title = hasErrors ? 'Fix every error before saving' : '';
    saveHint.hidden = !hasErrors;
    ok.hidden = errors.childElementCount > 0 || state.selected < 0;
    dirty.hidden = snapshot() === state.saved;
    del.textContent = state.confirmDelete ? 'Click again to delete' : 'Delete card';
    del.classList.toggle('is-armed', state.confirmDelete);
  }

  function select(i) {
    state.selected = i;
    state.touched = new Set();
    state.confirmDelete = false;
    fillForm();
    refresh();
  }

  // Only fields the user edits are read back from the form.
  function onEdit(e) {
    const i = state.selected;
    if (i < 0) return;
    if (e?.target?.name) state.touched.add(e.target.name);
    const next = fromForm(readForm(), state.creatives[i], state.touched);
    // A change event after the input events, or a blur, often changes
    // nothing. Redrawing then would replace the tile under the mouse and
    // lose the click.
    if (JSON.stringify(next) === JSON.stringify(state.creatives[i]) && !state.confirmDelete) return;
    if (banner.dataset.tone === 'ok') say('');
    state.creatives[i] = next;
    state.confirmDelete = false;
    refresh();
  }

  const ids = () => new Set(state.creatives.map((c) => c.id));

  function doAdd() {
    state.creatives.push(newCreative(ids()));
    select(state.creatives.length - 1);
  }

  function doCopy() {
    const c = state.creatives[state.selected];
    if (!c) return;
    state.creatives.splice(state.selected + 1, 0, copyCreative(c, ids()));
    select(state.selected + 1);
  }

  function doDelete() {
    if (state.selected < 0) return;
    if (!state.confirmDelete) {
      state.confirmDelete = true;
      return refresh();
    }
    state.creatives.splice(state.selected, 1);
    select(Math.min(state.selected, state.creatives.length - 1));
  }

  // tone: '' (plain), 'ok' (green toast) or 'error' (coral banner).
  function say(text, tone = '', conflict = false) {
    message.textContent = text;
    banner.dataset.tone = tone;
    reload.hidden = !conflict;
  }

  async function doSave() {
    state.saving = true;
    refresh();
    // Snapshot what is sent: edits typed while the request runs stay unsaved.
    const sent = snapshot();
    const body = JSON.stringify({ ...state.manifest, creatives: state.creatives });
    try {
      const res = await fetch('/api/cards', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': state.etag },
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        state.saved = sent;
        state.etag = res.headers.get('etag') || state.etag;
        say(`Saved ${data.creatives} cards to the manifest. Commit and push it to publish.`, 'ok');
      } else {
        const why = (data.errors || [res.statusText]).join('; ');
        if (res.status === 409) {
          say(`Not saved: ${why}. Reload the page to load the new file; your edits here will be lost, so copy anything you need first.`, 'error', true);
        } else {
          say(`Not saved: ${why}`, 'error');
        }
      }
    } catch (e) {
      say(`Not saved: ${e.message}`, 'error');
    } finally {
      state.saving = false;
      refresh();
    }
  }

  try {
    const res = await fetch('/api/cards');
    const data = await res.json();
    if (!res.ok) throw new Error((data.errors || [res.statusText]).join('; '));
    state.manifest = data;
    state.etag = res.headers.get('etag') || '';
    state.creatives = Array.isArray(data.creatives) ? data.creatives : [];
    state.saved = snapshot();
    select(state.creatives.length ? 0 : -1);
  } catch (e) {
    say(`Could not load the manifest: ${e.message}`, 'error');
    form.hidden = true;
  }

  return { isDirty: () => snapshot() !== state.saved };
}

const el = typeof document !== 'undefined' && document.getElementById('app');
if (el) {
  mount(el).then((editor) => {
    window.addEventListener('beforeunload', (e) => {
      if (editor.isDirty()) e.preventDefault();
    });
  });
}
