// The editor's board: one lane per slot, one tile per card in that slot, and
// each tile's share of the slot today. Uses the same flight and tier rules as
// the live script (src/select.js), so the board shows what visitors get.
import { inFlight, topPool } from '../src/select.js';
import { validateManifest } from '../build/validate.js';
import { status } from './model.js';

// The card with the build's defaults filled in, or null when it is invalid.
function normalized(c) {
  try {
    return validateManifest({ version: 1, creatives: [c] })[0];
  } catch {
    return null;
  }
}

// Returns [{ slot, tiles: [{ index, id, title, status, share, fallback,
// limited, sponsored, invalid, errors }] }]. Cards with no usable slots go
// in a lane whose slot is null.
export function lanes(creatives, { now = Date.now(), errorsByIndex = {} } = {}) {
  const order = [];
  const members = new Map();
  creatives.forEach((c, index) => {
    const slots = Array.isArray(c.slots) ? c.slots.filter((s) => typeof s === 'string' && s) : [];
    for (const slot of slots.length ? [...new Set(slots)] : [null]) {
      if (!members.has(slot)) {
        members.set(slot, []);
        order.push(slot);
      }
      members.get(slot).push(index);
    }
  });

  return order.map((slot) => {
    const tiles = members.get(slot).map((index) => {
      const raw = creatives[index];
      const errors = (errorsByIndex[index] || []).length;
      const card = errors ? null : normalized(raw);
      return {
        index,
        id: String(raw.id ?? ''),
        title: String(raw.title ?? ''),
        status: status(raw, now),
        sponsored: raw.sponsored === true,
        limited: Boolean(card && (card.include_sites.length || card.tags.length)),
        invalid: !card,
        errors,
        card,
        share: 0,
        fallback: false,
      };
    });
    const flying = tiles.filter((t) => t.card && inFlight(t.card, now));
    const pool = new Set(topPool(flying.map((t) => t.card)));
    const total = [...pool].reduce((sum, c) => sum + c.weight, 0);
    for (const t of flying) {
      if (pool.has(t.card)) t.share = t.card.weight / total;
      else t.fallback = true;
    }
    const rank = (t) => (t.share > 0 ? 0 : t.fallback ? 1 : 2);
    const sorted = tiles
      .map((t, i) => [t, i])
      .sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j)
      .map(([t]) => {
        delete t.card;
        return t;
      });
    return { slot, tiles: sorted };
  });
}
