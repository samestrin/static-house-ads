// Promo events go to every analytics tool found on the page, and to a DOM
// event any other tool can listen for. Missing or broken analytics never
// affect the page.

const VIEW_RATIO = 0.5;
const VIEW_DWELL_MS = 1000;

const isFn = (f) => typeof f === 'function';

// One sender per supported tool. Each checks the tool's global before use.
const TOOLS = [
  (w, name, p) => isFn(w.gtag) && w.gtag('event', name, { promo_id: p.id, promo_slot: p.slot, promo_site: p.site }),
  (w, name, p) => isFn(w.plausible) && w.plausible(name, { props: p }),
  (w, name, p) => isFn(w.umami?.track) && w.umami.track(name, p),
  (w, name, p) => isFn(w.fathom?.trackEvent) && w.fathom.trackEvent(`${name}: ${p.id}`),
  (w, name, p) => isFn(w._paq?.push) && w._paq.push(['trackEvent', 'promo', name, p.id]),
];

export function send(node, name, props) {
  const attempts = [
    () => node.dispatchEvent(new CustomEvent(`promo:${name.replace(/^promo_/, '')}`, { bubbles: true, detail: props })),
    ...TOOLS.map((tool) => () => tool(window, name, props)),
  ];
  for (const attempt of attempts) {
    try {
      attempt();
    } catch {
      // One broken tool must not stop the others or break the page.
    }
  }
}

export function trackClick(node, props) {
  node.addEventListener('click', () => send(node, 'promo_click', props));
}

// One viewable impression: at least 50% of the unit in view for 1 second.
export function trackView(node, props) {
  if (typeof IntersectionObserver !== 'function') return;
  let timer = null;
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= VIEW_RATIO) {
        if (timer === null) {
          timer = setTimeout(() => {
            observer.disconnect();
            send(node, 'promo_view', props);
          }, VIEW_DWELL_MS);
        }
      } else if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
    { threshold: [0, VIEW_RATIO] },
  );
  observer.observe(node);
}
