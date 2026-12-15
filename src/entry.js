// Bundle entry. The build replaces __CREATIVES__ with the validated manifest.
/* global __CREATIVES__ */
import { run } from './main.js';
import { scriptBase } from './base.js';

// Captured now: document.currentScript is only set while this file first runs.
const base = scriptBase(document);

function go() {
  try {
    run({
      creatives: __CREATIVES__,
      doc: document,
      host: location.hostname,
      base,
      now: Date.now(),
      rng: Math.random,
    });
  } catch {
    // A promo failure must never break the host page.
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
else go();
