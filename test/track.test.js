// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { send, trackClick, trackView } from '../src/track.js';

const PROPS = { id: 'house-b', slot: 'sidebar', site: 'site-a.dev' };

let observers;
class FakeObserver {
  constructor(cb, opts) {
    this.cb = cb;
    this.opts = opts;
    this.disconnected = false;
    observers.push(this);
  }
  observe(target) {
    this.target = target;
  }
  disconnect() {
    this.disconnected = true;
  }
  fire(...ratios) {
    this.cb(ratios.map((r) => ({ target: this.target, isIntersecting: r > 0, intersectionRatio: r })));
  }
}

beforeEach(() => {
  observers = [];
  window.plausible = vi.fn();
  vi.useFakeTimers();
});
// Each visibility test gets its own document, so listeners left by earlier
// tests cannot react to its visibility changes.
const setVisibility = (state, doc) => {
  Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => state });
  doc.dispatchEvent(new Event('visibilitychange'));
};
const freshDoc = () => document.implementation.createHTMLDocument();

afterEach(() => {
  for (const k of ['plausible', 'gtag', 'umami', 'fathom', '_paq']) delete window[k];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('send', () => {
  const node = () => document.createElement('a');

  it('fires a bubbling promo:<event> DOM event with the props as detail', () => {
    const parent = document.createElement('div');
    const a = node();
    parent.append(a);
    const seen = vi.fn();
    parent.addEventListener('promo:click', (e) => seen(e.detail, e.target));
    send(a, 'promo_click', PROPS);
    expect(seen).toHaveBeenCalledWith(PROPS, a);
  });

  it('passes the event to Plausible with props', () => {
    send(node(), 'promo_click', PROPS);
    expect(window.plausible).toHaveBeenCalledWith('promo_click', { props: PROPS });
  });

  it('passes the event to Google Analytics 4 through gtag', () => {
    window.gtag = vi.fn();
    send(node(), 'promo_view', PROPS);
    expect(window.gtag).toHaveBeenCalledWith('event', 'promo_view', {
      promo_id: 'house-b',
      promo_slot: 'sidebar',
      promo_site: 'site-a.dev',
      transport_type: 'beacon',
    });
  });

  it('passes the event to Umami', () => {
    window.umami = { track: vi.fn() };
    send(node(), 'promo_click', PROPS);
    expect(window.umami.track).toHaveBeenCalledWith('promo_click', PROPS);
  });

  it('passes the event to Fathom with the creative id in the name', () => {
    window.fathom = { trackEvent: vi.fn() };
    send(node(), 'promo_click', PROPS);
    expect(window.fathom.trackEvent).toHaveBeenCalledWith('promo_click: house-b');
  });

  it('passes the event to Matomo', () => {
    window._paq = { push: vi.fn() };
    send(node(), 'promo_view', PROPS);
    expect(window._paq.push).toHaveBeenCalledWith(['trackEvent', 'promo', 'promo_view', 'house-b']);
  });

  it('sends to every tool on the page', () => {
    window.gtag = vi.fn();
    window.umami = { track: vi.fn() };
    send(node(), 'promo_click', PROPS);
    expect(window.plausible).toHaveBeenCalledTimes(1);
    expect(window.gtag).toHaveBeenCalledTimes(1);
    expect(window.umami.track).toHaveBeenCalledTimes(1);
  });

  it('does nothing when no tool is on the page', () => {
    delete window.plausible;
    expect(() => send(node(), 'promo_click', PROPS)).not.toThrow();
  });

  it('keeps going when one tool throws', () => {
    window.plausible = () => {
      throw new Error('boom');
    };
    window.gtag = vi.fn();
    const a = node();
    const seen = vi.fn();
    a.addEventListener('promo:click', seen);
    expect(() => send(a, 'promo_click', PROPS)).not.toThrow();
    expect(window.gtag).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('asks GA4 to send with a beacon so a click survives navigation', () => {
    window.gtag = vi.fn();
    send(node(), 'promo_click', PROPS);
    expect(window.gtag.mock.calls[0][2].transport_type).toBe('beacon');
  });

  it('ignores tool globals of the wrong shape', () => {
    window.plausible = 'not a function';
    window.umami = {};
    window.fathom = 5;
    window._paq = null;
    expect(() => send(node(), 'promo_click', PROPS)).not.toThrow();
  });
});

describe('trackClick', () => {
  it('sends promo_click on every click', () => {
    const a = document.createElement('a');
    trackClick(a, PROPS);
    a.dispatchEvent(new MouseEvent('click'));
    a.dispatchEvent(new MouseEvent('click'));
    expect(window.plausible).toHaveBeenCalledTimes(2);
    expect(window.plausible).toHaveBeenCalledWith('promo_click', { props: PROPS });
  });
});

describe('trackClick timing', () => {
  const mouseDown = (button = 0) => new PointerEvent('pointerdown', { pointerType: 'mouse', button, bubbles: true });

  it('sends on mouse pointerdown, before the click starts navigation, and only once', () => {
    const a = document.createElement('a');
    trackClick(a, PROPS);
    a.dispatchEvent(mouseDown());
    expect(window.plausible).toHaveBeenCalledTimes(1);
    a.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('counts a middle click, which opens a new tab and fires no click event', () => {
    const a = document.createElement('a');
    trackClick(a, PROPS);
    a.dispatchEvent(mouseDown(1));
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('ignores a right-button pointerdown', () => {
    const a = document.createElement('a');
    trackClick(a, PROPS);
    a.dispatchEvent(mouseDown(2));
    expect(window.plausible).not.toHaveBeenCalled();
  });

  it('does not count a touch pointerdown, which may be a scroll; the tap click counts', () => {
    const a = document.createElement('a');
    trackClick(a, PROPS);
    a.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', button: 0 }));
    expect(window.plausible).not.toHaveBeenCalled();
    a.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('counts a keyboard click even after an earlier mouse press that did not click', () => {
    const a = document.createElement('a');
    trackClick(a, PROPS);
    a.dispatchEvent(mouseDown());
    a.dispatchEvent(new MouseEvent('click', { detail: 0 }));
    expect(window.plausible).toHaveBeenCalledTimes(2);
  });
});

describe('trackView', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', FakeObserver));

  it('sends promo_view once after 1 s at 50% or more in view', () => {
    const node = document.createElement('div');
    trackView(node, PROPS);
    const ob = observers[0];
    expect(ob.opts.threshold).toEqual([0, 0.499, 0.5]);
    ob.fire(0.6);
    vi.advanceTimersByTime(999);
    expect(window.plausible).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(window.plausible).toHaveBeenCalledWith('promo_view', { props: PROPS });
    expect(ob.disconnected).toBe(true);
  });

  it('does not count a unit that leaves view before 1 s', () => {
    const node = document.createElement('div');
    trackView(node, PROPS);
    const ob = observers[0];
    ob.fire(0.6);
    vi.advanceTimersByTime(500);
    ob.fire(0.2);
    vi.advanceTimersByTime(5000);
    expect(window.plausible).not.toHaveBeenCalled();
    ob.fire(0.5);
    vi.advanceTimersByTime(1000);
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('ignores a unit below 50% in view', () => {
    const node = document.createElement('div');
    trackView(node, PROPS);
    observers[0].fire(0.49);
    vi.advanceTimersByTime(5000);
    expect(window.plausible).not.toHaveBeenCalled();
  });

  it('does nothing when IntersectionObserver is missing', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    expect(() => trackView(document.createElement('div'), PROPS)).not.toThrow();
    expect(window.plausible).not.toHaveBeenCalled();
  });

  it('reads the last entry when the observer batches several', () => {
    const node = document.createElement('div');
    trackView(node, PROPS);
    observers[0].fire(0.6, 0.1);
    vi.advanceTimersByTime(2000);
    expect(window.plausible).not.toHaveBeenCalled();
    observers[0].fire(0.1, 0.6);
    vi.advanceTimersByTime(1000);
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('counts a ratio reported just under 50% at the threshold', () => {
    const node = document.createElement('div');
    trackView(node, PROPS);
    observers[0].fire(0.4999);
    vi.advanceTimersByTime(1000);
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('does not count time while the tab is hidden', () => {
    const doc = freshDoc();
    const node = doc.createElement('div');
    trackView(node, PROPS);
    observers[0].fire(0.6);
    vi.advanceTimersByTime(500);
    setVisibility('hidden', doc);
    vi.advanceTimersByTime(5000);
    expect(window.plausible).not.toHaveBeenCalled();
    setVisibility('visible', doc);
    vi.advanceTimersByTime(999);
    expect(window.plausible).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('does not start the timer in a tab that loads hidden', () => {
    const doc = freshDoc();
    setVisibility('hidden', doc);
    const node = doc.createElement('div');
    trackView(node, PROPS);
    observers[0].fire(0.9);
    vi.advanceTimersByTime(5000);
    expect(window.plausible).not.toHaveBeenCalled();
  });

  it('does not restart on visible when the unit is out of view, and sends only once', () => {
    const doc = freshDoc();
    const node = doc.createElement('div');
    trackView(node, PROPS);
    observers[0].fire(0.6);
    vi.advanceTimersByTime(1000);
    setVisibility('hidden', doc);
    setVisibility('visible', doc);
    vi.advanceTimersByTime(5000);
    expect(window.plausible).toHaveBeenCalledTimes(1);
    const other = doc.createElement('div');
    trackView(other, PROPS);
    observers[1].fire(0.1);
    setVisibility('visible', doc);
    vi.advanceTimersByTime(5000);
    expect(window.plausible).toHaveBeenCalledTimes(1);
  });

  it('does not count a unit that slides from just under 50% to well under it', () => {
    const node = document.createElement('div');
    trackView(node, PROPS);
    observers[0].fire(0.6);
    vi.advanceTimersByTime(500);
    observers[0].fire(0.4995);
    observers[0].fire(0.3);
    vi.advanceTimersByTime(5000);
    expect(window.plausible).not.toHaveBeenCalled();
  });
});
