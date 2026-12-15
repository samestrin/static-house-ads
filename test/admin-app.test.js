// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount } from '../admin/app.js';

const NOW = Date.parse('2027-01-15T00:00:00Z');
const A = { id: 'house-a', slots: ['sidebar'], url: 'https://a.example/', title: 'Site A', body: 'About A' };
const B = { id: 'old-promo', slots: ['sidebar'], url: 'https://b.example/', title: 'Old', end_at: '2027-01-01T00:00:00Z' };

function fakeServer(manifest = { version: 1, creatives: [A, B] }, { saveStatus = 200, saveBody } = {}) {
  const calls = [];
  const fetch = vi.fn(async (url, opts = {}) => {
    calls.push({ url, ...opts });
    if (!opts.method || opts.method === 'GET') {
      return new Response(JSON.stringify(manifest), { status: 200 });
    }
    return new Response(JSON.stringify(saveBody ?? { ok: true, creatives: JSON.parse(opts.body).creatives.length }), {
      status: saveStatus,
    });
  });
  return { fetch, calls };
}

let root;
const $ = (sel) => root.querySelector(sel);
const $$ = (sel) => [...root.querySelectorAll(sel)];

function type(name, value) {
  const input = $(`[name="${name}"]`);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById('root');
});

describe('editor', () => {
  it('lists every card with its title and status', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    const items = $$('.ed-item');
    expect(items.map((i) => i.querySelector('.ed-item__id').textContent)).toEqual(['house-a', 'old-promo']);
    expect(items.map((i) => i.querySelector('.ed-status').textContent)).toEqual(['live', 'expired']);
  });

  it('opens the first card in the form', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    expect($('[name="id"]').value).toBe('house-a');
    expect($('[name="slots"]').value).toBe('sidebar');
  });

  it('updates the preview as you type, with the real card markup', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    expect($('.ed-preview .shp-card__title').textContent).toBe('Site A');
    type('title', 'Site A, renamed');
    expect($('.ed-preview .shp-card__title').textContent).toBe('Site A, renamed');
    expect($('.ed-item.is-selected .ed-item__title').textContent).toBe('Site A, renamed');
  });

  it('renders typed markup as text, never as HTML', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    type('title', '<img src=x onerror=alert(1)>');
    expect(root.querySelectorAll('img')).toHaveLength(0);
    expect($('.ed-item.is-selected .ed-item__title').textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('shows errors as you type and blocks Save while there are any', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    type('url', 'http://a.example/');
    expect($('.ed-errors').textContent).toMatch(/url: must be an https URL/);
    expect($('.ed-item.is-selected .ed-item__errors').textContent).toBe('1');
    expect($('.ed-preview').textContent).toMatch(/Fix the errors/);
    expect($('.ed-save').disabled).toBe(true);
    type('url', 'https://a.example/');
    expect($('.ed-errors').textContent).toBe('');
    expect($('.ed-save').disabled).toBe(false);
  });

  it('saves the whole manifest with only the fields you filled', async () => {
    const server = fakeServer();
    await mount(root, { fetch: server.fetch, now: () => NOW });
    type('weight', '3');
    $('.ed-save').click();
    await vi.waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = server.calls.find((c) => c.method === 'PUT');
    expect(put.url).toBe('/api/cards');
    expect(put.headers['content-type']).toBe('application/json');
    const sent = JSON.parse(put.body);
    expect(sent.creatives[0]).toEqual({ ...A, weight: 3 });
    expect(sent.creatives[1]).toEqual(B);
    await vi.waitFor(() => expect($('.ed-message').textContent).toMatch(/Saved 2 cards/));
  });

  it('marks unsaved changes and clears the mark after a save', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    expect($('.ed-dirty').hidden).toBe(true);
    type('title', 'Changed');
    expect($('.ed-dirty').hidden).toBe(false);
    $('.ed-save').click();
    await vi.waitFor(() => expect($('.ed-dirty').hidden).toBe(true));
  });

  it('keeps edits typed during a save marked as unsaved', async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const fetch = vi.fn(async (url, opts = {}) => {
      if (!opts.method) return new Response(JSON.stringify({ version: 1, creatives: [A] }));
      await gate;
      return new Response(JSON.stringify({ ok: true, creatives: 1 }));
    });
    await mount(root, { fetch, now: () => NOW });
    type('title', 'First');
    $('.ed-save').click();
    type('title', 'Typed while saving');
    release();
    await vi.waitFor(() => expect($('.ed-message').textContent).toMatch(/Saved/));
    expect(JSON.parse(fetch.mock.calls[1][1].body).creatives[0].title).toBe('First');
    expect($('.ed-dirty').hidden).toBe(false);
  });

  it('sends the ETag it loaded with, then the one each save returns', async () => {
    const puts = [];
    const fetch = vi.fn(async (url, opts = {}) => {
      if (!opts.method) return new Response(JSON.stringify({ version: 1, creatives: [A] }), { headers: { etag: '"v1"' } });
      puts.push(opts.headers['if-match']);
      return new Response(JSON.stringify({ ok: true, creatives: 1 }), { headers: { etag: `"v${puts.length + 1}"` } });
    });
    await mount(root, { fetch, now: () => NOW });
    type('title', 'One');
    $('.ed-save').click();
    await vi.waitFor(() => expect(puts).toHaveLength(1));
    await vi.waitFor(() => expect($('.ed-save').disabled).toBe(false));
    type('title', 'Two');
    $('.ed-save').click();
    await vi.waitFor(() => expect(puts).toEqual(['"v1"', '"v2"']));
  });

  it('explains a save refused because the file changed on disk', async () => {
    const server = fakeServer(undefined, {
      saveStatus: 409,
      saveBody: { errors: ['the manifest changed on disk since the editor loaded it'] },
    });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    type('title', 'Changed');
    $('.ed-save').click();
    await vi.waitFor(() => expect($('.ed-message').textContent).toMatch(/changed on disk.*Reload/));
    expect($('.ed-dirty').hidden).toBe(false);
  });

  it('shows the server errors when a save is refused', async () => {
    const server = fakeServer(undefined, { saveStatus: 422, saveBody: { errors: ['creatives[0].url: must be an https URL'] } });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    type('title', 'Changed');
    $('.ed-save').click();
    await vi.waitFor(() => expect($('.ed-message').textContent).toMatch(/Not saved.*must be an https URL/));
    expect($('.ed-dirty').hidden).toBe(false);
  });

  it('adds a new card with a unique id and selects it', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    $('.ed-add').click();
    expect($$('.ed-item')).toHaveLength(3);
    expect($('[name="id"]').value).toBe('new-card');
    expect($('.ed-item.is-selected .ed-item__id').textContent).toBe('new-card');
  });

  it('copies the selected card under a new id', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    $('.ed-copy').click();
    expect($$('.ed-item')).toHaveLength(3);
    expect($('[name="id"]').value).toBe('house-a-copy');
    expect($('[name="title"]').value).toBe('Site A');
  });

  it('deletes only after a second click', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    $('.ed-delete').click();
    expect($$('.ed-item')).toHaveLength(2);
    expect($('.ed-delete').textContent).toMatch(/again/);
    $('.ed-delete').click();
    expect($$('.ed-item').map((i) => i.querySelector('.ed-item__id').textContent)).toEqual(['old-promo']);
    expect($('[name="id"]').value).toBe('old-promo');
  });

  it('resets the delete confirmation when another card is selected', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    $('.ed-delete').click();
    $$('.ed-item')[1].click();
    $('.ed-delete').click();
    expect($$('.ed-item')).toHaveLength(2);
  });

  it('selects a card from the list', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    $$('.ed-item')[1].click();
    expect($('[name="id"]').value).toBe('old-promo');
  });

  it('shows an empty state when there are no cards', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [] }).fetch, now: () => NOW });
    expect($('.ed-form').hidden).toBe(true);
    expect($('.ed-empty').hidden).toBe(false);
    $('.ed-add').click();
    expect($('.ed-form').hidden).toBe(false);
  });

  it('shows a load error instead of a blank page', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ errors: ['cards.json is not valid JSON'] }), { status: 500 }));
    await mount(root, { fetch, now: () => NOW });
    expect($('.ed-message').textContent).toMatch(/Could not load.*not valid JSON/);
  });

  it('tracks the sponsored checkbox', async () => {
    const server = fakeServer();
    await mount(root, { fetch: server.fetch, now: () => NOW });
    const box = $('[name="sponsored"]');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect($('.ed-preview .shp-card__label').textContent).toBe('Sponsored');
  });

  it('keeps a date the browser cannot read, in a text box, and keeps reporting it', async () => {
    const server = fakeServer({ version: 1, creatives: [{ ...A, end_at: 'soon' }] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    const end = $('[name="end_at"]');
    expect(end.type).toBe('text');
    expect(end.value).toBe('soon');
    type('title', 'Changed');
    expect($('.ed-errors').textContent).toMatch(/end_at: /);
    expect($('.ed-save').disabled).toBe(true);
  });

  it('switches the date box back to a date picker for a readable date', async () => {
    const server = fakeServer({ version: 1, creatives: [{ ...A, end_at: 'soon' }, B] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    $$('.ed-item')[1].click();
    expect($('[name="end_at"]').type).toBe('datetime-local');
  });

  it('keeps a tier or weight the browser cannot read, in a text box, and keeps reporting it', async () => {
    const server = fakeServer({ version: 1, creatives: [{ ...A, weight: 'lots' }, B] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    const weight = $('[name="weight"]');
    expect(weight.type).toBe('text');
    expect(weight.value).toBe('lots');
    type('title', 'Changed');
    expect($('.ed-errors').textContent).toMatch(/weight: /);
    $$('.ed-item')[1].click();
    expect($('[name="weight"]').type).toBe('number');
  });

  it('shows a tier the number box would misread (0x10, +2) as text, and saves it unchanged', async () => {
    const server = fakeServer({ version: 1, creatives: [{ ...A, tier: '0x10', weight: '+2' }] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    expect($('[name="tier"]').type).toBe('text');
    expect($('[name="weight"]').type).toBe('text');
    type('title', 'Changed');
    expect($('.ed-errors').textContent).toMatch(/tier: /);
  });

  it('keeps a field the user did not touch even when the browser changed how it shows it', async () => {
    const server = fakeServer({ version: 1, creatives: [{ ...A, url: ' https://a.example/ ', tier: 1 }] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    expect($('[name="tier"]').type).toBe('number');
    // Simulate the browser's url sanitizing: the box shows the value without spaces.
    $('[name="url"]').value = 'https://a.example/';
    type('title', 'Changed');
    $('.ed-save').click();
    await vi.waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    const sent = JSON.parse(server.calls.find((c) => c.method === 'PUT').body);
    expect(sent.creatives[0]).toEqual({ ...A, url: ' https://a.example/ ', tier: 1, title: 'Changed' });
  });
});

describe('board', () => {
  const S = { id: 'sponsor', slots: ['inline'], url: 'https://s.example/', title: 'Sponsor', tier: 1, sponsored: true, tags: ['go'] };
  const C = { id: 'house-c', slots: ['sidebar', 'inline'], url: 'https://c.example/', title: 'Site C', weight: 3 };
  const lane = (slot) => $$('.ed-lane').find((l) => l.querySelector('.ed-lane__name').textContent === slot);

  it('shows one lane per slot, and a card in two slots in both lanes', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A, B, S, C] }).fetch, now: () => NOW });
    expect($$('.ed-lane__name').map((n) => n.textContent)).toEqual(['sidebar', 'inline']);
    const ids = (slot) => [...lane(slot).querySelectorAll('.ed-item__id')].map((n) => n.textContent);
    expect(ids('sidebar')).toEqual(['house-a', 'house-c', 'old-promo']);
    expect(ids('inline')).toEqual(['sponsor', 'house-c']);
  });

  it('sizes tiles by share, marks fallback, limited, sponsored and expired tiles', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A, B, S, C] }).fetch, now: () => NOW });
    const tiles = [...lane('sidebar').querySelectorAll('.ed-item')];
    expect(tiles.map((t) => t.style.flexGrow)).toEqual(['25', '75', '']);
    expect(tiles[2].classList.contains('ed-item--expired')).toBe(true);
    const inline = [...lane('inline').querySelectorAll('.ed-item')];
    expect(inline[0].classList.contains('ed-item--sponsored')).toBe(true);
    expect(inline[0].title).toMatch(/100% of inline/);
    expect(inline[0].title).toMatch(/only on pages/i);
    expect(inline[1].classList.contains('ed-item--fallback')).toBe(true);
    expect(inline[1].title).toMatch(/fallback/i);
    expect(lane('inline').querySelector('.ed-lane__notch')).not.toBeNull();
  });

  it('selects the card from either of its tiles, with a button or the keyboard', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A, B, S, C] }).fetch, now: () => NOW });
    const inlineC = [...lane('inline').querySelectorAll('.ed-item')][1];
    expect(inlineC.tagName).toBe('BUTTON');
    inlineC.click();
    expect($('[name="id"]').value).toBe('house-c');
    expect($$('.ed-item.is-selected')).toHaveLength(2);
    [...lane('sidebar').querySelectorAll('.ed-item')][0].click();
    expect($('[name="id"]').value).toBe('house-a');
  });

  it('ends the first lane with one Add card tile, and shows a large one when empty', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A, S] }).fetch, now: () => NOW });
    expect($$('.ed-add')).toHaveLength(1);
    expect(lane('sidebar').lastElementChild.classList.contains('ed-add')).toBe(true);
    document.body.innerHTML = '<div id="root"></div>';
    root = document.getElementById('root');
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [] }).fetch, now: () => NOW });
    expect($$('.ed-add')).toHaveLength(1);
    expect($('.ed-add').classList.contains('ed-add--large')).toBe(true);
    expect($('.ed-add').textContent).toMatch(/first card/);
  });

  it('updates the board as a card is edited', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A, C] }).fetch, now: () => NOW });
    type('weight', '3');
    const tiles = [...lane('sidebar').querySelectorAll('.ed-item')];
    expect(tiles.map((t) => t.style.flexGrow)).toEqual(['50', '50']);
  });
});

