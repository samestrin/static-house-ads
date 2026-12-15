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
  fire(ratio) {
    this.cb([{ target: this.target, isIntersecting: ratio > 0, intersectionRatio: ratio }]);
  }
}

beforeEach(() => {
  observers = [];
  window.plausible = vi.fn();
  vi.useFakeTimers();
});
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

describe('trackView', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', FakeObserver));

  it('sends promo_view once after 1 s at 50% or more in view', () => {
    const node = document.createElement('div');
    trackView(node, PROPS);
    const ob = observers[0];
    expect(ob.opts.threshold).toEqual([0, 0.5]);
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
});
