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

// 1. Default: protezione modifiche attiva
assert.equal(S.getDefaultPrefs().holdToEdit, true);

// 2. Stato esistente senza preferenza: normalizzata a true
let st = S.loadState();
delete st.prefs.holdToEdit;
localStorage.setItem("gymtracker_abc_v3", JSON.stringify(st));
st = S.loadState();
assert.equal(st.prefs.holdToEdit, true);

// 3. Scelta esplicita disattivata preservata dopo salvataggio e ricarica
st.prefs.holdToEdit = false;
localStorage.setItem("gymtracker_abc_v3", JSON.stringify(st));
st = S.loadState();
assert.equal(st.prefs.holdToEdit, false);

// 4. Valori non booleani non disattivano la protezione per errore
st.prefs.holdToEdit = "false";
localStorage.setItem("gymtracker_abc_v3", JSON.stringify(st));
st = S.loadState();
assert.equal(st.prefs.holdToEdit, true);

// 5. Scelta esplicita attivata preservata
st.prefs.holdToEdit = true;
localStorage.setItem("gymtracker_abc_v3", JSON.stringify(st));
st = S.loadState();
assert.equal(st.prefs.holdToEdit, true);

console.log("prefs_hold_edit_test: OK");
