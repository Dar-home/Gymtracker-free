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

// 1. Primo avvio: stato di default + nuove preferenze
let st = S.loadState();
assert.equal(st.schemaVersion, 4);
assert.equal(st.routines.length, 3);
assert.equal(st.prefs.lastBackupAt, 0);
assert.equal(st.prefs.lastBackupReminderAt, 0);
assert.equal(st.prefs.weightStep, 2.5);
assert.equal(S.getLastLoadError(), null);

// 2. JSON corrotto: copia di recovery + stato di default, senza perdere il raw
localStorage.setItem("gymtracker_abc_v3", "{bad json");
st = S.loadState();
const err = S.getLastLoadError();
assert.ok(err, "lastLoadError atteso");
assert.equal(err.storageKey, "gymtracker_abc_v3");
assert.ok(err.recoveryKey, "recoveryKey attesa");
assert.equal(S.getRecoveryData(err.recoveryKey), "{bad json");
assert.equal(err.recoveredFromV2, false);
assert.equal(st.routines.length, 3);

// 3. v3 corrotto + v2 valido: recupero dal v2
const validPayload = JSON.parse(localStorage.getItem("gymtracker_abc_v3"));
localStorage.setItem("gymtracker_abc_v2", JSON.stringify(validPayload));
localStorage.setItem("gymtracker_abc_v3", "ancora rotto");
st = S.loadState();
assert.equal(S.getLastLoadError().recoveredFromV2, true);
assert.equal(st.routines.length, 3);
assert.equal(st.schemaVersion, 4);

// 4. Normalizzazione preferenze e weightStep
const withPrefs = JSON.parse(localStorage.getItem("gymtracker_abc_v3"));
withPrefs.prefs.weightStep = 1.25;
withPrefs.prefs.lastBackupAt = "123";
withPrefs.prefs.lastBackupReminderAt = "456";
localStorage.setItem("gymtracker_abc_v3", JSON.stringify(withPrefs));
st = S.loadState();
assert.equal(st.prefs.weightStep, 1.25);
assert.equal(st.prefs.lastBackupAt, 123);
assert.equal(st.prefs.lastBackupReminderAt, 456);
assert.equal(S.normalizeWeightStep(3), 2.5);
assert.equal(S.normalizeWeightStep("1.25"), 1.25);
assert.equal(S.normalizeWeightStep(""), 2.5);

// 5. Pruning: al massimo 3 copie di recovery
for (let i = 0; i < 6; i++) {
  localStorage.setItem("gymtracker_abc_v3", `rotto-${i}`);
  S.loadState();
}
const recoveryKeys = [];
for (let i = 0; i < localStorage.length; i++) {
  const key = localStorage.key(i);
  if (key && key.indexOf("gymtracker_abc_corrupt_") === 0) recoveryKeys.push(key);
}
assert.ok(recoveryKeys.length <= 3, `attese <=3 copie, trovate ${recoveryKeys.length}`);

// 6. saveState e export includono le nuove preferenze
st = S.loadState();
st.prefs.lastBackupAt = 999;
assert.equal(S.saveState(st), true);
const exported = S.buildExportJsonString(st);
assert.ok(exported.includes("lastBackupAt"));

console.log("OK: storage.js passa tutti i controlli (recovery, migrazione, prefs, pruning)");
