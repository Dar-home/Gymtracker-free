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

// 1. Export con checksum FNV-1a 32 bit e data di esportazione
const state = S.loadState();
assert.equal(state.schemaVersion, 4);
const exported = JSON.parse(S.buildExportJsonString(state));
assert.equal(exported.app, "GymTracker ABC");
assert.equal(exported.version, 4);
assert.equal(exported.checksumAlgorithm, "fnv1a32");
assert.equal(typeof exported.exportedAt, "string");
assert.ok(!Number.isNaN(Date.parse(exported.exportedAt)), "exportedAt ISO valido");
assert.equal(typeof exported.checksum, "string");
assert.ok(/^fnv1a32:[0-9a-f]{8}$/.test(exported.checksum), "formato checksum fnv1a32");
assert.equal(exported.checksum, S.computeBackupChecksum(exported.data));
assert.equal(exported.data.routines.length, 3);

// 2. inspectBackup su backup valido: checksum verificato e data preservata
const rawValid = JSON.stringify(exported);
const inspected = S.inspectBackup(rawValid);
assert.equal(inspected.checksumStatus, "ok");
assert.equal(inspected.exportedAt, exported.exportedAt);
assert.equal(inspected.sourceVersion, 4);
assert.equal(inspected.migrated.routines.length, 3);
assert.equal(inspected.migrated.schemaVersion, 4);

// 3. Backup manomesso: il checksum non torna e viene rifiutato
const tampered = JSON.parse(rawValid);
tampered.data.prefs.weightStep = 5;
assert.throws(
  () => S.inspectBackup(JSON.stringify(tampered)),
  /Checksum non valido/
);

// 4. Backup legacy senza checksum: accettato con stato "legacy"
const legacy = JSON.parse(rawValid);
delete legacy.checksum;
delete legacy.checksumAlgorithm;
const legacyInspection = S.inspectBackup(JSON.stringify(legacy));
assert.equal(legacyInspection.checksumStatus, "legacy");
assert.equal(legacyInspection.migrated.routines.length, 3);

// 5. Strutture non valide rifiutate con errore esplicito
assert.throws(() => S.inspectBackup("{non json"), /Formato JSON non valido/);
assert.throws(() => S.inspectBackup("[]"), /Struttura JSON non valida/);
assert.throws(
  () => S.inspectBackup(JSON.stringify({ app: "GymTracker ABC", version: 3, data: { routines: [] } })),
  /schede mancanti/
);
assert.throws(
  () => S.inspectBackup(JSON.stringify({ data: { routines: [{ id: "r1", name: "A", exercises: [] }], history: "no" } })),
  /storico non valido/
);
assert.throws(
  () => S.inspectBackup(JSON.stringify({ data: { routines: [{ id: "r1", name: "A", exercises: [] }], drafts: [] } })),
  /bozze non valide/
);
assert.throws(
  () => S.inspectBackup(JSON.stringify({ data: { routines: [{ id: "r1", name: "A", exercises: [] }], prefs: [] } })),
  /preferenze non valide/
);

// 6. Round-trip: modifiche a storico/bozze conservate dopo export + inspect
state.history.push({
  id: "sess-test",
  dateISO: "2026-12-15T10:00:00.000Z",
  routineId: state.routines[0].id,
  routineName: state.routines[0].name,
  durationSec: 1800,
  totalSets: 3,
  totalVolume: 1800,
  best1RM: 80,
  note: "test",
  exercises: []
});
state.drafts[state.routines[0].id] = { exercises: {}, note: "bozza", updatedAt: Date.now() };
const roundTrip = S.inspectBackup(S.buildExportJsonString(state));
assert.equal(roundTrip.checksumStatus, "ok");
assert.equal(roundTrip.migrated.history.some(s => s.id === "sess-test"), true);
assert.equal(roundTrip.migrated.drafts[state.routines[0].id].note, "bozza");

// 7. L'auto-backup non viene accettato se il contenuto del checksum è alterato
const rawState = JSON.parse(JSON.stringify(state));
rawState.history[0].totalVolume += 1;
const badChecksum = S.computeBackupChecksum(state);
assert.notEqual(badChecksum, S.computeBackupChecksum(rawState));

console.log("backup_checksum_test: OK");
