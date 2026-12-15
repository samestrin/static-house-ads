// Promo events go to every analytics tool found on the page, and to a DOM
// event any other tool can listen for. Missing or broken analytics never
// affect the page.

const VIEW_RATIO = 0.5;
const VIEW_DWELL_MS = 1000;
// Browsers can report the threshold crossing as a ratio just under 0.5.
const RATIO_SLACK = 0.001;

const isFn = (f) => typeof f === 'function';

// One sender per supported tool. Each checks the tool's global before use.
const TOOLS = [
  (w, name, p) => isFn(w.gtag) && w.gtag('event', name, { promo_id: p.id, promo_slot: p.slot, promo_site: p.site, transport_type: 'beacon' }),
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

// A mouse click is sent on pointerdown, so the request starts before the
// click navigates away. Touch waits for the click, because a touch
// pointerdown can be the start of a scroll. Keyboard clicks have detail 0.
export function trackClick(node, props) {
  let sentOnPress = false;
  node.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button > 1) return;
    sentOnPress = true;
    send(node, 'promo_click', props);
  });
  node.addEventListener('click', (e) => {
    const already = sentOnPress && e.detail > 0;
    sentOnPress = false;
    if (!already) send(node, 'promo_click', props);
  });
}

// One viewable impression: at least 50% of the unit in view for 1 second,
// counted only while the tab is visible.
export function trackView(node, props) {
  if (typeof IntersectionObserver !== 'function') return;
  const doc = node.ownerDocument;
  let timer = null;
  let inView = false;
  let done = false;

  const update = () => {
    if (done) return;
    if (inView && doc.visibilityState !== 'hidden') {
      if (timer === null) {
        timer = setTimeout(() => {
          done = true;
          observer.disconnect();
          doc.removeEventListener('visibilitychange', update);
          send(node, 'promo_view', props);
        }, VIEW_DWELL_MS);
      }
    } else if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      inView = entry.isIntersecting && entry.intersectionRatio >= VIEW_RATIO - RATIO_SLACK;
      update();
    },
    { threshold: [0, VIEW_RATIO - RATIO_SLACK, VIEW_RATIO] },
  );
  doc.addEventListener('visibilitychange', update);
  observer.observe(node);
}
