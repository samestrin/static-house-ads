import { pickCreative, normalizeHost } from './select.js';
import { renderCard, fillSlot, collapseSlot } from './render.js';
import { trackClick, trackView } from './track.js';

function pageTags(slot) {
  return (slot.dataset.tags || '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((t) => t.toLowerCase());
}

// Fill every unprocessed [data-promo-slot] on the page.
export function run({ creatives, doc, host, base, now, rng }) {
  const site = normalizeHost(host);
  const shown = new Set(
    [...doc.querySelectorAll('[data-promo-id]')].map((s) => s.dataset.promoId),
  );
  for (const slot of doc.querySelectorAll('[data-promo-slot]:not([data-promo-done])')) {
    slot.dataset.promoDone = '';
    const name = slot.dataset.promoSlot;
    try {
      const c = pickCreative(
        creatives,
        { slot: name, host: site, tags: pageTags(slot), now, exclude: shown },
        rng,
      );
      if (!c) {
        collapseSlot(slot);
        continue;
      }
      shown.add(c.id);
      const card = renderCard(c, { host: site, base });
      fillSlot(slot, card, c.id);
      const props = { id: c.id, slot: name, site };
      trackClick(card, props);
      trackView(card, props);
    } catch {
      collapseSlot(slot);
    }
  }
}
