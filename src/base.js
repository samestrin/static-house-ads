// The script URL, used to resolve local images. Tag managers often insert
// p.js in a way that leaves document.currentScript empty, so fall back to
// finding the <script> tag whose path ends in /p.js.
export function scriptBase(doc) {
  if (doc.currentScript && doc.currentScript.src) return doc.currentScript.src;
  for (const s of [...doc.querySelectorAll('script[src]')].reverse()) {
    try {
      if (new URL(s.src, doc.baseURI).pathname.endsWith('/p.js')) return s.src;
    } catch {
      // A malformed src is not this script.
    }
  }
  return null;
}
