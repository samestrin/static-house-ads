// Build-time manifest gate. Bad data fails the build here, so the browser
// script can trust the shape it receives.

export class ManifestError extends Error {
  constructor(errors) {
    super(`cards manifest is invalid:\n  - ${errors.join('\n  - ')}`);
    this.errors = errors;
  }
}

const FIELDS = [
  'id', 'tier', 'weight', 'slots', 'include_sites', 'exclude_sites', 'tags',
  'start_at', 'end_at', 'url', 'title', 'body', 'cta', 'image', 'image_alt', 'sponsored',
];
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const NAME = /^[a-z0-9_-]+$/i;
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const ASSET = /^assets\/[A-Za-z0-9_-][A-Za-z0-9._/-]*$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function isHttps(value) {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function validIso(value) {
  const m = ISO.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi] = m.map(Number);
  // Date.parse rolls impossible days over (Feb 31 -> Mar 3), so check the calendar day directly.
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth && h <= 23 && mi <= 59 && !Number.isNaN(Date.parse(value));
}

function creativeErrors(c, at, err) {
  for (const key of Object.keys(c)) {
    if (!FIELDS.includes(key)) err(`${at}.${key}: unknown field`);
  }
  if (typeof c.id !== 'string' || !ID.test(c.id)) {
    err(`${at}.id: must be 1-64 letters, digits, "-" or "_"`);
  }
  if (c.tier !== undefined && !(Number.isInteger(c.tier) && c.tier >= 0)) {
    err(`${at}.tier: must be a whole number, 0 or more`);
  }
  if (c.weight !== undefined && !(typeof c.weight === 'number' && Number.isFinite(c.weight) && c.weight > 0)) {
    err(`${at}.weight: must be a number above 0`);
  }
  if (!Array.isArray(c.slots) || !c.slots.length || !c.slots.every((s) => typeof s === 'string' && NAME.test(s))) {
    err(`${at}.slots: must be a non-empty list of slot names (letters, digits, "-", "_")`);
  }
  for (const key of ['include_sites', 'exclude_sites']) {
    const v = c[key];
    if (v !== undefined && !(Array.isArray(v) && v.every((h) => typeof h === 'string' && HOST.test(h)))) {
      err(`${at}.${key}: must be a list of bare host names, like "example.com"`);
    }
  }
  if (c.tags !== undefined && !(Array.isArray(c.tags) && c.tags.every((t) => typeof t === 'string' && NAME.test(t)))) {
    err(`${at}.tags: must be a list of tags (letters, digits, "-", "_")`);
  }
  for (const key of ['start_at', 'end_at']) {
    if (c[key] !== undefined && c[key] !== null && !(typeof c[key] === 'string' && validIso(c[key]))) {
      err(`${at}.${key}: must be an ISO 8601 date-time with a time zone, like "2027-01-01T00:00:00Z"`);
    }
  }
  if (validIso(c.start_at ?? '') && validIso(c.end_at ?? '') && Date.parse(c.end_at) <= Date.parse(c.start_at)) {
    err(`${at}.end_at: must be after start_at`);
  }
  if (!isHttps(c.url)) err(`${at}.url: must be an https URL`);
  if (typeof c.title !== 'string' || !c.title.trim()) err(`${at}.title: must be non-empty text`);
  for (const key of ['body', 'cta', 'image_alt']) {
    if (c[key] !== undefined && typeof c[key] !== 'string') err(`${at}.${key}: must be text`);
  }
  if (c.image !== undefined && c.image !== null) {
    const ok = isHttps(c.image) || (typeof c.image === 'string' && ASSET.test(c.image) && !c.image.split('/').includes('..'));
    if (!ok) err(`${at}.image: must be an https URL or a path under assets/`);
  }
  if (c.sponsored !== undefined && typeof c.sponsored !== 'boolean') {
    err(`${at}.sponsored: must be true or false`);
  }
}

function normalize(c) {
  const lower = (list) => (list || []).map((s) => s.toLowerCase());
  return {
    id: c.id,
    tier: c.tier ?? 2,
    weight: c.weight ?? 1,
    slots: c.slots,
    include_sites: lower(c.include_sites),
    exclude_sites: lower(c.exclude_sites),
    tags: lower(c.tags),
    start_at: c.start_at ?? null,
    end_at: c.end_at ?? null,
    url: c.url,
    title: c.title,
    body: c.body ?? '',
    cta: c.cta ?? '',
    image: c.image ?? null,
    image_alt: c.image_alt ?? '',
    sponsored: c.sponsored ?? false,
  };
}

// Returns the normalized creatives, or throws ManifestError listing every problem.
export function validateManifest(manifest) {
  const errors = [];
  const err = (m) => errors.push(m);
  if (!isObject(manifest)) throw new ManifestError(['manifest: must be an object']);
  if (manifest.version !== 1) err('version: must be 1');
  if (!Array.isArray(manifest.creatives)) {
    err('creatives: must be an array');
    throw new ManifestError(errors);
  }
  const seen = new Set();
  manifest.creatives.forEach((c, i) => {
    const at = `creatives[${i}]`;
    if (!isObject(c)) return err(`${at}: must be an object`);
    creativeErrors(c, at, err);
    if (typeof c.id === 'string') {
      if (seen.has(c.id)) err(`${at}.id: duplicate id "${c.id}"`);
      seen.add(c.id);
    }
  });
  if (errors.length) throw new ManifestError(errors);
  return manifest.creatives.map(normalize);
}
