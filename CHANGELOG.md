# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Each slot on a page links to a different site when it can. A slot falls back to a site already on the page only when nothing else is live for it.
- `npm run admin`: a local editor for `cards.json` with live preview, errors as you type, and safe saves. Listens on 127.0.0.1 only and is never deployed.
- `npm run build -- --demo` writes the demo page. A normal build leaves it out.
- The editor shows a board: one lane per slot, with tiles sized by each card's share of the slot today, a fallback mark for higher tiers, and status colors. It is titled Static House Ads.
- The editor uses chips for sites and tags, one-click slot toggles, a Sponsored switch, and a plain sentence that says when a card runs in your time zone.
- Build gate for `cards.json`: required fields, unknown fields, impossible dates, duplicate ids, https-only links, and a gzipped size budget.
- One `p.js` with the creatives inlined, and content-hashed local images.
- Slot selection by slot, flight dates, site lists, tags, tier and weight, with no self-promotion and no repeats on a page.
- Text-only card rendering, `rel="sponsored"` and a label for paid placements, and slot collapse.
- UTM tags on every link.
- `promo_view` and `promo_click` events sent to Google Analytics 4, Plausible, Umami, Fathom and Matomo when present, and fired as `promo:view` and `promo:click` DOM events for any other tool.
- One `_headers` file for Netlify and Cloudflare, `netlify.toml`, `wrangler.jsonc`, and a demo page.

### Fixed

- A creative no longer shows on a subdomain of the site it links to (a `site-a.dev` card on `blog.site-a.dev`), or on the parent of a subdomain it links to.
- A view now counts only while the tab is visible, and a ratio reported just under 50% still counts.
- A mouse click is sent before the page navigates, so the event is not lost. Middle clicks count. GA4 sends with a beacon.
- Images must be `https`, or come from the same origin as `p.js`.
- When a tag manager loads `p.js`, the script finds its own `<script>` tag, so local images still work.
- `wrangler deploy` builds first, so it never uploads an old `dist/`.
- The editor keeps untouched text exactly, spaces included, and shows a tier or weight it cannot read as text, so the value is not lost.
- The editor's save keeps a symlinked `cards.json` as a symlink and keeps its file permissions.
- The editor refuses an upload over 1 MB without reading the rest, and does not follow a symlink inside `assets/` that points outside it.
