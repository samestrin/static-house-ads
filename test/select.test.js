import { describe, it, expect } from 'vitest';
import { normalizeHost, isLive, pickCreative, inFlight, topPool } from '../src/select.js';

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
    url: 'https://other.example/',
    title: 'Other',
    ...overrides,
  };
}

const ctx = (overrides = {}) => ({
  slot: 'sidebar',
  host: 'site-a.dev',
  tags: [],
  now: NOW,
  exclude: new Set(),
  ...overrides,
});

describe('normalizeHost', () => {
  it('lowercases, strips www. and a trailing dot', () => {
    expect(normalizeHost('WWW.Site-A.dev.')).toBe('site-a.dev');
  });
  it('keeps other subdomains', () => {
    expect(normalizeHost('blog.site-a.dev')).toBe('blog.site-a.dev');
  });
  it('returns empty string for missing input', () => {
    expect(normalizeHost(undefined)).toBe('');
  });
});

describe('isLive', () => {
  it('accepts a plain creative for its slot', () => {
    expect(isLive(creative(), ctx())).toBe(true);
  });
  it('rejects a creative for another slot', () => {
    expect(isLive(creative(), ctx({ slot: 'footer' }))).toBe(false);
  });
  it('rejects before start_at and accepts at start_at', () => {
    const c = creative({ start_at: '2027-01-15T00:00:01Z' });
    expect(isLive(c, ctx())).toBe(false);
    expect(isLive(c, ctx({ now: Date.parse('2027-01-15T00:00:01Z') }))).toBe(true);
  });
  it('treats end_at as exclusive', () => {
    const c = creative({ end_at: '2027-01-15T00:00:00Z' });
    expect(isLive(c, ctx())).toBe(false);
    expect(isLive(c, ctx({ now: NOW - 1 }))).toBe(true);
  });
  it('honours include_sites with www. normalisation', () => {
    const c = creative({ include_sites: ['site-b.dev', 'www.site-a.dev'] });
    expect(isLive(c, ctx())).toBe(true);
    expect(isLive(c, ctx({ host: 'site-c.dev' }))).toBe(false);
  });
  it('honours exclude_sites', () => {
    const c = creative({ exclude_sites: ['site-a.dev'] });
    expect(isLive(c, ctx({ host: 'www.site-a.dev' }))).toBe(false);
    expect(isLive(c, ctx({ host: 'site-b.dev' }))).toBe(true);
  });
  it('never promotes a site on itself', () => {
    const c = creative({ url: 'https://www.site-a.dev/pricing' });
    expect(isLive(c, ctx())).toBe(false);
  });
  it('treats a subdomain as the same site, in both directions', () => {
    const parent = creative({ url: 'https://site-a.dev/' });
    expect(isLive(parent, ctx({ host: 'blog.site-a.dev' }))).toBe(false);
    expect(isLive(parent, ctx({ host: 'www.blog.site-a.dev' }))).toBe(false);
    expect(isLive(parent, ctx({ host: 'BLOG.Site-A.dev.' }))).toBe(false);
    const child = creative({ url: 'https://blog.site-a.dev/' });
    expect(isLive(child, ctx({ host: 'site-a.dev' }))).toBe(false);
    expect(isLive(child, ctx({ host: 'www.site-a.dev' }))).toBe(false);
  });
  it('does not treat look-alike or sibling hosts as the same site', () => {
    const c = creative({ url: 'https://site-a.dev/' });
    expect(isLive(c, ctx({ host: 'notsite-a.dev' }))).toBe(true);
    expect(isLive(c, ctx({ host: 'site-a.dev.example.com' }))).toBe(true);
    const sibling = creative({ url: 'https://a.netlify.app/' });
    expect(isLive(sibling, ctx({ host: 'b.netlify.app' }))).toBe(true);
    const blog = creative({ url: 'https://blog.site-a.dev/' });
    expect(isLive(blog, ctx({ host: 'shop.site-a.dev' }))).toBe(true);
  });
  it('treats every trailing dot as the same host', () => {
    const c = creative({ url: 'https://site-a.dev../' });
    expect(isLive(c, ctx({ host: 'site-a.dev' }))).toBe(false);
    expect(normalizeHost('Site-A.dev..')).toBe('site-a.dev');
  });
  it('does not hide a creative on a page with no host', () => {
    expect(isLive(creative({ url: 'https://site-a.dev../' }), ctx({ host: '' }))).toBe(true);
  });
  it('matches IP and single-label hosts exactly', () => {
    expect(isLive(creative({ url: 'https://127.0.0.1/' }), ctx({ host: '127.0.0.1' }))).toBe(false);
    expect(isLive(creative({ url: 'https://127.0.0.1/' }), ctx({ host: '27.0.0.1' }))).toBe(true);
    expect(isLive(creative({ url: 'https://localhost/' }), ctx({ host: 'app.localhost' }))).toBe(false);
  });
  it('rejects a creative whose site is already taken on the page', () => {
    const c = creative({ url: 'https://blog.other.example/' });
    expect(isLive(c, ctx({ taken: ['other.example'] }))).toBe(false);
    expect(isLive(c, ctx({ taken: ['else.example'] }))).toBe(true);
    expect(isLive(c, ctx({ taken: [] }))).toBe(true);
    expect(isLive(c, ctx())).toBe(true);
  });
  it('rejects a creative whose url does not parse', () => {
    expect(isLive(creative({ url: 'not a url' }), ctx())).toBe(false);
  });
  it('requires a tag overlap only when the creative has tags', () => {
    const tagged = creative({ tags: ['security', 'devtools'] });
    expect(isLive(tagged, ctx())).toBe(false);
    expect(isLive(tagged, ctx({ tags: ['cooking'] }))).toBe(false);
    expect(isLive(tagged, ctx({ tags: ['devtools'] }))).toBe(true);
    expect(isLive(creative(), ctx({ tags: ['anything'] }))).toBe(true);
  });
  it('rejects a creative already shown on the page', () => {
    expect(isLive(creative(), ctx({ exclude: new Set(['c1']) }))).toBe(false);
  });
});

