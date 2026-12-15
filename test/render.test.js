// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { withUtm, renderCard, fillSlot, collapseSlot } from '../src/render.js';

const BASE = 'https://promo.example.net/p.js';

function creative(overrides = {}) {
  return {
    id: 'house-b',
    url: 'https://site-b.dev/',
    title: 'Site B',
    body: 'The other thing I make.',
    cta: 'Take a look',
    image: null,
    image_alt: '',
    sponsored: false,
    ...overrides,
  };
}

describe('withUtm', () => {
  it('adds source, medium and campaign', () => {
    const u = new URL(withUtm('https://site-b.dev/', { source: 'site-a.dev', campaign: 'house-b' }));
    expect(u.searchParams.get('utm_source')).toBe('site-a.dev');
    expect(u.searchParams.get('utm_medium')).toBe('house');
    expect(u.searchParams.get('utm_campaign')).toBe('house-b');
  });
  it('keeps an existing query and hash', () => {
    const out = withUtm('https://site-b.dev/p?ref=1#top', { source: 's', campaign: 'c' });
    const u = new URL(out);
    expect(u.searchParams.get('ref')).toBe('1');
    expect(u.hash).toBe('#top');
  });
  it('never overwrites UTM values the creative already carries', () => {
    const out = withUtm('https://acme.example/?utm_source=partner&utm_campaign=q1', {
      source: 's',
      campaign: 'c',
    });
    const u = new URL(out);
    expect(u.searchParams.get('utm_source')).toBe('partner');
    expect(u.searchParams.get('utm_campaign')).toBe('q1');
    expect(u.searchParams.get('utm_medium')).toBe('house');
  });
});

describe('renderCard', () => {
  it('builds a link card with title, body and cta', () => {
    const a = renderCard(creative(), { host: 'site-a.dev', base: BASE });
    expect(a.tagName).toBe('A');
    expect(a.className).toBe('shp-card');
    expect(a.getAttribute('rel')).toBe('noopener');
    expect(new URL(a.href).searchParams.get('utm_campaign')).toBe('house-b');
    expect(a.querySelector('.shp-card__title').textContent).toBe('Site B');
    expect(a.querySelector('.shp-card__body').textContent).toBe('The other thing I make.');
    expect(a.querySelector('.shp-card__cta').textContent).toBe('Take a look');
    expect(a.querySelector('img')).toBeNull();
    expect(a.querySelector('.shp-card__label')).toBeNull();
  });
  it('leaves out body and cta when they are empty', () => {
    const a = renderCard(creative({ body: '', cta: '' }), { host: 'h', base: BASE });
    expect(a.querySelector('.shp-card__body')).toBeNull();
    expect(a.querySelector('.shp-card__cta')).toBeNull();
  });
  it('treats every text field as text, never as HTML', () => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    const a = renderCard(creative({ title: evil, body: evil, cta: evil, image_alt: evil, image: 'https://cdn.example/a.webp' }), {
      host: 'h',
      base: BASE,
    });
    expect(a.querySelector('.shp-card__title').textContent).toBe(evil);
    expect(a.querySelectorAll('img')).toHaveLength(1);
    expect(a.querySelector('img').alt).toBe(evil);
  });
  it('resolves a relative image against the script URL, not the host page', () => {
    const a = renderCard(creative({ image: 'assets/b.1a2b3c4d.webp', image_alt: 'B logo' }), {
      host: 'h',
      base: BASE,
    });
    const img = a.querySelector('img.shp-card__image');
    expect(img.src).toBe('https://promo.example.net/assets/b.1a2b3c4d.webp');
    expect(img.alt).toBe('B logo');
    expect(img.getAttribute('loading')).toBe('lazy');
  });
  it('marks sponsored creatives with rel=sponsored and a visible label', () => {
    const a = renderCard(creative({ sponsored: true }), { host: 'h', base: BASE });
    expect(a.getAttribute('rel')).toBe('sponsored noopener');
    expect(a.querySelector('.shp-card__label').textContent).toBe('Sponsored');
  });
  it('refuses a non-https link', () => {
    expect(() => renderCard(creative({ url: 'javascript:alert(1)' }), { host: 'h', base: BASE })).toThrow();
    expect(() => renderCard(creative({ url: 'http://site-b.dev/' }), { host: 'h', base: BASE })).toThrow();
  });
  it('refuses a plain http image from another origin', () => {
    expect(() =>
      renderCard(creative({ image: 'http://cdn.example/a.webp' }), { host: 'h', base: BASE }),
    ).toThrow();
  });
  it('allows an http image only on the same origin as an http script (local preview)', () => {
    const a = renderCard(creative({ image: 'assets/b.webp' }), { host: 'h', base: 'http://127.0.0.1:4400/' });
    expect(a.querySelector('img').src).toBe('http://127.0.0.1:4400/assets/b.webp');
  });
  it('leaves out a local image when the script URL is unknown, and still renders', () => {
    const a = renderCard(creative({ image: 'assets/b.webp' }), { host: 'h', base: null });
    expect(a.querySelector('img')).toBeNull();
    expect(a.querySelector('.shp-card__title').textContent).toBe('Site B');
    const b = renderCard(creative({ image: 'https://cdn.example/a.webp' }), { host: 'h', base: null });
    expect(b.querySelector('img').src).toBe('https://cdn.example/a.webp');
  });
  it('refuses an image that is not http(s)', () => {
    expect(() =>
      renderCard(creative({ image: 'javascript:alert(1)' }), { host: 'h', base: BASE }),
    ).toThrow();
  });
});

describe('fillSlot and collapseSlot', () => {
  let slot;
  beforeEach(() => {
    document.body.innerHTML = '<div data-promo-slot="sidebar"><span>placeholder</span></div>';
    slot = document.querySelector('[data-promo-slot]');
  });
  it('replaces the slot content with the card and marks the slot', () => {
    const card = renderCard(creative(), { host: 'h', base: BASE });
    fillSlot(slot, card, 'house-b');
    expect(slot.children).toHaveLength(1);
    expect(slot.firstElementChild).toBe(card);
    expect(slot.dataset.promoId).toBe('house-b');
    expect(slot.hidden).toBe(false);
  });
  it('hides an empty slot', () => {
    collapseSlot(slot);
    expect(slot.hidden).toBe(true);
    expect(slot.children).toHaveLength(0);
  });
  it('hides an empty slot even when host CSS sets display on it', () => {
    collapseSlot(slot);
    expect(slot.style.getPropertyValue('display')).toBe('none');
    expect(slot.style.getPropertyPriority('display')).toBe('important');
  });
  it('shows a filled slot again after an earlier collapse', () => {
    collapseSlot(slot);
    fillSlot(slot, renderCard(creative(), { host: 'h', base: BASE }), 'house-b');
    expect(slot.hidden).toBe(false);
    expect(slot.style.getPropertyValue('display')).toBe('');
  });
});
