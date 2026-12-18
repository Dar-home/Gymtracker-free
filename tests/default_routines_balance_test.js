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

let pass = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) pass++;
  else fails.push(msg);
}

const routines = S.getDefaultRoutines();
const catalog = new Map(S.getDefaultCatalog().map(c => [c.id, c]));
ok(routines.length === 3, "3 schede predefinite A-B-C");

const expected = {
  routine_a: { count: 10, sets: 32 },
  routine_b: { count: 9, sets: 30 },
  routine_c: { count: 10, sets: 31 }
};

const weekly = {};
const allIds = new Set();
for (const r of routines) {
  const exs = r.exercises;
  ok(exs.length === expected[r.id].count, `${r.id}: ${expected[r.id].count} esercizi (trovati ${exs.length})`);
  const totalSets = exs.reduce((a, e) => a + e.sets, 0);
  ok(totalSets === expected[r.id].sets, `${r.id}: ${expected[r.id].sets} serie totali (trovate ${totalSets})`);
  const ssPositions = new Map();
  exs.forEach((ex, idx) => {
    ok(!allIds.has(ex.id), `id esercizio univoco: ${ex.id}`);
    allIds.add(ex.id);
    const cat = catalog.get(ex.catalogId);
    ok(Boolean(cat), `${r.id}/${ex.id}: catalogId ${ex.catalogId} presente`);
    if (cat) {
      ok(ex.name === cat.name, `${r.id}/${ex.id}: nome allineato al catalogo`);
      ok(ex.muscleGroup === cat.muscleGroup, `${r.id}/${ex.id}: gruppo muscolare allineato al catalogo`);
    }
    ok(ex.sets >= 1 && ex.restSec >= 10, `${r.id}/${ex.id}: serie e recupero validi`);
    weekly[ex.muscleGroup] = (weekly[ex.muscleGroup] || 0) + ex.sets;
    if (ex.supersetGroupId) {
      if (!ssPositions.has(ex.supersetGroupId)) ssPositions.set(ex.supersetGroupId, []);
      ssPositions.get(ex.supersetGroupId).push(idx);
    }
  });
  for (const [gid, pos] of ssPositions) {
    ok(pos.length === 2 && pos[1] === pos[0] + 1, `${r.id}/${gid}: superserie formata da 2 esercizi adiacenti`);
  }
}

// Copertura completa e almeno MEV settimanale per ogni gruppo muscolare
for (const [group, lm] of Object.entries(S.WEEKLY_VOLUME_LANDMARKS)) {
  if (group === "Altro") continue;
  const total = weekly[group] || 0;
  ok(total >= lm.mev, `${group}: ${total} serie dirette/settimana >= MEV ${lm.mev}`);
}

// Esercizi aggiunti per il riequilibrio
const byId = id => routines.find(r => r.id === id);
const hasExercise = (rid, catalogId) => byId(rid).exercises.some(e => e.catalogId === catalogId);
ok(hasExercise("routine_b", "cat_leg_curl"), "Giorno B include Leg Curl");
ok(hasExercise("routine_a", "cat_calf"), "Giorno A include Calf");
ok(hasExercise("routine_c", "cat_crunch"), "Giorno C include Crunch/Core");
ok((weekly.Core || 0) >= S.WEEKLY_VOLUME_LANDMARKS.Core.mev, "Core settimanale >= MEV");
ok((weekly.Polpacci || 0) >= S.WEEKLY_VOLUME_LANDMARKS.Polpacci.mev, "Polpacci settimanali >= MEV");
ok((weekly["Femorali/Glutei"] || 0) >= S.WEEKLY_VOLUME_LANDMARKS["Femorali/Glutei"].mev, "Femorali/Glutei settimanali >= MEV");
ok(byId("routine_b").exercises.filter(e => e.muscleGroup === "Femorali/Glutei").length === 1, "Giorno B ha lavoro diretto sui femorali/glutei");

if (fails.length) {
  console.error(`FAIL: ${fails.length} controlli falliti su ${pass + fails.length}`);
  fails.forEach(f => console.error(" - " + f));
  process.exit(1);
}
console.log(`OK: ${pass} controlli superati, 0 falliti`);
