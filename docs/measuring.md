# Measuring

## UTM tags

Every card link gets:

| Parameter | Value |
|---|---|
| `utm_source` | The host page's name, without `www.` |
| `utm_medium` | `house` |
| `utm_campaign` | The creative's `id` |

Other query parameters and the hash are kept. When the creative's `url` already has a `utm_*` value, that value is kept, so a sponsor's own tracking still works.

UTM tags need no script on the host page: the destination site's analytics reads them.

## View and click events

The script sends two events:

| Event | When |
|---|---|
| `promo_view` | The card is at least 50% visible for 1 second while the tab is visible. Time in a background tab does not count. Once per card per page view. |
| `promo_click` | Each click on the card. A mouse click is sent when the button goes down, before the page navigates, and also counts a middle click that opens a new tab. A tap or a keyboard click is sent on the click. |

Each event carries the creative `id`, the `slot` name and the host `site`.

### Supported tools

When one of these tools is on the host page, the script sends each event to it. When several are present, it sends to all of them.

| Tool | Detected by | Call |
|---|---|---|
| Google Analytics 4 | `gtag` | `gtag('event', name, { promo_id, promo_slot, promo_site })` |
| Plausible | `plausible` | `plausible(name, { props: { id, slot, site } })` |
| Umami | `umami.track` | `umami.track(name, { id, slot, site })` |
| Fathom | `fathom.trackEvent` | `fathom.trackEvent('<name>: <id>')`, because Fathom events have no properties |
| Matomo | `_paq` | `_paq.push(['trackEvent', 'promo', name, id])` |

In Google Analytics 4, register `promo_id`, `promo_slot` and `promo_site` as custom dimensions to report on them. In Plausible, add `promo_view` and `promo_click` as custom event goals.

### Any other tool

Every event is also a DOM event that bubbles from the card: `promo:view` and `promo:click`, with `{ id, slot, site }` as `detail`. Listen on `document`:

```js
document.addEventListener('promo:click', (e) => {
  myAnalytics.track('promo_click', e.detail);
});
```

Add the listener before the cards render, for example in a script that runs before `p.js`.

Google Tag Manager users can push the same events to `dataLayer`:

```js
for (const name of ['promo:view', 'promo:click']) {
  document.addEventListener(name, (e) => {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: name.replace(':', '_'), ...e.detail });
  });
}
```

Without any tool or listener, nothing is sent and nothing breaks. A tool that throws does not stop the others.

## Reporting to a sponsor

For a flat-rate sponsorship, report `promo_view` and `promo_click` filtered by the sponsor's `id`. These are client-side numbers: ad blockers can stop analytics scripts, so treat them as a lower bound.
