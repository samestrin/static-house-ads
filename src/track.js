// Optional Plausible events. Missing or broken analytics never affect the page.

const VIEW_RATIO = 0.5;
const VIEW_DWELL_MS = 1000;

export function send(name, props) {
  try {
    if (typeof window.plausible === 'function') window.plausible(name, { props });
  } catch {
    // Analytics must never break the host page.
  }
}

export function trackClick(node, props) {
  node.addEventListener('click', () => send('promo_click', props));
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
            send('promo_view', props);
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
