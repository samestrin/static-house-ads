// Pure selection rules. No DOM access, so every rule is unit-testable.

export function normalizeHost(host) {
  return String(host || '')
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

function hostOf(url) {
  try {
    return normalizeHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

function inList(list, host) {
  return list.some((h) => normalizeHost(h) === host);
}

// ctx: { slot, host, tags: string[], now: epoch ms, exclude: Set<id> }
export function isLive(c, ctx) {
  const host = normalizeHost(ctx.host);
  if (ctx.exclude.has(c.id)) return false;
  if (!c.slots.includes(ctx.slot)) return false;
  if (c.start_at && ctx.now < Date.parse(c.start_at)) return false;
  if (c.end_at && ctx.now >= Date.parse(c.end_at)) return false;
  if (c.include_sites.length && !inList(c.include_sites, host)) return false;
  if (inList(c.exclude_sites, host)) return false;
  const target = hostOf(c.url);
  if (target === null || target === host) return false;
  if (c.tags.length && !c.tags.some((t) => ctx.tags.includes(t))) return false;
  return true;
}

export function pickCreative(creatives, ctx, rng = Math.random) {
  const live = creatives.filter((c) => isLive(c, ctx));
  if (!live.length) return null;
  const top = Math.min(...live.map((c) => c.tier));
  const pool = live.filter((c) => c.tier === top);
  const total = pool.reduce((sum, c) => sum + c.weight, 0);
  let r = rng() * total;
  for (const c of pool) {
    r -= c.weight;
    if (r < 0) return c;
  }
  return pool[pool.length - 1];
}
