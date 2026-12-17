const assert = require("node:assert");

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
require("../www/js/storage.js");
const S = global.GymStorage;
const origError = console.error;
console.error = () => {};
try {
  // Slot unico di recovery: la copia nuova sovrascrive la precedente.
  localStorage.setItem("gymtracker_abc_v3", "primo-corrotto");
  S.loadState();
  const key1 = S.getLastLoadError().recoveryKey;
  assert.equal(key1, "gymtracker_abc_corrupt_latest");
  localStorage.setItem("gymtracker_abc_v3", "secondo-corrotto");
  S.loadState();
  const key2 = S.getLastLoadError().recoveryKey;
  assert.equal(key2, key1, "stessa chiave di recovery: sovrascrittura");
  assert.equal(S.getRecoveryData(key2), "secondo-corrotto");

  // Anche eventuali vecchie copie timestamp vengono rimosse.
  localStorage.setItem("gymtracker_abc_corrupt_2026-01-01T00-00-00-000Z", "vecchia");
  localStorage.setItem("gymtracker_abc_v3", "terzo-corrotto");
  S.loadState();
  let recoveryKeys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith("gymtracker_abc_corrupt_")) recoveryKeys.push(k);
  }
  assert.deepEqual(recoveryKeys, ["gymtracker_abc_corrupt_latest"]);
  assert.equal(S.getRecoveryData("gymtracker_abc_corrupt_latest"), "terzo-corrotto");

  // Migrazione da v2 valido: v2 viene rimosso dopo il salvataggio v3.
  const seed = S.loadState();
  localStorage.clear();
  localStorage.setItem("gymtracker_abc_v2", JSON.stringify(seed));
  const migrated = S.loadState();
  assert.equal(migrated.schemaVersion, 4);
  assert.equal(localStorage.getItem("gymtracker_abc_v2"), null, "v2 vecchio rimosso");
  assert.ok(localStorage.getItem("gymtracker_abc_v3"), "v3 salvato");

  // Con v3 valido, un eventuale v2 residuo viene ripulito.
  localStorage.setItem("gymtracker_abc_v2", JSON.stringify(seed));
  S.loadState();
  assert.equal(localStorage.getItem("gymtracker_abc_v2"), null, "v2 residuo rimosso con v3 valido");
} finally {
  console.error = origError;
}
console.log("OK: storage recovery a slot unico, pulizia vecchie copie e v2 legacy");
