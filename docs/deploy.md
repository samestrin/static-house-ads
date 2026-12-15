# Deploy

Every host serves the same `dist/` folder, built by `npm run build`. The build leaves out the demo page. To publish the demo page, for example on a test site, build with `npm run build -- --demo`. The Netlify CLI runs the `netlify.toml` build before it deploys, so deploy a demo build with `netlify deploy --no-build --dir dist`.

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

`wrangler.jsonc` points at `dist` and runs `npm run build` before every `wrangler deploy` and `wrangler dev`, so a deploy never uploads an old build. Connect the repo with Workers Builds, or deploy from your machine:

```sh
npx wrangler deploy
```

## Cloudflare Pages

Create a Pages project from the repo with build command `npm run build` and output directory `dist`. No config file is needed.

## Any other static host

Upload `dist/` and set the two cache rules above in the host's own header settings.

## Custom domain

Serve the script from a domain you own, for example `promo.example.com`. A first-party name is less likely to be on a block list than a shared host name.
