# Deploy

Every host serves the same `dist/` folder, built by `npm run build`.

## Cache rules

Netlify and Cloudflare both read `dist/_headers`, copied from `public/_headers`:

| Path | Cache-Control | Effect |
|---|---|---|
| `/p.js` | `public, max-age=300, stale-while-revalidate=86400` | Browsers reuse the script for 5 minutes, then refresh it in the background. |
| `/assets/*` | `public, max-age=31536000, immutable` | Hashed images are cached for a year. |

## Netlify

`netlify.toml` sets the build command and the `dist` publish folder. Connect the repo in the Netlify dashboard, or run:

```sh
netlify init
```

Netlify's free plan meters bandwidth. A promo script is small, but a very busy set of sites can use up the free allowance.

## Cloudflare Workers (static assets)

`wrangler.jsonc` points at `dist`. Connect the repo with Workers Builds and set the build command to `npm run build`, or deploy from your machine:

```sh
npm run build && npx wrangler deploy
```

Run the build first: `wrangler deploy` uploads whatever is in `dist/`.

## Cloudflare Pages

Create a Pages project from the repo with build command `npm run build` and output directory `dist`. No config file is needed.

## Any other static host

Upload `dist/` and set the two cache rules above in the host's own header settings.

## Custom domain

Serve the script from a domain you own, for example `promo.example.com`. A first-party name is less likely to be on a block list than a shared host name.
