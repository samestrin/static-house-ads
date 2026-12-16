# static-house-ads

Server-free house promos and flat-rate sponsorships for site owners who run several sites, built from one JSON file in Git.

[![CI](https://github.com/samestrin/static-house-ads/actions/workflows/ci.yml/badge.svg)](https://github.com/samestrin/static-house-ads/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/github/license/samestrin/static-house-ads)](LICENSE)

A build step checks `cards.json` and inlines it into one small script, `p.js` (about 2 KB gzipped with the sample cards). Any static host serves it, and Netlify and Cloudflare are supported out of the box. There is no ad server and no database to run or patch.

## Why

- **An ad server is a server to secure.** Self-hosted ad servers are a known attack target, and a compromised one sends hostile code to every site that loads its tag. Here the delivery is a static file, so there is no admin panel, database or server code on the public side.
- **Cross-promotion should not need a platform.** Promote each of your sites on the others with a Git commit. A creative never appears on the site it links to, on a subdomain of it, or on its parent domain.
- **Sponsorships need rules, not auctions.** Tiers, weights and flight dates let you sell a flat-rate slot ("50% share of voice for January") and fall back to house promos when it ends.
- **Promos should not slow pages.** One deferred request, a size budget enforced at build time, and no extra JSON fetch.
- **Bad data should fail the build, not the page.** The manifest is checked in code before anything ships, and every field is rendered as text.

## Install

Requires Node.js 22 or later and npm.

```sh
git clone https://github.com/samestrin/static-house-ads
cd static-house-ads
npm ci
```

Use it as a template: keep your own `cards.json` in your copy, and deploy the copy to your host.

## Quick start

```sh
npm ci
npm run build
npm run demo   # builds with the demo page and serves it at http://127.0.0.1:8000
```

Output of `npm run build` with the sample `cards.json`:

```text
built /path/to/static-house-ads/dist/p.js: 2 creatives, 5517 bytes, 2482 gzipped
```

`dist/` now holds `p.js`, `_headers`, and any local images under content-hashed names. The demo page `index.html` is added only by `npm run demo` or `npm run build -- --demo`, so a live promo host serves only the script, the headers and the images. A live copy of the demo page runs at https://static-house-ads-demo.netlify.app.

## Usage

| Command | What it does |
|---|---|
| `npm run admin` | Opens a local editor for `cards.json` in your browser, with a board that shows each card's share of each slot. |
| `npm run build` | Checks `cards.json` and writes `dist/`. |
| `npm run build -- --manifest <file>` | Builds from another manifest file. |
| `npm run build -- --max-gzip <bytes>` | Sets the gzipped size budget for `p.js` (default 5120). |
| `npm run build -- --demo` | Also writes the demo page `dist/index.html`. |
| `npm run demo` | Builds with the demo page and serves `dist/` at `http://127.0.0.1:8000`. |
| `npm test` | Runs the test suite. |
| `npm run lint` | Runs ESLint. |

Add slots to any page, then load the script once:

```html
<div data-promo-slot="sidebar"></div>
<div data-promo-slot="inline" data-tags="devtools, security"></div>

<script src="https://promo.example.com/p.js" defer></script>
```

Add a creative with the local editor (`npm run admin`, see [docs/editor.md](docs/editor.md)), or edit `cards.json` by hand:

```json
{
  "version": 1,
  "creatives": [
    {
      "id": "house-site-b",
      "slots": ["sidebar"],
      "url": "https://site-b.example/",
      "title": "Site B",
      "body": "The other thing I make.",
      "cta": "Take a look"
    }
  ]
}
```

Each slot shows one live creative, picked from the lowest `tier` that has one, then at random by `weight`. A slot prefers a creative for a site no other slot on the page links to, even from a higher `tier` number. A slot with no match is hidden. Style the card with the `shp-card` classes, and reserve the slot's space in your CSS so the page does not jump. See [the card reference](docs/cards.md) for every field.

## Configuration

All configuration is in `cards.json` and the flags below. There are no environment variables.

| Name | Default | Meaning |
|---|---|---|
| `cards.json` | required | The manifest. See [docs/cards.md](docs/cards.md). |
| `npm run build -- --manifest <file>` | `cards.json` | Manifest path, relative to the working directory. |
| `npm run build -- --max-gzip <bytes>` | `5120` | Build fails when gzipped `p.js` is larger. |
| `npm run build -- --demo` | off | Adds the demo page to `dist/`. Leave it off for a live promo host. |
| `npm run admin -- --manifest <file>` | `cards.json` | The manifest the editor opens. A missing file starts empty. |
| `npm run admin -- --port <n>` | `4400` | The port the editor listens on. |
| `npm run admin -- --no-open` | off | Starts the editor without opening a browser. |
| `public/_headers` | see [docs/deploy.md](docs/deploy.md) | Cache rules, read by Netlify and Cloudflare. |

## Output and exit codes

`npm run build` prints one summary line on success. On failure it prints every problem at once and writes nothing:

```text
cards manifest is invalid:
  - creatives[0].end_date: unknown field
  - creatives[0].url: must be an https URL
```

| Exit code | Meaning |
|---|---|
| `0` | Built. |
| `1` | Invalid manifest, missing manifest or image, invalid JSON, size budget exceeded, or a bad flag. |

## How it works

1. `build/validate.js` checks the manifest and fills defaults. Unknown fields, impossible dates, duplicate ids and non-https links all fail.
2. `build/build.js` copies local images under content-hashed names, then bundles `src/` with esbuild, inlining the creatives as a constant.
3. In the browser, `p.js` finds every `[data-promo-slot]`, keeps the live creatives for each slot (slot, dates, sites, tags, not self-promoting, not already on the page, preferring a site no other slot links to), and renders the pick as a plain link card.

File and attribute names avoid the word "ad", because ad-block filter lists hide scripts and elements with names like `ads.js` or `ad-slot`.

## Limits

- **No hard caps.** It cannot stop a campaign at an exact impression or click count, because nothing counts centrally.
- **No usage billing.** No per-impression or per-click billing and no bot filtering. Sell flat-rate placements.
- **The editor is local only.** `npm run admin` runs on your machine and has no login. There is no hosted editor.
- **Changes need a build.** Editing a creative means a commit and a deploy. Browsers may keep the old `p.js` for up to 5 minutes, and serve it stale while refreshing for up to a day.
- **Measurement is client-side.** UTM tags always work. View and click events need an analytics tool on the host page (Google Analytics 4, Plausible, Umami, Fathom or Matomo built in, or any tool through a DOM event), and ad blockers may stop them.
- **Site lists match exact host names.** `example.com` does not match `blog.example.com`. A leading `www.` is ignored.

## Documentation

- [Card reference](docs/cards.md): every manifest field, local images, and selling a sponsorship.
- [Editor](docs/editor.md): the local `cards.json` editor, what it writes, and why it is safe to run.
- [Deploy](docs/deploy.md): Netlify, Cloudflare Workers and Cloudflare Pages, and the cache rules.
- [Measuring](docs/measuring.md): UTM tags, view and click events, and connecting an analytics tool.

## Development

```sh
npm test                 # vitest
npm test -- --coverage   # with coverage (80% threshold)
npm run lint             # ESLint
npm run build            # build dist/
```

CI runs lint, tests with coverage, and the build on every pull request and every push to `main`.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT, see [LICENSE](LICENSE).
