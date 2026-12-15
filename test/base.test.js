// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { scriptBase } from '../src/base.js';

function docWith(...srcs) {
  const doc = document.implementation.createHTMLDocument();
  for (const src of srcs) {
    const s = doc.createElement('script');
    s.setAttribute('src', src);
    doc.head.append(s);
  }
  return doc;
}

describe('scriptBase', () => {
  it('uses document.currentScript when it is set', () => {
    const doc = docWith('https://other.example/x.js');
    Object.defineProperty(doc, 'currentScript', { value: { src: 'https://promo.example/p.js' } });
    expect(scriptBase(doc)).toBe('https://promo.example/p.js');
  });

  it('finds its own script tag when a tag manager leaves currentScript empty', () => {
    const doc = docWith('https://gtm.example/gtm.js', 'https://promo.example/p.js?v=2');
    expect(scriptBase(doc)).toBe('https://promo.example/p.js?v=2');
  });

  it('does not match a script whose name only ends in p.js', () => {
    const doc = docWith('https://cdn.example/jquery-ui-p.js', 'https://cdn.example/map.js');
    expect(scriptBase(doc)).toBeNull();
  });

  it('returns null when it cannot find itself', () => {
    expect(scriptBase(docWith())).toBeNull();
  });
});
