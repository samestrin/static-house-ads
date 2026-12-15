# static-house-ads

Server-free house promos for sites you own: cross-promote your projects, and sell flat-rate sponsorships, from one JSON file in Git.

There is no ad server and no database. A build step checks `cards.json` and inlines it into one small script, `p.js` (about 2 KB gzipped). Any static host serves it. Netlify and Cloudflare are supported out of the box.

## How it works

1. You list your promos ("creatives") in `cards.json`.
2. `npm run build` checks every field and fails with a clear message on bad data. Then it writes `dist/p.js` with the creatives inlined, so a page makes one request, not two.
3. Each host page has slots. The script fills each slot with one creative and hides slots that have no match.

Selection, per slot:

- Keep only creatives that are live: right slot, inside their dates, allowed on this site, matching the page's tags, and not linking to the site they appear on.
- Take the lowest `tier` number that still has live creatives (for example 1 = sponsor, 2 = house).
- Pick one at random by `weight`. One page never shows the same creative twice.

## Embed it

```html
<div data-promo-slot="sidebar"></div>
<div data-promo-slot="inline" data-tags="devtools, security"></div>

<script src="https://promo.example.com/p.js" defer></script>
```

Reserve the slot's space in your CSS (`min-height` or `aspect-ratio`) so the page does not jump when the card appears. A slot with no match gets the `hidden` attribute.

The card is a plain link you style yourself:

```html
<a class="shp-card" href="…" rel="noopener">
  <img class="shp-card__image" alt="…">      <!-- if the creative has an image -->
  <span class="shp-card__label">Sponsored</span> <!-- if sponsored: true -->
  <span class="shp-card__title">…</span>
  <span class="shp-card__body">…</span>
  <span class="shp-card__cta">…</span>
</a>
```

File and attribute names avoid the word "ad", because ad-block filter lists hide elements and scripts with names like `ads.js` or `ad-slot`.

## cards.json

```json
{
  "version": 1,
  "creatives": [
    {
      "id": "sponsor-acme-q1",
      "tier": 1,
      "weight": 50,
      "slots": ["sidebar", "inline"],
      "include_sites": ["site-a.dev", "site-b.dev"],
      "exclude_sites": [],
      "tags": ["security", "devtools"],
      "start_at": "2027-01-01T00:00:00Z",
      "end_at": "2027-02-01T00:00:00Z",
      "url": "https://acme.example",
      "title": "Acme Security",
      "body": "Automated dependency auditing for Go and Rust.",
      "cta": "Try free",
      "image": "https://cdn.example.com/cards/acme.webp",
      "image_alt": "Acme logo",
      "sponsored": true
    }
  ]
}
```

| Field | Required | Default | Notes |
|---|---|---|---|
| `id` | yes | | 1-64 letters, digits, `-`, `_`. Unique. Used as the UTM campaign. |
| `slots` | yes | | Slot names this creative may fill. |
| `url` | yes | | Must be `https`. |
| `title` | yes | | Plain text. |
| `tier` | no | `2` | Whole number, 0 or more. Lower wins. |
| `weight` | no | `1` | Number above 0. Share of draws within its tier. |
| `include_sites` | no | `[]` | Bare host names, matched exactly (`example.com` does not match `blog.example.com`). Empty means every site. `www.` is ignored. |
| `exclude_sites` | no | `[]` | Bare host names. |
| `tags` | no | `[]` | When set, the slot's `data-tags` must share at least one tag. |
| `start_at`, `end_at` | no | none | ISO 8601 with a time zone. `start_at` is inclusive, `end_at` is exclusive. |
| `body`, `cta` | no | `""` | Plain text. Left out when empty. |
| `image` | no | none | An `https` URL, or a path under `assets/` in this repo. |
| `image_alt` | no | `""` | Empty means a decorative image. |
| `sponsored` | no | `false` | Adds `rel="sponsored"` and a visible "Sponsored" label. Use it for paid placements. |

Unknown fields fail the build, so a typo such as `end_date` cannot silently turn off a rule. Every field is rendered as text, never as HTML.

Local images go in `assets/`. The build copies each one under a content-hashed name (`assets/acme.1a2b3c4d5e.webp`), so the host can cache images for a year and a changed image still shows at once.

### Selling a sponsorship

Add the sponsor at `tier: 1` with `sponsored: true`, a `start_at` and an `end_at`. While the flight is live, it fills its slots ahead of your house creatives. Give a house creative `tier: 1` too, and the weights set the share of voice: sponsor `weight: 50` with house `weight: 50` is a 50% share. When the flight ends, the house creatives return by themselves.

## Measuring

Every link gets `utm_source=<host>&utm_medium=house&utm_campaign=<id>`. UTM values already in `url` are kept.

When the page has [Plausible](https://plausible.io), the script also sends:

- `promo_view` when a card is at least 50% visible for 1 second (one per card per page view)
- `promo_click` on each click

Both carry `id`, `slot` and `site` as props. Add them as custom event goals in Plausible to see them. Without Plausible, nothing is sent and nothing breaks.

## Build

```sh
npm ci
npm run build                          # uses ./cards.json
npm run build -- --manifest other.json
npm run build -- --max-gzip 8192       # default budget: 5120 bytes gzipped
```

Output goes to `dist/`: `p.js`, hashed `assets/`, the demo page `index.html`, and `_headers`.

## Deploy

Both hosts read the same `dist/_headers` file, so the cache rules match:

- `/p.js`: `public, max-age=300, stale-while-revalidate=86400`. Browsers reuse it for 5 minutes and refresh it in the background after that.
- `/assets/*`: `public, max-age=31536000, immutable`.

### Netlify

`netlify.toml` sets the build command and the `dist` publish folder. Connect the repo in the Netlify dashboard, or:

```sh
netlify init
```

### Cloudflare Workers (static assets)

`wrangler.jsonc` points at `dist`. Connect the repo with Workers Builds and set the build command to `npm run build`, or deploy from your machine:

```sh
npm run build && npx wrangler deploy
```

### Cloudflare Pages

Create a Pages project from the repo with build command `npm run build` and output directory `dist`.

Static assets are free on both hosts. Netlify's free plan meters bandwidth, while Cloudflare does not, so Cloudflare is the better choice for high traffic.

## Develop

```sh
npm test          # vitest
npm test -- --coverage
npm run lint
```

## Limits

This is a static system. It cannot stop a campaign at an exact impression count, bill per impression or click, filter bot traffic, or run an auction. Those need a server. The script and `cards.json` format stay the same if you later move the build output behind one.

## License

MIT
