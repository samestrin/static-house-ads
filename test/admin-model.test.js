import { describe, it, expect } from 'vitest';
import { toForm, fromForm, status, groupErrors, newCreative, copyCreative, uniqueId, flightText } from '../admin/model.js';

const FULL = {
  id: 'sponsor-acme-q1',
  tier: 1,
  weight: 50,
  slots: ['sidebar', 'inline'],
  include_sites: ['site-a.dev', 'site-b.dev'],
  exclude_sites: ['site-c.dev'],
  tags: ['security', 'devtools'],
  start_at: '2027-01-01T00:00:00Z',
  end_at: '2027-02-01T12:30:15Z',
  url: 'https://acme.example',
  title: 'Acme Security',
  body: 'Automated dependency auditing.',
  cta: 'Try free',
  image: 'assets/acme.webp',
  image_alt: 'Acme logo',
  sponsored: true,
};

const sameInstant = (a, b) => expect(Date.parse(a)).toBe(Date.parse(b));

describe('toForm / fromForm', () => {
  it('round-trips every field', () => {
    const back = fromForm(toForm(FULL), FULL);
    const { start_at, end_at, ...rest } = back;
    const { start_at: s0, end_at: e0, ...rest0 } = FULL;
    expect(rest).toEqual(rest0);
    sameInstant(start_at, s0);
    sameInstant(end_at, e0);
  });

  it('shows lists as comma-separated text and numbers as text', () => {
    const f = toForm(FULL);
    expect(f.slots).toBe('sidebar, inline');
    expect(f.tier).toBe('1');
    expect(f.sponsored).toBe(true);
  });

  it('shows dates as local date-time values with seconds', () => {
    expect(toForm(FULL).start_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });

  it('leaves out empty fields instead of writing defaults', () => {
    const minimal = { id: 'a', slots: ['sidebar'], url: 'https://a.example/', title: 'A' };
    expect(fromForm(toForm(minimal), minimal)).toEqual(minimal);
  });

  it('splits lists on commas and spaces and drops blanks', () => {
    const f = { ...toForm(FULL), tags: ' security,, devtools  cloud ,' };
    expect(fromForm(f, FULL).tags).toEqual(['security', 'devtools', 'cloud']);
  });

  it('keeps a non-numeric number field as text, so the checker reports it', () => {
    expect(fromForm({ ...toForm(FULL), weight: 'lots' }, FULL).weight).toBe('lots');
  });

  it('trims text fields', () => {
    expect(fromForm({ ...toForm(FULL), title: '  Acme  ' }, FULL).title).toBe('Acme');
  });

  it('keeps an untouched text field exactly, spaces included', () => {
    const spaced = { ...FULL, title: ' Acme ', body: 'Body  ', cta: '\tGo' };
    const c = fromForm({ ...toForm(spaced), weight: '7' }, spaced);
    expect(c.title).toBe(' Acme ');
    expect(c.body).toBe('Body  ');
    expect(c.cta).toBe('\tGo');
    expect(c.weight).toBe(7);
  });

  it('trims a text field once the user changes it', () => {
    const spaced = { ...FULL, title: ' Acme ' };
    expect(fromForm({ ...toForm(spaced), title: ' Acme 2 ' }, spaced).title).toBe('Acme 2');
  });

  it('copies every field the user did not touch from the original, even if the browser changed its value', () => {
    const odd = { ...FULL, url: ' https://acme.example/ ', body: '   ', tier: null, weight: true };
    // A url input strips the spaces, and number inputs blank values they cannot read.
    const form = { ...toForm(odd), url: 'https://acme.example/', tier: '', weight: '', title: 'New' };
    const c = fromForm(form, odd, new Set(['title']));
    expect(c.title).toBe('New');
    expect(c.url).toBe(' https://acme.example/ ');
    expect(c.body).toBe('   ');
    expect(c.tier).toBeNull();
    expect(c.weight).toBe(true);
  });

  it('builds a touched field from the form, and leaves out a touched field the user emptied', () => {
    const c = fromForm({ ...toForm(FULL), cta: '', title: ' T ' }, FULL, new Set(['cta', 'title']));
    expect(c.title).toBe('T');
    expect('cta' in c).toBe(false);
  });

  it('writes dates as UTC ISO strings without milliseconds', () => {
    expect(fromForm(toForm(FULL), FULL).start_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  it('keeps fields the form does not know, so nothing is lost silently', () => {
    const odd = { ...FULL, end_date: '2027-01-01' };
    expect(fromForm(toForm(odd), odd).end_date).toBe('2027-01-01');
  });

  it('keeps an untouched date exactly as it was in the file', () => {
    // Milliseconds, a +02:00 offset, and a time in the repeated autumn hour
    // must all survive an edit to another field.
    const orig = {
      ...FULL,
      start_at: '2027-11-07T06:30:00Z',
      end_at: '2027-12-01T12:30:15.750+02:00',
    };
    const back = fromForm({ ...toForm(orig), title: 'Changed' }, orig);
    expect(back.start_at).toBe('2027-11-07T06:30:00Z');
    expect(back.end_at).toBe('2027-12-01T12:30:15.750+02:00');
  });

  it('converts a date only when the user changed it', () => {
    const f = { ...toForm(FULL), end_at: '2027-03-01T10:00:00' };
    sameInstant(fromForm(f, FULL).end_at, new Date(2027, 2, 1, 10, 0, 0).toISOString());
  });

  it('keeps an unparsable date as typed', () => {
    const odd = { ...FULL, start_at: 'soon' };
    expect(toForm(odd).start_at).toBe('soon');
    expect(fromForm(toForm(odd), odd).start_at).toBe('soon');
  });
});

describe('status', () => {
  const now = Date.parse('2027-01-15T00:00:00Z');
  it('is live inside the dates or with no dates', () => {
    expect(status(FULL, now)).toBe('live');
    expect(status({ ...FULL, start_at: undefined, end_at: undefined }, now)).toBe('live');
  });
  it('is scheduled before start_at', () => {
    expect(status({ ...FULL, start_at: '2027-01-15T00:00:01Z' }, now)).toBe('scheduled');
  });
  it('is expired at or after end_at', () => {
    expect(status({ ...FULL, end_at: '2027-01-15T00:00:00Z' }, now)).toBe('expired');
  });
});

describe('groupErrors', () => {
  it('returns no errors for a valid manifest', () => {
    expect(groupErrors({ version: 1, creatives: [FULL] })).toEqual({ general: [], byIndex: {} });
  });
  it('groups errors by creative, without the index prefix', () => {
    const bad = { version: 1, creatives: [FULL, { ...FULL, id: 'b', url: 'http://x', weight: 0 }] };
    const { general, byIndex } = groupErrors(bad);
    expect(general).toEqual([]);
    expect(Object.keys(byIndex)).toEqual(['1']);
    expect(byIndex[1]).toEqual(expect.arrayContaining([expect.stringMatching(/^weight: /), expect.stringMatching(/^url: /)]));
  });
  it('keeps manifest-level errors apart', () => {
    expect(groupErrors({ version: 2, creatives: [] }).general).toEqual(['version: must be 1']);
  });
});

describe('newCreative / copyCreative / uniqueId', () => {
  it('makes a unique id', () => {
    expect(uniqueId('card', new Set())).toBe('card');
    expect(uniqueId('card', new Set(['card', 'card-2']))).toBe('card-3');
  });
  it('starts a new card with the required fields only', () => {
    expect(newCreative(new Set(['new-card']))).toEqual({ id: 'new-card-2', slots: ['sidebar'], url: 'https://', title: '' });
  });
  it('copies a card under a new id, as a deep copy', () => {
    const c = copyCreative(FULL, new Set([FULL.id]));
    expect(c.id).toBe('sponsor-acme-q1-copy');
    c.slots.push('x');
    expect(FULL.slots).toEqual(['sidebar', 'inline']);
  });
});

describe('flightText', () => {
  const NOW = Date.parse('2027-01-15T00:00:00Z');
  const UTC = { timeZone: 'UTC' };
  const f = (o) => flightText({ id: 'a', ...o }, NOW, UTC);

  it('says when the card runs, in the given time zone, with its status', () => {
    expect(f({ start_at: '2027-02-01T00:00:00Z', end_at: '2027-03-01T00:00:00Z' })).toBe(
      'Runs Feb 1, 2027, 12:00 AM UTC to Mar 1, 2027, 12:00 AM UTC - scheduled',
    );
    expect(f({ start_at: '2027-01-01T00:00:00Z' })).toBe('Runs from Jan 1, 2027, 12:00 AM UTC with no end - live');
    expect(f({ end_at: '2027-01-10T12:30:00Z' })).toBe('Runs until Jan 10, 2027, 12:30 PM UTC - expired');
    expect(f({})).toBe('Always on - live');
  });

  it('shows the time in another zone, with the zone name', () => {
    expect(flightText({ start_at: '2027-01-01T08:00:00Z' }, NOW, { timeZone: 'America/Los_Angeles' })).toBe(
      'Runs from Jan 1, 2027, 12:00 AM PST with no end - live',
    );
  });

  it('says plainly when a date cannot be read, or the end is not after the start', () => {
    expect(f({ start_at: 'soon' })).toBe('Start date is not readable');
    expect(f({ end_at: 'later' })).toBe('End date is not readable');
    expect(f({ start_at: '2027-02-01T00:00:00Z', end_at: '2027-02-01T00:00:00Z' })).toBe('Ends before it starts');
  });
});