describe('chips', () => {
  const T = { ...A, slots: ['sidebar'], tags: ['go'], include_sites: ['x.dev'] };
  const I = { id: 'inl', slots: ['inline'], url: 'https://i.example/', title: 'I' };
  const chips = (name) => [...$(`[data-chips="${name}"]`).querySelectorAll('.ed-chip__text')].map((n) => n.textContent);
  const entry = (name) => $(`[data-chips="${name}"] .ed-chips__input`);
  const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const typeEntry = (name, v) => {
    const el = entry(name);
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return el;
  };
  const saved = async (server) => {
    $('.ed-save').click();
    await vi.waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    return JSON.parse(server.calls.find((c) => c.method === 'PUT').body).creatives;
  };

  it('shows list values as chips, with the hidden field holding the same list', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [T, I] }).fetch, now: () => NOW });
    expect(chips('tags')).toEqual(['go']);
    expect(chips('include_sites')).toEqual(['x.dev']);
    expect(chips('exclude_sites')).toEqual([]);
    expect($('[name="tags"]').type).toBe('hidden');
  });

  it('adds a chip on Enter or comma, splits a pasted list, and saves it', async () => {
    const server = fakeServer({ version: 1, creatives: [T, I] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    key(typeEntry('tags', 'rust'), 'Enter');
    typeEntry('tags', 'a, b,');
    expect(chips('tags')).toEqual(['go', 'rust', 'a', 'b']);
    expect(entry('tags').value).toBe('');
    typeEntry('tags', 'go,');
    expect(chips('tags')).toEqual(['go', 'rust', 'a', 'b']);
    expect((await saved(server))[0].tags).toEqual(['go', 'rust', 'a', 'b']);
  });

  it('keeps focus in the text box while chips are added, so typing can go on', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [T, I] }).fetch, now: () => NOW });
    const el = entry('tags');
    el.focus();
    typeEntry('tags', 'a,');
    key(typeEntry('tags', 'b'), 'Enter');
    expect(chips('tags')).toEqual(['go', 'a', 'b']);
    expect(document.activeElement).toBe(el);
    expect(entry('tags')).toBe(el);
  });

  it('adds typed text when the box loses focus, so it is not lost on Save', async () => {
    const server = fakeServer({ version: 1, creatives: [T, I] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    typeEntry('exclude_sites', 'y.dev').dispatchEvent(new Event('blur'));
    expect(chips('exclude_sites')).toEqual(['y.dev']);
    expect((await saved(server))[0].exclude_sites).toEqual(['y.dev']);
  });

  it('takes a chip away with its button, and the last chip with Backspace in an empty box', async () => {
    const server = fakeServer({ version: 1, creatives: [{ ...T, tags: ['a', 'b', 'c'] }, I] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    $('[data-chips="tags"] .ed-chip__x[data-value="a"]').click();
    expect(chips('tags')).toEqual(['b', 'c']);
    key(entry('tags'), 'Backspace');
    expect(chips('tags')).toEqual(['b']);
    expect((await saved(server))[0].tags).toEqual(['b']);
  });

  it('shows every slot name in use as a toggle, pressed for this card, and adds a slot by toggling', async () => {
    const server = fakeServer({ version: 1, creatives: [T, I] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    const toggles = $$('[data-chips="slots"] .ed-slot');
    expect(toggles.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['sidebar', 'true'],
      ['inline', 'false'],
    ]);
    toggles[1].click();
    expect($$('[data-chips="slots"] .ed-slot').map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    key(typeEntry('slots', 'footer'), 'Enter');
    expect($$('[data-chips="slots"] .ed-slot').map((b) => b.textContent)).toEqual(['sidebar', 'inline', 'footer']);
    expect((await saved(server))[0].slots).toEqual(['sidebar', 'inline', 'footer']);
  });

  it('shows the chips of the newly selected card', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [T, I] }).fetch, now: () => NOW });
    $$('.ed-item').find((t) => t.querySelector('.ed-item__id').textContent === 'inl').click();
    expect(chips('tags')).toEqual([]);
    expect($$('[data-chips="slots"] .ed-slot[aria-pressed="true"]').map((b) => b.textContent)).toEqual(['inline']);
  });

  it('keeps an untouched list exactly as in the file', async () => {
    const odd = { ...T, tags: ['Go', 'go'] };
    const server = fakeServer({ version: 1, creatives: [odd, I] });
    await mount(root, { fetch: server.fetch, now: () => NOW });
    type('title', 'Changed');
    expect((await saved(server))[0].tags).toEqual(['Go', 'go']);
  });
});

