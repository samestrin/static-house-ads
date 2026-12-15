// DOM rendering. Every creative field is set as text or as a checked URL,
// never as HTML, so manifest content cannot inject script into a host page.

const UTM = ['utm_source', 'utm_medium', 'utm_campaign'];

export function withUtm(url, { source, campaign }) {
  const u = new URL(url);
  const values = [source, 'house', campaign];
  UTM.forEach((key, i) => {
    if (!u.searchParams.has(key)) u.searchParams.set(key, values[i]);
  });
  return u.href;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function checkedUrl(value, base, protocols) {
  const u = new URL(value, base);
  if (!protocols.includes(u.protocol)) throw new Error(`blocked URL protocol: ${u.protocol}`);
  return u.href;
}

export function renderCard(c, { host, base }) {
  const href = checkedUrl(c.url, base, ['https:']);
  const a = el('a', 'shp-card');
  a.href = withUtm(href, { source: host, campaign: c.id });
  a.rel = c.sponsored ? 'sponsored noopener' : 'noopener';

  if (c.image) {
    const img = el('img', 'shp-card__image');
    img.src = checkedUrl(c.image, base, ['https:', 'http:']);
    img.alt = c.image_alt || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    a.append(img);
  }
  if (c.sponsored) a.append(el('span', 'shp-card__label', 'Sponsored'));
  a.append(el('span', 'shp-card__title', c.title));
  if (c.body) a.append(el('span', 'shp-card__body', c.body));
  if (c.cta) a.append(el('span', 'shp-card__cta', c.cta));
  return a;
}

export function fillSlot(slot, card, id) {
  slot.replaceChildren(card);
  slot.dataset.promoId = id;
  slot.hidden = false;
  slot.style.removeProperty('display');
}

// `hidden` alone loses to any host CSS that sets `display` on the slot.
export function collapseSlot(slot) {
  slot.replaceChildren();
  slot.hidden = true;
  slot.style.setProperty('display', 'none', 'important');
}
