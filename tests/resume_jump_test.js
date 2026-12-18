const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

class FakeStorage {
  constructor() { this.map = new Map(); }
  get length() { return this.map.size; }
  key(i) { return Array.from(this.map.keys())[i] ?? null; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(String(k), String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

global.window = global;
global.localStorage = new FakeStorage();
global.addEventListener = () => {};
global.document = {
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  body: { classList: { toggle: () => {} } },
  documentElement: null
};
require("../www/js/storage.js");
require("../www/js/coach.js");
require("../www/js/timers.js");
require("../www/js/app.js");

const A = global.GymApp;
assert.equal(typeof A.computeJumpScrollTop, "function", "computeJumpScrollTop esportata");

// 1. Primo esercizio: si posiziona sotto l'header sticky con margine 14px
const firstAbsTop = 462;
const headerH = 65;
const viewportH = 844;
const firstScroll = A.computeJumpScrollTop(firstAbsTop, headerH, viewportH, 9500, 14);
assert.equal(firstScroll, 383);
assert.equal(firstAbsTop - firstScroll, headerH + 14, "primo esercizio sotto l'header");

// 2. Ultimo esercizio con spazio sufficiente sotto: stessa posizione sotto l'header
const lastAbsTop = 10544;
const lastScroll = A.computeJumpScrollTop(lastAbsTop, headerH, viewportH, 11920, 14);
assert.equal(lastScroll, 10465);
assert.equal(lastAbsTop - lastScroll, headerH + 14, "ultimo esercizio sotto l'header");

// 3. Ultimo esercizio vicino al fondo documento: scroll limitato al massimo, esercizio visibile
const clampedScroll = A.computeJumpScrollTop(11000, headerH, viewportH, 11500, 14);
assert.equal(clampedScroll, 10656);
assert.ok(11000 - clampedScroll > headerH + 14, "elemento visibile ma non sopra l'header");

// 4. Elemento in cima: scroll mai negativo
assert.equal(A.computeJumpScrollTop(40, headerH, viewportH, 9500, 14), 0);
assert.equal(A.computeJumpScrollTop(-100, headerH, viewportH, 9500, 14), 0);

// 5. Gap mancante o non valido: default 14px
assert.equal(A.computeJumpScrollTop(462, 0, viewportH, 9500), 448);
assert.equal(A.computeJumpScrollTop(462, 0, viewportH, 9500, "x"), 448);

// 6. Documento corto: nessuno scroll
assert.equal(A.computeJumpScrollTop(100, headerH, viewportH, 500, 14), 0);

// 7. Input sporchi non producono NaN
const dirty = A.computeJumpScrollTop(undefined, undefined, undefined, undefined, undefined);
assert.ok(Number.isFinite(dirty) && dirty === 0);

// 8. CSS: overflow-x clip (con fallback hidden) per non rompere position: sticky dell'header
const html = fs.readFileSync(path.join(__dirname, "..", "www", "index.html"), "utf8");
assert.ok(/overflow-x:\s*hidden;\s*\/\*[^*]*\*\/\s*\r?\n\s*overflow-x:\s*clip;/.test(html), "fallback hidden + clip su html/body");
assert.ok(/\.app-header\s*\{[^}]*position:\s*sticky;/.test(html), "header sticky presente");

console.log("resume_jump_test: tutti i controlli superati");