describe('runs sentence and sponsored switch', () => {
  it('shows when the selected card runs and updates it as dates change', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW, timeZone: 'UTC' });
    expect($('.ed-flight').textContent).toBe('Always on - live');
    $$('.ed-item')[1].click();
    expect($('.ed-flight').textContent).toBe('Runs until Jan 1, 2027, 12:00 AM UTC - expired');
    type('end_at', '');
    expect($('.ed-flight').textContent).toBe('Always on - live');
  });

  it('says so when the file has a date the editor cannot read', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [{ ...A, end_at: 'soon' }] }).fetch, now: () => NOW });
    expect($('.ed-flight').textContent).toBe('End date is not readable');
  });

  it('shows Sponsored as a switch on the same checkbox', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    const box = $('[name="sponsored"]');
    expect(box.type).toBe('checkbox');
    expect(box.getAttribute('role')).toBe('switch');
  });
});

describe('layout', () => {
  it('is titled Static House Ads and groups the form', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    expect($('h1').textContent).toBe('Static House Ads');
    expect($$('.ed-group h3').map((n) => n.textContent)).toEqual(['Where it shows', 'When it runs', 'Priority', 'What it says']);
    expect($('.ed-group--where [name="slots"]')).not.toBeNull();
    expect($('.ed-group--when .ed-flight')).not.toBeNull();
  });

  it('shows No problems, or the problems and a hint on the disabled Save', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    expect($('.ed-ok').hidden).toBe(false);
    expect($('.ed-save-hint').hidden).toBe(true);
    type('url', 'http://a.example/');
    expect($('.ed-ok').hidden).toBe(true);
    expect($('.ed-save-hint').hidden).toBe(false);
    expect($('.ed-save').disabled).toBe(true);
  });

  it('shows a saved toast, and a conflict banner with a Reload button', async () => {
    const ok = fakeServer();
    await mount(root, { fetch: ok.fetch, now: () => NOW });
    type('title', 'X');
    $('.ed-save').click();
    await vi.waitFor(() => expect($('.ed-banner').dataset.tone).toBe('ok'));
    expect($('.ed-reload').hidden).toBe(true);

    document.body.innerHTML = '<div id="root"></div>';
    root = document.getElementById('root');
    const conflict = fakeServer(undefined, { saveStatus: 409, saveBody: { errors: ['cards.json changed on disk'] } });
    await mount(root, { fetch: conflict.fetch, now: () => NOW });
    type('title', 'Y');
    $('.ed-save').click();
    await vi.waitFor(() => expect($('.ed-banner').dataset.tone).toBe('error'));
    expect($('.ed-reload').hidden).toBe(false);
  });

  it('hides the saved toast once the user edits again', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    type('title', 'X');
    $('.ed-save').click();
    await vi.waitFor(() => expect($('.ed-banner').dataset.tone).toBe('ok'));
    type('title', 'XY');
    expect($('.ed-message').textContent).toBe('');
  });

  it('asks a second time before delete, with an armed style', async () => {
    await mount(root, { fetch: fakeServer().fetch, now: () => NOW });
    $('.ed-delete').click();
    expect($('.ed-delete').classList.contains('is-armed')).toBe(true);
    expect($('.ed-delete').textContent).toBe('Click again to delete');
  });
});

