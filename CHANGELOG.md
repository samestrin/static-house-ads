# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Build gate for `cards.json`: required fields, unknown fields, impossible dates, duplicate ids, https-only links, and a gzipped size budget.
- One `p.js` with the creatives inlined, and content-hashed local images.
- Slot selection by slot, flight dates, site lists, tags, tier and weight, with no self-promotion and no repeats on a page.
- Text-only card rendering, `rel="sponsored"` and a label for paid placements, and slot collapse.
- UTM tags on every link, and optional Plausible `promo_view` and `promo_click` events.
- One `_headers` file for Netlify and Cloudflare, `netlify.toml`, `wrangler.jsonc`, and a demo page.
