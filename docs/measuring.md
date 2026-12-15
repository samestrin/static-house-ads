# Measuring

## UTM tags

Every card link gets:

| Parameter | Value |
|---|---|
| `utm_source` | The host page's name, without `www.` |
| `utm_medium` | `house` |
| `utm_campaign` | The creative's `id` |

Other query parameters and the hash are kept. When the creative's `url` already has a `utm_*` value, that value is kept, so a sponsor's own tracking still works.

## Plausible events

When the host page loads [Plausible](https://plausible.io), the script also sends:

| Event | When |
|---|---|
| `promo_view` | The card is at least 50% visible for 1 second. Once per card per page view. |
| `promo_click` | Each click on the card. |

Both carry `id`, `slot` and `site` as props. Add them as custom event goals in Plausible to see them. Without Plausible, nothing is sent and nothing breaks.

## Reporting to a sponsor

For a flat-rate sponsorship, export the `promo_view` and `promo_click` goals filtered by the sponsor's `id`. These are client-side numbers: ad blockers can stop Plausible, so treat them as a lower bound.
