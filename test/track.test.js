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
  delete window.plausible;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('send', () => {
  it('passes the event to Plausible with props', () => {
    send('promo_click', PROPS);
    expect(window.plausible).toHaveBeenCalledWith('promo_click', { props: PROPS });
  });
  it('does nothing when Plausible is missing', () => {
    delete window.plausible;
    expect(() => send('promo_click', PROPS)).not.toThrow();
  });
  it('swallows errors thrown by Plausible', () => {
    window.plausible = () => {
      throw new Error('boom');
    };
    expect(() => send('promo_click', PROPS)).not.toThrow();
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
