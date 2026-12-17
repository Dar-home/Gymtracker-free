class FakeStorage {
  constructor() { this.map = new Map(); }
  get length() { return this.map.size; }
  key(i) { return Array.from(this.map.keys())[i] ?? null; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(String(k), String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

globalThis.window = globalThis;
globalThis.localStorage = new FakeStorage();
require("../www/js/storage.js");
require("../www/js/coach.js");
const S = globalThis.GymStorage;
const C = globalThis.GymCoach;

let pass = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) pass++;
  else fails.push(msg);
}

// 1. Normalizzazione peso massimo
ok(S.normalizeMaxWeight("") === null, "vuoto = nessun limite");
ok(S.normalizeMaxWeight(null) === null, "null = nessun limite");
ok(S.normalizeMaxWeight(0) === null, "0 = nessun limite");
ok(S.normalizeMaxWeight(-5) === null, "negativo = nessun limite");
ok(S.normalizeMaxWeight("100") === 100, "stringa 100 -> 100");
ok(S.normalizeMaxWeight("100,5") === 100.5, "virgola decimale -> 100.5");
ok(S.normalizeMaxWeight(99999) === 2000, "cap massimo 2000 kg");
ok(S.normalizeMaxWeight("abc") === null, "testo non valido -> null");

// 2. Default: Lat Machine (presa avanti) = 100 kg, vuoto per gli altri
const st = S.loadState();
ok(st.schemaVersion === 4, "schemaVersion 4");
const latCat = st.catalog.find(c => c.id === "cat_lat_machine");
ok(latCat && latCat.maxWeight === 100, "catalogo: Lat Machine default 100 kg");
const highRowCat = st.catalog.find(c => c.id === "cat_high_row");
ok(highRowCat && S.getExerciseMaxWeight(highRowCat) === null, "catalogo: High Row (o Lat Machine) senza limite");
const allRoutines = st.routines.flatMap(r => r.exercises || []);
const latEx = allRoutines.find(e => e.catalogId === "cat_lat_machine");
ok(latEx && latEx.maxWeight === 100, "esercizio Lat Machine migrato/creato con max 100");
const otherEx = allRoutines.find(e => e.catalogId === "cat_leg_press");
ok(otherEx && S.getExerciseMaxWeight(otherEx) === null, "altri esercizi senza limite");

// 3. getExerciseMaxWeight: override esplicito, anche null, vince sul default
ok(S.getExerciseMaxWeight({ name: "Lat Machine (presa avanti)" }) === 100, "fallback nome Lat Machine = 100");
ok(S.getExerciseMaxWeight({ name: "Lat Machine (presa avanti)", maxWeight: null }) === null, "null esplicito = nessun limite");
ok(S.getExerciseMaxWeight({ name: "Lat Machine (presa avanti)", maxWeight: 120 }) === 120, "override esplicito 120");
ok(S.getExerciseMaxWeight({ name: "High Row (o Lat Machine)", maxWeight: undefined }) === null, "High Row non eredita 100");
ok(S.getExerciseMaxWeight({ catalogId: "cat_lat_machine", name: "Lat" }) === 100, "catalogId lat = 100");

// 4. Migrazione da stato v3 senza campo maxWeight
const legacy = JSON.parse(JSON.stringify(st));
legacy.schemaVersion = 3;
legacy.catalog.forEach(c => { delete c.maxWeight; });
legacy.routines.forEach(r => (r.exercises || []).forEach(e => { delete e.maxWeight; }));
// override esplicito null su una Lat Machine: deve restare senza limite
const legacyCustomLat = legacy.routines[0].exercises.find(e => e.catalogId === "cat_leg_press");
if (legacyCustomLat) {
  legacyCustomLat.name = "Lat Machine (presa avanti)";
  legacyCustomLat.catalogId = "cat_lat_machine";
  legacyCustomLat.maxWeight = null;
}
const migrated = S.migrateState(legacy);
ok(migrated.schemaVersion === 4, "migrazione v3 -> v4");
const mCatLat = migrated.catalog.find(c => c.id === "cat_lat_machine");
ok(mCatLat && mCatLat.maxWeight === 100, "migrazione catalogo Lat = 100");
const mCatHr = migrated.catalog.find(c => c.id === "cat_high_row");
ok(mCatHr && S.getExerciseMaxWeight(mCatHr) === null, "migrazione catalogo High Row senza limite");
ok(migrated.routines[0].exercises.some(e => e.catalogId === "cat_lat_machine" && e.maxWeight === 100), "migrazione esercizio Lat = 100");
if (legacyCustomLat) {
  ok(migrated.routines[0].exercises.some(e => e.catalogId === "cat_lat_machine" && e.maxWeight === null), "override esplicito null preservato in migrazione");
}

// 5. Sync su schede collegate
const syncState = {
  catalog: [{ id: "cat_lat_machine", name: "Lat Machine (presa avanti)", muscleGroup: "Schiena", maxWeight: 100 }],
  routines: [
    { id: "r1", exercises: [{ id: "e1", catalogId: "cat_lat_machine", name: "Lat Machine (presa avanti)", maxWeight: 100 }] },
    { id: "r2", exercises: [{ id: "e2", catalogId: "cat_lat_machine", name: "Lat Machine (presa avanti)", maxWeight: 100 }, { id: "e3", catalogId: "cat_leg_press", name: "Leg Press" }] }
  ],
  history: [{ id: "h1", exercises: [{ catalogId: "cat_lat_machine", name: "Lat Machine (presa avanti)", maxWeight: 100 }] }]
};
const updated = S.syncExerciseMaxWeight(syncState, syncState.routines[0].exercises[0], 120);
ok(updated === 2, "sync aggiorna 2 esercizi nelle schede");
ok(syncState.catalog[0].maxWeight === 120, "sync aggiorna catalogo");
ok(syncState.routines[1].exercises[0].maxWeight === 120, "sync aggiorna altra scheda");
ok(syncState.history[0].exercises[0].maxWeight === 100, "sync non altera lo storico");
ok(S.getExerciseMaxWeight(syncState.routines[1].exercises[1]) === null, "sync non tocca esercizi non collegati");
S.syncExerciseMaxWeight(syncState, syncState.routines[0].exercises[0], null);
ok(syncState.catalog[0].maxWeight === null && syncState.routines[1].exercises[0].maxWeight === null, "sync con vuoto rimuove il limite");

// 6. Catalogo CSV e JSON con peso massimo
const sample = [
  { id: "c1", name: "Lat Machine (presa avanti)", muscleGroup: "Schiena", defaultStimulus: "Forza", defaultRestSec: 150, weightStep: 5, maxWeight: 100, note: "Testa i 90 kg" },
  { id: "c2", name: "Leg Press", muscleGroup: "Quadricipiti", defaultStimulus: "Forza", defaultRestSec: 180, weightStep: 10, note: "" }
];
const csv = S.buildCatalogCsv(sample);
ok(csv.split(/\r?\n/)[0].includes("Peso massimo (kg)"), "CSV header include Peso massimo (kg)");
const parsedCsv = S.parseCatalogText(csv);
const pLat = parsedCsv.items.find(x => x.name === "Lat Machine (presa avanti)");
const pLeg = parsedCsv.items.find(x => x.name === "Leg Press");
ok(pLat && pLat.maxWeight === 100, "CSV roundtrip Lat max 100");
ok(pLeg && pLeg.maxWeight === null, "CSV roundtrip Leg Press senza limite");
const customHeader = S.parseCatalogText("Nome;Gruppo muscolare;Stimolo;Recupero (s);Peso massimo (kg)\r\nChest Press;Petto;Forza;120;80\r\nCurl;Bicipiti;Ipertrofia;60;\r\n");
ok(customHeader.items.find(x => x.name === "Chest Press").maxWeight === 80, "CSV header italiano Peso massimo (kg)");
ok(customHeader.items.find(x => x.name === "Curl").maxWeight === null, "CSV cella vuota = nessun limite");
const oldCsv = S.parseCatalogText("Nome;Gruppo muscolare;Stimolo;Recupero (s);Note\r\nLeg Press;Quadricipiti;Forza;180;Vecchio formato\r\n");
ok(oldCsv.items[0].maxWeight === null, "CSV senza colonna maxWeight compatibile");
const jsonImp = S.parseCatalogText(JSON.stringify([{ name: "Alzate", muscleGroup: "Spalle", pesoMassimo: 25 }]));
ok(jsonImp.items[0].maxWeight === 25, "JSON import: pesoMassimo");
const jsonImp2 = S.parseCatalogText(JSON.stringify([{ name: "Calf", muscleGroup: "Polpacci", maxWeightKg: "60,5" }]));
ok(jsonImp2.items[0].maxWeight === 60.5, "JSON import: maxWeightKg con virgola");

// 7. Backup export/import conserva maxWeight
const exportRaw = S.buildExportJsonString(st);
const inspected = S.inspectBackup(exportRaw);
const bLat = inspected.migrated.routines.flatMap(r => r.exercises || []).find(e => e.catalogId === "cat_lat_machine");
ok(bLat && bLat.maxWeight === 100, "backup conserva maxWeight esercizio");
ok(inspected.migrated.catalog.find(c => c.id === "cat_lat_machine").maxWeight === 100, "backup conserva maxWeight catalogo");

// 8. Coach: al limite max consiglia Ipertrofia e alternative, mai aumenti oltre il max
const prefs = S.getDefaultPrefs();
function ctxFactory(over) {
  return Object.assign({
    ex: {
      id: "e1",
      name: "Lat Machine (presa avanti)",
      muscleGroup: "Schiena",
      focus: "Forza",
      stimulus: "Forza",
      sets: 4,
      repsTarget: "5–7",
      restSec: 150,
      defaultWeight: 90,
      maxWeight: 100
    },
    plannedSets: 4,
    sessionMuscleSets: 4,
    prefs,
    recentHistory: []
  }, over);
}
function maxActionWeight(r) {
  let max = 0;
  const scan = v => {
    const n = S.parseNum(v);
    if (n > max) max = n;
  };
  if (r.suggestedWeight != null) scan(r.suggestedWeight);
  (r.suggestedSets || []).forEach(s => scan(s.weight));
  (r.actions || []).forEach(a => {
    const p = a.payload || {};
    if (p.weight != null) scan(p.weight);
    (p.sets || []).forEach(s => { if (s && s.weight != null) scan(s.weight); });
  });
  return max;
}

{
  const done = [{ weight: 100, reps: 6, rir: "1" }, { weight: 100, reps: 6, rir: "1" }, { weight: 100, reps: 5, rir: "1" }];
  const r = C.evaluateExercise(ctxFactory({ lastInfo: { sets: done } }));
  ok(r && r.limitReached === true, "coach limite segnalato al raggiungimento");
  ok(r && r.action === "maintain", "coach al limite non aumenta il carico");
  ok(r && r.facts.limitActive === true && r.facts.maxWeight === 100, "facts limite attivo");
  ok(r && /Ipertrofia/.test(r.title), "titolo consiglia Ipertrofia");
  ok(r && r.actions.some(a => a.type === "switch_stimulus"), "azione 1-click switch stimolo Ipertrofia");
  const sw = r && r.actions.find(a => a.type === "switch_stimulus");
  ok(sw && sw.payload.focus === "Ipertrofia" && sw.payload.stimulus === "Ipertrofia" && sw.payload.repsTarget === "8–12" && sw.payload.restSec > 0, "payload switch stimolo completo");
  ok(r && r.actions.some(a => a.type === "pick_alternative"), "azione alternativa stesso muscolo");
  ok(maxActionWeight(r) <= 100, "nessun carico oltre 100 kg nelle azioni/suggeriti");
  ok(r && r.diagnosticTip.includes("100"), "tip cita il limite 100 kg");
}
{
  const done = [{ weight: 100, reps: 10, rir: "1" }, { weight: 100, reps: 10, rir: "1" }, { weight: 100, reps: 9, rir: "1" }];
  const r = C.evaluateExercise(ctxFactory({
    ex: Object.assign({}, ctxFactory({}).ex, { focus: "Ipertrofia", stimulus: "Ipertrofia", repsTarget: "8–12", restSec: 90 }),
    plannedSets: 3,
    sessionMuscleSets: 3,
    lastInfo: { sets: done }
  }));
  ok(r && r.limitReached === true, "coach limite in Ipertrofia");
  ok(r && r.action === "maintain", "coach Ipertrofia al max mantiene il carico");
  ok(r && r.actions.some(a => a.type === "apply_uniform" && S.parseNum(a.payload.weight) === 100), "azione lavora al max 100 kg");
  ok(r && r.actions.some(a => a.type === "pick_alternative"), "alternativa proposta anche in Ipertrofia");
  ok(maxActionWeight(r) <= 100, "nessun carico oltre 100 kg (Ipertrofia)");
}
{
  // 98 kg con step 5 kg: il prossimo salto (103) supererebbe il max -> limite attivo
  const done = [{ weight: 98, reps: 6, rir: "0" }, { weight: 98, reps: 6, rir: "0" }, { weight: 98, reps: 6, rir: "0" }, { weight: 98, reps: 6, rir: "0" }];
  const r = C.evaluateExercise(ctxFactory({
    ex: Object.assign({}, ctxFactory({}).ex, { maxWeight: 100, defaultWeight: 98 }),
    lastInfo: { sets: done },
    recentHistory: [{ sets: done, dateISO: "2026-12-01" }, { sets: done, dateISO: "2026-12-08" }]
  }));
  ok(r && r.facts.limitActive === true && r.facts.maxWeightReached === false, "limite attivo se il salto supera il max");
  ok(r && maxActionWeight(r) <= 100, "clamp: nessun suggerimento oltre 100 kg");
  ok(r && r.actions.some(a => a.type === "switch_stimulus" || a.type === "apply_uniform"), "azione utile al limite");
}
{
  // Esercizio senza limite: comportamento invariato
  const done = [{ weight: 100, reps: 6, rir: "1" }, { weight: 100, reps: 6, rir: "1" }, { weight: 100, reps: 6, rir: "1" }, { weight: 100, reps: 6, rir: "1" }];
  const r = C.evaluateExercise(ctxFactory({
    ex: Object.assign({}, ctxFactory({}).ex, { name: "Panca Piana", muscleGroup: "Petto", maxWeight: null, repsTarget: "4–6" }),
    lastInfo: { sets: done },
    recentHistory: [{ sets: done, dateISO: "2026-12-08" }, { sets: done, dateISO: "2026-12-01" }]
  }));
  ok(r && r.facts.limitActive === false, "senza maxWeight nessun limite attivo");
  ok(r && r.limitReached === undefined, "senza maxWeight nessun flag limitReached");
}

if (fails.length) {
  console.error("FAIL max_weight_test:\n - " + fails.join("\n - "));
  process.exit(1);
}
console.log(`OK: ${pass} controlli superati, 0 falliti`);
