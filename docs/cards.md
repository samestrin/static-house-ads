# Card reference

`cards.json` lists every creative. The build checks it and fails with a list of every problem when anything is wrong.

## Example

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

## Fields

| Field | Required | Default | Notes |
|---|---|---|---|
| `id` | yes | | 1-64 letters, digits, `-`, `_`. Unique. Used as the UTM campaign. |
| `slots` | yes | | Slot names this creative may fill. |
| `url` | yes | | Must be `https`. |
| `title` | yes | | Plain text. |
| `tier` | no | `2` | Whole number, 0 or more. Lower wins. |
| `weight` | no | `1` | Number above 0. Share of draws within its tier. |
| `include_sites` | no | `[]` | Bare host names, matched exactly (`example.com` does not match `blog.example.com`). Empty means every site. `www.` is ignored. |
| `exclude_sites` | no | `[]` | Bare host names, matched exactly, like `include_sites`. |
| `tags` | no | `[]` | When set, the slot's `data-tags` must share at least one tag. Case is ignored. |
| `start_at`, `end_at` | no | none | ISO 8601 with a time zone. `start_at` is inclusive, `end_at` is exclusive. |
| `body`, `cta` | no | `""` | Plain text. Left out when empty. |
| `image` | no | none | An `https` URL, or a path under `assets/` in your copy of the repo. |
| `image_alt` | no | `""` | Empty means a decorative image. |
| `sponsored` | no | `false` | Adds `rel="sponsored"` and a visible "Sponsored" label. Use it for paid placements. |

Unknown fields fail the build, so a typo such as `end_date` cannot silently turn off a rule. Every field is rendered as text, never as HTML.

## Selection

For each slot, in page order:

1. Keep creatives that list the slot, are inside their dates, are allowed on this site, match the slot's tags, do not link to this site (a subdomain counts as the same site, either way round; two sibling subdomains such as `blog.example.com` and `shop.example.com` do not), and are not already on the page.
   Also drop creatives that link to a site another slot on this page already links to (same site rule as above). If that leaves nothing, keep them, so the slot is not left empty.
2. Keep only the lowest `tier` number among them.
3. Pick one at random by `weight`.

A slot with no match gets the `hidden` attribute and `display: none`.

## Local images

Put images in `assets/` and refer to them as `assets/<path>`. The build copies each one as `assets/<name>.<hash>.<ext>`, so hosts can cache images for a year and a changed image shows at once. A missing image fails the build. A local image needs the URL of `p.js`. If a tag manager loads the script and the script cannot find its own `<script>` tag, the card shows without its local image. Use an `https` image URL if that matters.

## Card markup

```html
<a class="shp-card" href="…" rel="noopener">
  <img class="shp-card__image" alt="…">          <!-- if the creative has an image -->
  <span class="shp-card__label">Sponsored</span> <!-- if sponsored: true -->
  <span class="shp-card__title">…</span>
  <span class="shp-card__body">…</span>
  <span class="shp-card__cta">…</span>
</a>
```

The script adds no styles. `public/index.html` has a small example stylesheet.

## Selling a sponsorship

Add the sponsor at `tier: 1` with `sponsored: true`, a `start_at` and an `end_at`. While the flight is live, it fills its slots ahead of your house creatives. Give a house creative `tier: 1` too, and the weights set the share of voice: sponsor `weight: 50` with house `weight: 50` gives the sponsor half of the draws for the first slot that can show it. When the flight ends, the house creatives return by themselves. Each page links to a site only once while another creative can fill the slot, so later slots on the same page go to other sites. A sponsor usually gets at most one slot per page, so sell the share per page, not per slot.

UTM values already in a sponsor's `url` are kept, so the sponsor's own reporting keeps working. See [measuring](measuring.md).