describe('pickCreative', () => {
  it('returns null when nothing is live', () => {
    expect(pickCreative([], ctx())).toBeNull();
    expect(pickCreative([creative({ slots: ['footer'] })], ctx())).toBeNull();
  });
  it('picks only from the lowest tier number that has live creatives', () => {
    const list = [
      creative({ id: 'house', tier: 2, weight: 1000 }),
      creative({ id: 'sponsor', tier: 1, weight: 1 }),
      creative({ id: 'expired-top', tier: 0, end_at: '2020-01-01T00:00:00Z' }),
    ];
    for (const r of [0, 0.5, 0.999]) {
      expect(pickCreative(list, ctx(), () => r).id).toBe('sponsor');
    }
  });
  it('draws by weight within a tier', () => {
    const list = [creative({ id: 'a', weight: 1 }), creative({ id: 'b', weight: 3 })];
    expect(pickCreative(list, ctx(), () => 0).id).toBe('a');
    expect(pickCreative(list, ctx(), () => 0.24).id).toBe('a');
    expect(pickCreative(list, ctx(), () => 0.26).id).toBe('b');
    expect(pickCreative(list, ctx(), () => 0.999999).id).toBe('b');
  });
  it('stays in range when rng returns exactly 1', () => {
    const list = [creative({ id: 'a' }), creative({ id: 'b' })];
    expect(pickCreative(list, ctx(), () => 1).id).toBe('b');
  });
  it('approximates the weights over many draws', () => {
    const list = [creative({ id: 'a', weight: 1 }), creative({ id: 'b', weight: 3 })];
    let seed = 42;
    const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    let b = 0;
    for (let i = 0; i < 4000; i++) if (pickCreative(list, ctx(), rng).id === 'b') b++;
    expect(b / 4000).toBeGreaterThan(0.7);
    expect(b / 4000).toBeLessThan(0.8);
  });
  it('falls back to a lower tier when the top tier is used up on the page', () => {
    const list = [creative({ id: 'sponsor', tier: 1 }), creative({ id: 'house', tier: 2 })];
    const picked = pickCreative(list, ctx({ exclude: new Set(['sponsor']) }));
    expect(picked.id).toBe('house');
  });
});

describe('inFlight', () => {
  it('is true with no dates, inside the dates, and at start_at; false before start and at or after end', () => {
    expect(inFlight(creative(), NOW)).toBe(true);
    expect(inFlight(creative({ start_at: '2027-01-15T00:00:00Z' }), NOW)).toBe(true);
    expect(inFlight(creative({ start_at: '2027-01-16T00:00:00Z' }), NOW)).toBe(false);
    expect(inFlight(creative({ end_at: '2027-01-15T00:00:00Z' }), NOW)).toBe(false);
    expect(inFlight(creative({ end_at: '2027-01-16T00:00:00Z' }), NOW)).toBe(true);
  });
});

describe('topPool', () => {
  it('keeps only the lowest tier, in order', () => {
    const a = creative({ id: 'a', tier: 2 });
    const b = creative({ id: 'b', tier: 1 });
    const c = creative({ id: 'c', tier: 1 });
    expect(topPool([a, b, c]).map((x) => x.id)).toEqual(['b', 'c']);
  });
  it('is empty for no cards', () => {
    expect(topPool([])).toEqual([]);
  });
});

