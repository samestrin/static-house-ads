import { describe, it, expect } from 'vitest';
import { validateManifest, ManifestError } from '../build/validate.js';

// The starter schema, as supplied.
const STARTER = {
  version: 1,
  creatives: [
    {
      id: 'sponsor-acme-q1',
      tier: 1,
      weight: 50,
      slots: ['sidebar', 'inline'],
      include_sites: ['site-a.dev', 'site-b.dev'],
      exclude_sites: [],
      tags: ['security', 'devtools'],
      start_at: '2027-01-01T00:00:00Z',
      end_at: '2027-02-01T00:00:00Z',
      url: 'https://acme.example',
      title: 'Acme Security',
      body: 'Automated dependency auditing for Go and Rust.',
      cta: 'Try free',
      image: 'https://cdn.yoursite.com/cards/acme.webp',
    },
  ],
};

const minimal = (overrides = {}) => ({
  version: 1,
  creatives: [{ id: 'house-b', slots: ['sidebar'], url: 'https://site-b.dev/', title: 'Site B', ...overrides }],
});

function errorsOf(manifest) {
  try {
    validateManifest(manifest);
  } catch (e) {
    expect(e).toBeInstanceOf(ManifestError);
    return e.errors;
  }
  throw new Error('expected validation to fail');
}

describe('validateManifest', () => {
  it('accepts the starter schema unchanged', () => {
    const [c] = validateManifest(STARTER);
    expect(c.id).toBe('sponsor-acme-q1');
    expect(c.tier).toBe(1);
    expect(c.weight).toBe(50);
  });

  it('fills defaults for optional fields', () => {
    expect(validateManifest(minimal())[0]).toEqual({
      id: 'house-b',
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
    });
  });

  it('lowercases tags and site names', () => {
    const [c] = validateManifest(minimal({ tags: ['DevTools'], include_sites: ['Site-A.dev'] }));
    expect(c.tags).toEqual(['devtools']);
    expect(c.include_sites).toEqual(['site-a.dev']);
  });

  it('accepts an empty creatives list', () => {
    expect(validateManifest({ version: 1, creatives: [] })).toEqual([]);
  });

  it('rejects a wrong top-level shape', () => {
    expect(errorsOf(null)).toEqual(['manifest: must be an object']);
    expect(errorsOf({ version: 2, creatives: [] })).toContain('version: must be 1');
    expect(errorsOf({ version: 1 })).toContain('creatives: must be an array');
  });

  it('requires id, slots, url and title', () => {
    const errs = errorsOf({ version: 1, creatives: [{}] });
    expect(errs).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^creatives\[0\]\.id: /),
        expect.stringMatching(/^creatives\[0\]\.slots: /),
        expect.stringMatching(/^creatives\[0\]\.url: /),
        expect.stringMatching(/^creatives\[0\]\.title: /),
      ]),
    );
  });

  it('rejects duplicate ids', () => {
    const m = minimal();
    m.creatives.push({ ...m.creatives[0] });
    expect(errorsOf(m)).toContain('creatives[1].id: duplicate id "house-b"');
  });

  it('rejects ids that are unsafe in a UTM campaign', () => {
    expect(errorsOf(minimal({ id: 'has space' }))[0]).toMatch(/creatives\[0\]\.id/);
  });

  it('rejects unknown keys, so a typo cannot silently drop a rule', () => {
    expect(errorsOf(minimal({ end_date: '2027-01-01T00:00:00Z' }))).toContain(
      'creatives[0].end_date: unknown field',
    );
  });

  it('requires https for the link', () => {
    expect(errorsOf(minimal({ url: 'http://site-b.dev/' }))[0]).toMatch(/url: must be an https URL/);
    expect(errorsOf(minimal({ url: 'javascript:alert(1)' }))[0]).toMatch(/url: must be an https URL/);
    expect(errorsOf(minimal({ url: 'nope' }))[0]).toMatch(/url: must be an https URL/);
  });

  it('accepts https images and assets/ paths, rejects anything else', () => {
    expect(validateManifest(minimal({ image: 'assets/b.webp' }))[0].image).toBe('assets/b.webp');
    for (const bad of ['http://x.dev/a.png', 'data:image/png;base64,AAAA', 'assets/../secret', '/assets/a.png', 'javascript:1']) {
      expect(errorsOf(minimal({ image: bad }))[0]).toMatch(/image: /);
    }
  });

  it('requires a positive weight and a whole, non-negative tier', () => {
    for (const weight of [0, -1, '5', Infinity, NaN]) {
      expect(errorsOf(minimal({ weight }))[0]).toMatch(/weight: /);
    }
    for (const tier of [-1, 1.5, '1']) {
      expect(errorsOf(minimal({ tier }))[0]).toMatch(/tier: /);
    }
  });

  it('requires dates with a time zone, and start before end', () => {
    expect(errorsOf(minimal({ start_at: '2027-01-01' }))[0]).toMatch(/start_at: /);
    expect(errorsOf(minimal({ end_at: '2027-01-01T00:00:00' }))[0]).toMatch(/end_at: /);
    expect(errorsOf(minimal({ end_at: '2027-13-45T00:00:00Z' }))[0]).toMatch(/end_at: /);
    // JavaScript would roll these over into March instead of failing.
    expect(errorsOf(minimal({ end_at: '2027-02-31T00:00:00Z' }))[0]).toMatch(/end_at: /);
    expect(errorsOf(minimal({ end_at: '2027-02-29T00:00:00Z' }))[0]).toMatch(/end_at: /);
    expect(validateManifest(minimal({ end_at: '2028-02-29T00:00:00Z' }))[0].end_at).toBe('2028-02-29T00:00:00Z');
    expect(
      errorsOf(minimal({ start_at: '2027-02-01T00:00:00Z', end_at: '2027-01-01T00:00:00Z' }))[0],
    ).toMatch(/end_at: must be after start_at/);
    expect(validateManifest(minimal({ start_at: '2027-01-01T00:00:00+02:00' }))[0].start_at).toBe(
      '2027-01-01T00:00:00+02:00',
    );
  });

  it('checks list fields and text fields', () => {
    expect(errorsOf(minimal({ slots: [] }))[0]).toMatch(/slots: /);
    expect(errorsOf(minimal({ slots: ['bad slot'] }))[0]).toMatch(/slots: /);
    expect(errorsOf(minimal({ tags: 'devtools' }))[0]).toMatch(/tags: /);
    expect(errorsOf(minimal({ include_sites: ['https://site-a.dev'] }))[0]).toMatch(/include_sites: /);
    expect(errorsOf(minimal({ title: '' }))[0]).toMatch(/title: /);
    expect(errorsOf(minimal({ body: 5 }))[0]).toMatch(/body: /);
    expect(errorsOf(minimal({ sponsored: 'yes' }))[0]).toMatch(/sponsored: /);
    expect(errorsOf({ version: 1, creatives: ['x'] })[0]).toMatch(/creatives\[0\]: must be an object/);
  });

  it('reports every error at once', () => {
    expect(errorsOf(minimal({ url: 'http://x', weight: 0, tier: -1 }))).toHaveLength(3);
  });
});
