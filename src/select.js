// Pure selection rules. No DOM access, so every rule is unit-testable.

export function normalizeHost(host) {
  return String(host || '')
    .toLowerCase()
    .replace(/\.+$/, '')
    .replace(/^www\./, '');
}

export function hostOf(url) {
  try {
    return normalizeHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

// One host is the other, or a subdomain of it (either way round). Sibling
// subdomains stay different: telling them apart from shared hosts such as
// netlify.app would need the public suffix list.
function sameSite(a, b) {
  if (!a || !b) return false;
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

function inList(list, host) {
  return list.some((h) => normalizeHost(h) === host);
}

// Inside the flight dates: start_at inclusive, end_at exclusive.
export function inFlight(c, now) {
  if (c.start_at && now < Date.parse(c.start_at)) return false;
  if (c.end_at && now >= Date.parse(c.end_at)) return false;
  return true;
}

// The cards that compete for a slot: those in the lowest tier present.
export function topPool(live) {
  if (!live.length) return [];
  const top = Math.min(...live.map((c) => c.tier));
  return live.filter((c) => c.tier === top);
}

// ctx: { slot, host, tags: string[], now: epoch ms, exclude: Set<id>,
//        taken?: host[] (sites already linked from this page) }
export function isLive(c, ctx) {
  const host = normalizeHost(ctx.host);
  if (ctx.exclude.has(c.id)) return false;
  if (!c.slots.includes(ctx.slot)) return false;
  if (!inFlight(c, ctx.now)) return false;
  if (c.include_sites.length && !inList(c.include_sites, host)) return false;
  if (inList(c.exclude_sites, host)) return false;
  const target = hostOf(c.url);
  if (target === null || sameSite(target, host)) return false;
  if (ctx.taken && ctx.taken.some((h) => sameSite(target, h))) return false;
  if (c.tags.length && !c.tags.some((t) => ctx.tags.includes(t))) return false;
  return true;
}

export function pickCreative(creatives, ctx, rng = Math.random) {
  const pool = topPool(creatives.filter((c) => isLive(c, ctx)));
  if (!pool.length) return null;
  const total = pool.reduce((sum, c) => sum + c.weight, 0);
  let r = rng() * total;
  for (const c of pool) {
    r -= c.weight;
    if (r < 0) return c;
  }
  return pool[pool.length - 1];
}
