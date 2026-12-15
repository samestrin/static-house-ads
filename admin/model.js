// Editor logic with no DOM: converts between form values and manifest
// creatives, and reports card status and checker errors.
import { validateManifest, ManifestError } from '../build/validate.js';

export const LIST_FIELDS = ['slots', 'include_sites', 'exclude_sites', 'tags'];
export const NUMBER_FIELDS = ['tier', 'weight'];
export const DATE_FIELDS = ['start_at', 'end_at'];
export const TEXT_FIELDS = ['id', 'url', 'title', 'body', 'cta', 'image', 'image_alt'];
const FORM_FIELDS = [...TEXT_FIELDS, ...LIST_FIELDS, ...NUMBER_FIELDS, ...DATE_FIELDS, 'sponsored'];

const pad = (n) => String(n).padStart(2, '0');

// ISO string -> value for <input type="datetime-local" step="1"> in local time.
function toLocalInput(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Local date-time input value -> UTC ISO string. Anything unparsable is kept as typed.
function fromLocalInput(value) {
  const t = Date.parse(value);
  return Number.isNaN(t) ? value : new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function toForm(c) {
  const f = {};
  for (const k of TEXT_FIELDS) f[k] = c[k] ?? '';
  for (const k of LIST_FIELDS) f[k] = (c[k] || []).join(', ');
  for (const k of NUMBER_FIELDS) f[k] = c[k] === undefined ? '' : String(c[k]);
  for (const k of DATE_FIELDS) f[k] = c[k] ? toLocalInput(c[k]) : '';
  f.sponsored = c.sponsored === true;
  return f;
}

// Builds a creative from form values. Empty optional fields are left out, and
// fields the form does not know are kept from `original`. With `touched`, only
// those fields are read from the form; every other field is copied from
// `original` exactly, because a browser input can change a value it shows
// (url boxes strip spaces, number boxes blank what they cannot read).
export function fromForm(f, original = {}, touched = null) {
  const c = {};
  for (const [k, v] of Object.entries(original)) if (!FORM_FIELDS.includes(k)) c[k] = v;
  if (touched) {
    const built = fromForm(f, original);
    for (const k of FORM_FIELDS) {
      if (touched.has(k)) {
        if (k in built) c[k] = built[k];
      } else if (k in original) c[k] = original[k];
    }
    return Object.fromEntries(Object.entries(c).sort(([a], [b]) => rank(a) - rank(b)));
  }
  // An untouched text field keeps its exact text, spaces included. A changed
  // one is trimmed.
  const text = (k) => {
    const raw = String(f[k] ?? '');
    return typeof original[k] === 'string' && raw === original[k] ? raw : raw.trim();
  };
  for (const k of ['id', 'url', 'title']) c[k] = text(k);
  for (const k of ['body', 'cta', 'image', 'image_alt']) {
    const v = text(k);
    if (v.trim()) c[k] = v;
  }
  for (const k of LIST_FIELDS) {
    const v = String(f[k] ?? '').split(/[\s,]+/).filter(Boolean);
    if (v.length || k === 'slots') c[k] = v;
  }
  for (const k of NUMBER_FIELDS) {
    const v = String(f[k] ?? '').trim();
    if (v) c[k] = Number.isFinite(Number(v)) ? Number(v) : v;
  }
  for (const k of DATE_FIELDS) {
    const v = String(f[k] ?? '').trim();
    if (!v) continue;
    // An untouched date keeps its exact text: the local-time round trip would
    // drop milliseconds and offsets, and can shift a time in the repeated DST hour.
    const unchanged = original[k] && v === toLocalInput(original[k]);
    c[k] = unchanged ? original[k] : fromLocalInput(v);
  }
  if (f.sponsored) c.sponsored = true;
  // Field order as in the card reference, then any unknown fields.
  return Object.fromEntries(Object.entries(c).sort(([a], [b]) => rank(a) - rank(b)));
}

const ORDER = ['id', 'tier', 'weight', 'slots', 'include_sites', 'exclude_sites', 'tags', 'start_at', 'end_at', 'url', 'title', 'body', 'cta', 'image', 'image_alt', 'sponsored'];
const rank = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);

// A plain sentence saying when a card runs, in the user's time zone (or the
// one given), so a wrong day or time zone is easy to spot.
export function flightText(c, now = Date.now(), { timeZone } = {}) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  });
  const start = c.start_at ? Date.parse(c.start_at) : null;
  const end = c.end_at ? Date.parse(c.end_at) : null;
  if (Number.isNaN(start)) return 'Start date is not readable';
  if (Number.isNaN(end)) return 'End date is not readable';
  if (start !== null && end !== null && end <= start) return 'Ends before it starts';
  const when =
    start !== null && end !== null
      ? `Runs ${fmt.format(start)} to ${fmt.format(end)}`
      : start !== null
        ? `Runs from ${fmt.format(start)} with no end`
        : end !== null
          ? `Runs until ${fmt.format(end)}`
          : 'Always on';
  return `${when} - ${status(c, now)}`;
}

export function status(c, now = Date.now()) {
  if (c.start_at && now < Date.parse(c.start_at)) return 'scheduled';
  if (c.end_at && now >= Date.parse(c.end_at)) return 'expired';
  return 'live';
}

// { general: [...], byIndex: { [i]: [...] } }, messages without the "creatives[i]." prefix.
export function groupErrors(manifest) {
  const out = { general: [], byIndex: {} };
  try {
    validateManifest(manifest);
  } catch (e) {
    if (!(e instanceof ManifestError)) throw e;
    for (const msg of e.errors) {
      const m = /^creatives\[(\d+)\](?:\.|: )(.*)$/.exec(msg);
      if (!m) out.general.push(msg);
      else (out.byIndex[m[1]] ||= []).push(m[2]);
    }
  }
  return out;
}

export function uniqueId(base, ids) {
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function newCreative(ids) {
  return { id: uniqueId('new-card', ids), slots: ['sidebar'], url: 'https://', title: '' };
}

export function copyCreative(c, ids) {
  return { ...structuredClone(c), id: uniqueId(`${c.id}-copy`, ids) };
}
