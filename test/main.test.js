// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { run } from '../src/main.js';

const BASE = 'https://promo.example.net/p.js';
const NOW = Date.parse('2027-01-15T00:00:00Z');

function creative(overrides = {}) {
  return {
    id: 'c1',
    tier: 2,
    weight: 1,
    slots: ['sidebar'],
    include_sites: [],
    exclude_sites: [],
    tags: [],
    start_at: null,
    end_at: null,
    url: 'https://site-b.dev/',
    title: 'Site B',
    body: '',
    cta: '',
    image: null,
    image_alt: '',
    sponsored: false,
    ...overrides,
  };
}

const opts = (creatives, extra = {}) => ({
  creatives,
  doc: document,
  host: 'site-a.dev',
  base: BASE,
  now: NOW,
  rng: () => 0,
  ...extra,
});

beforeEach(() => {
  window.plausible = vi.fn();
});
afterEach(() => {
  delete window.plausible;
});

describe('run', () => {
  it('fills each slot with a matching creative', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar"></div><div data-promo-slot="footer"></div>';
    run(opts([creative({ id: 's' }), creative({ id: 'f', slots: ['footer'] })]));
    const [side, foot] = document.querySelectorAll('[data-promo-slot]');
    expect(side.dataset.promoId).toBe('s');
    expect(foot.dataset.promoId).toBe('f');
    expect(side.querySelector('.shp-card__title').textContent).toBe('Site B');
  });

  it('never shows the same creative twice on one page', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar"></div><div data-promo-slot="sidebar"></div><div data-promo-slot="sidebar"></div>';
    run(opts([creative({ id: 'a' }), creative({ id: 'b' })]));
    const slots = [...document.querySelectorAll('[data-promo-slot]')];
    expect(slots.map((s) => s.dataset.promoId)).toEqual(['a', 'b', undefined]);
    expect(slots[2].hidden).toBe(true);
  });

  it('sends each slot on a page to a different site when it can', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar"></div><div data-promo-slot="inline"></div>';
    run(
      opts([
        creative({ id: 'b-small', url: 'https://site-b.dev/' }),
        creative({ id: 'b-big', slots: ['inline'], url: 'https://www.site-b.dev/x' }),
        creative({ id: 'b-blog', slots: ['inline'], url: 'https://blog.site-b.dev/' }),
        creative({ id: 'c-big', slots: ['inline'], url: 'https://site-c.dev/' }),
      ]),
    );
    const [side, inline] = document.querySelectorAll('[data-promo-slot]');
    expect(side.dataset.promoId).toBe('b-small');
    expect(inline.dataset.promoId).toBe('c-big');
  });

  it('falls back to a site already on the page rather than leave a slot empty', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar"></div><div data-promo-slot="inline"></div><div data-promo-slot="inline"></div>';
    run(
      opts([
        creative({ id: 'b-small' }),
        creative({ id: 'b-big', slots: ['inline'] }),
      ]),
    );
    const [side, one, two] = document.querySelectorAll('[data-promo-slot]');
    expect(side.dataset.promoId).toBe('b-small');
    expect(one.dataset.promoId).toBe('b-big');
    expect(two.hidden).toBe(true);
  });

  it('counts sites already on the page from an earlier run', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar" data-promo-done data-promo-id="b-small"></div><div data-promo-slot="inline"></div>';
    run(
      opts([
        creative({ id: 'b-small' }),
        creative({ id: 'b-big', slots: ['inline'] }),
        creative({ id: 'c-big', slots: ['inline'], url: 'https://site-c.dev/' }),
      ]),
    );
    expect(document.querySelectorAll('[data-promo-slot]')[1].dataset.promoId).toBe('c-big');
  });

  it('gives a later slot a lower-tier card when the top-tier card links to a taken site', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar"></div><div data-promo-slot="inline"></div>';
    run(
      opts([
        creative({ id: 'sponsor-a', tier: 1, slots: ['sidebar', 'inline'], url: 'https://x.dev/' }),
        creative({ id: 'sponsor-b', tier: 1, slots: ['inline'], url: 'https://x.dev/b' }),
        creative({ id: 'house', tier: 2, slots: ['inline'], url: 'https://y.dev/' }),
      ]),
    );
    const [side, inline] = document.querySelectorAll('[data-promo-slot]');
    expect(side.dataset.promoId).toBe('sponsor-a');
    expect(inline.dataset.promoId).toBe('house');
  });

  it('still uses a taken top-tier site when nothing else is live for the slot', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar"></div><div data-promo-slot="inline"></div>';
    run(
      opts([
        creative({ id: 'sponsor-a', tier: 1, url: 'https://x.dev/' }),
        creative({ id: 'sponsor-b', tier: 1, slots: ['inline'], url: 'https://x.dev/b' }),
      ]),
    );
    expect(document.querySelectorAll('[data-promo-slot]')[1].dataset.promoId).toBe('sponsor-b');
  });

  it('ignores earlier cards with unknown ids or bad urls and still fills the slot', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar" data-promo-done data-promo-id="gone"></div>' +
      '<div data-promo-slot="sidebar" data-promo-done data-promo-id="bad"></div>' +
      '<div data-promo-slot="inline"></div>';
    run(
      opts([
        creative({ id: 'bad', url: 'not a url' }),
        creative({ id: 'c-big', slots: ['inline'], url: 'https://site-c.dev/' }),
      ]),
    );
    expect(document.querySelectorAll('[data-promo-slot]')[2].dataset.promoId).toBe('c-big');
  });

  it('collapses a slot with no match and leaves the page alone', () => {
    document.body.innerHTML = '<p id="x">content</p><div data-promo-slot="inline"></div>';
    run(opts([creative()]));
    expect(document.querySelector('[data-promo-slot]').hidden).toBe(true);
    expect(document.getElementById('x').textContent).toBe('content');
  });

  it('reads page tags from data-tags, case-insensitive, comma or space separated', () => {
    document.body.innerHTML = '<div data-promo-slot="sidebar" data-tags="Cooking, DevTools"></div>';
    run(opts([creative({ id: 't', tags: ['devtools'] })]));
    expect(document.querySelector('[data-promo-slot]').dataset.promoId).toBe('t');
  });

  it('collapses the slot when a creative cannot render, and keeps going', () => {
    document.body.innerHTML =
      '<div data-promo-slot="sidebar"></div><div data-promo-slot="footer"></div>';
    run(
      opts([
        creative({ id: 'bad', image: 'javascript:alert(1)' }),
        creative({ id: 'ok', slots: ['footer'] }),
      ]),
    );
    const [side, foot] = document.querySelectorAll('[data-promo-slot]');
    expect(side.hidden).toBe(true);
    expect(foot.dataset.promoId).toBe('ok');
  });

  it('does not fill a slot twice when the script loads twice', () => {
    document.body.innerHTML = '<div data-promo-slot="sidebar"></div>';
    run(opts([creative({ id: 'a' }), creative({ id: 'b' })]));
    run(opts([creative({ id: 'a' }), creative({ id: 'b' })]));
    expect(document.querySelector('[data-promo-slot]').dataset.promoId).toBe('a');
  });

  it('sends promo_click with id, slot and site', () => {
    document.body.innerHTML = '<div data-promo-slot="sidebar"></div>';
    run(opts([creative({ id: 'a' })]));
    document.querySelector('a.shp-card').dispatchEvent(new MouseEvent('click'));
    expect(window.plausible).toHaveBeenCalledWith('promo_click', {
      props: { id: 'a', slot: 'sidebar', site: 'site-a.dev' },
    });
  });

  it('lets the page listen for promo:click on document', () => {
    document.body.innerHTML = '<div data-promo-slot="sidebar"></div>';
    run(opts([creative({ id: 'a' })]));
    const seen = vi.fn();
    document.addEventListener('promo:click', (e) => seen(e.detail));
    document.querySelector('a.shp-card').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(seen).toHaveBeenCalledWith({ id: 'a', slot: 'sidebar', site: 'site-a.dev' });
  });
});