describe('focus and stable controls', () => {
  const S2 = { id: 'two', slots: ['sidebar', 'inline'], url: 'https://t.example/', title: 'Two', tags: ['a', 'b'] };

  it('keeps focus on the picked tile, in the same lane, after the board redraws', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A, S2] }).fetch, now: () => NOW });
    const inlineTile = $$('.ed-lane')[1].querySelector('.ed-item');
    inlineTile.focus();
    inlineTile.click();
    const active = document.activeElement;
    expect(active.classList.contains('ed-item')).toBe(true);
    expect(active.querySelector('.ed-item__id').textContent).toBe('two');
    expect(active.closest('.ed-lane')).toBe($$('.ed-lane')[1]);
    expect(active.getAttribute('aria-current')).toBe('true');
  });

  it('moves focus to the new card after Add card', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A] }).fetch, now: () => NOW });
    const add = $('.ed-add');
    add.focus();
    add.click();
    expect(document.activeElement.classList.contains('is-selected')).toBe(true);
    expect(document.activeElement.querySelector('.ed-item__id').textContent).toBe('new-card');
  });

  it('keeps focus on a slot toggle, and moves it to the text box after a chip is taken away', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [S2, A] }).fetch, now: () => NOW });
    const toggle = $$('[data-chips="slots"] .ed-slot')[1];
    toggle.focus();
    toggle.click();
    expect(document.activeElement.classList.contains('ed-slot')).toBe(true);
    expect(document.activeElement.textContent).toBe('inline');
    expect(document.activeElement.getAttribute('aria-pressed')).toBe('false');
    const x = $('[data-chips="tags"] .ed-chip__x[data-value="a"]');
    x.focus();
    x.click();
    expect(document.activeElement).toBe($('[data-chips="tags"] .ed-chips__input'));
  });

  it('does not redraw the board for an event that changes nothing, so a click on a tile is not lost', async () => {
    await mount(root, { fetch: fakeServer({ version: 1, creatives: [A, S2] }).fetch, now: () => NOW });
    type('title', 'Changed');
    const tile = $$('.ed-item')[1];
    $('[name="title"]').dispatchEvent(new Event('change', { bubbles: true }));
    expect($$('.ed-item')[1]).toBe(tile);
  });
});

