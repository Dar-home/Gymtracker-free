globalThis.window = globalThis;
require("../www/js/storage.js");
require("../www/js/ask.js");
const A = globalThis.GymAsk;
const S = globalThis.GymStorage;

let pass = 0;
const fails = [];
function ok(cond, msg) { if (cond) pass++; else fails.push(msg); }

const prefs = S.getDefaultPrefs();
const baseCtx = {
  level: "intermediate",
  routineName: "Lunedì — Giorno A",
  ex: { id: "ex1", name: "Chest Press Inclinata", muscleGroup: "Petto", focus: "Ipertrofia", sets: 3, repsTarget: "8–12", restSec: 120, defaultWeight: 60, note: "" },
  sets: [
    { weight: 60, reps: 10, rir: "1", done: true, warmup: false },
    { weight: 60, reps: 9, rir: "2", done: false, warmup: false },
    { weight: 60, reps: "8", rir: "-", done: false, warmup: false }
  ],
  lastInfo: { dateISO: "2026-12-08", bestSet: { weight: 60, reps: 10 }, sets: [{ weight: 60, reps: 10, rir: "1" }, { weight: 60, reps: 9, rir: "2" }] },
  recent: [],
  advice: { title: "Aumenta a 65 kg", reason: "Hai chiuso il tetto del range.", methodId: "dynamic_double", methodLabel: "DDP", isDeload: false },
  weekly: { sets: 12, landmarks: { mev: 6, mavLow: 10, mavHigh: 16, mrv: 20 } },
  method: { id: "dynamic_double", label: "Doppia Progressione Dinamica (DDP)", summary: "Valuta ogni serie.", bestFor: "Ipertrofia" },
  alternatives: [{ name: "Panca Piana" }, { name: "Spinte manubri" }],
  prefs,
  daysSinceLast: 3
};

const topics = A.getTopics();
ok(topics.length >= 10, "almeno 10 domande pronte: " + topics.length);
ok(A.GROUPS.length === 3, "tre gruppi di domande");

for (const t of topics) {
  const text = A.answer(t.id, baseCtx);
  ok(typeof text === "string" && text.trim().length > 30, `risposta non vuota per ${t.id}`);
  ok(!/\bundefined\b|\bNaN\b|\[object/i.test(text), `nessun valore rotto in ${t.id}: ${text && text.slice(0, 80)}`);
}

// Senza storico, tutte le risposte restano valide
const emptyCtx = Object.assign({}, baseCtx, {
  sets: [{ weight: "", reps: "", rir: "-", done: false, warmup: false }],
  lastInfo: null,
  advice: null,
  weekly: null,
  method: null,
  alternatives: [],
  daysSinceLast: null
});
for (const t of topics) {
  const text = A.answer(t.id, emptyCtx);
  ok(typeof text === "string" && text.trim().length > 20, `risposta valida senza storico per ${t.id}`);
  ok(!/\bundefined\b|\bNaN\b|\[object/i.test(text), `nessun valore rotto senza storico in ${t.id}`);
}

// Corpo libero / carico zero
const bwCtx = Object.assign({}, baseCtx, {
  ex: Object.assign({}, baseCtx.ex, { name: "Trazioni", muscleGroup: "Schiena", defaultWeight: 0 }),
  sets: [{ weight: 0, reps: 8, rir: "-", done: false, warmup: false }],
  lastInfo: { dateISO: "2026-12-08", sets: [{ weight: 0, reps: 8, rir: "-" }] },
  advice: null
});
ok(!/0 kg ×/i.test(A.answer("weight", bwCtx)), "corpo libero non mostra '0 kg ×'");
ok(A.answer("weight", bwCtx).length > 20, "corpo libero: risposta presente");

// Ricerca offline per parole chiave
const cases = [
  ["quanto recupero mi serve?", "rest"],
  ["mi fa male la spalla", "pain"],
  ["posso sostituirlo?", "substitute"],
  ["ho saltato una settimana", "missed"],
  ["devo scaricare?", "deload"],
  ["che rir tengo?", "rir"],
  ["quante serie oggi", "sets"]
];
for (const [q, expected] of cases) {
  const r = A.search(q, baseCtx);
  ok(r && r.topicId === expected, `ricerca '${q}' → ${expected} (trovato: ${r && r.topicId})`);
}
ok(A.search("xyzblabla", baseCtx) === null, "query senza senso non restituisce risposta");
const sugg = A.suggestions("xyzblabla", 4);
ok(sugg.length === 4 && sugg.every(s => s.label), "suggerimenti di fallback presenti");

// Livello semplice/avanzato non rompe nulla
for (const lvl of ["simple", "intermediate", "advanced"]) {
  const c = Object.assign({}, baseCtx, { level: lvl });
  for (const t of topics) {
    ok(typeof A.answer(t.id, c) === "string", `livello ${lvl}: ${t.id} ok`);
  }
}

// Contesto AI compatto e senza segreti
const aiCtx = A.buildAiContext(baseCtx);
ok(aiCtx.includes("Chest Press Inclinata"), "contesto AI include esercizio");
ok(aiCtx.includes("60 kg"), "contesto AI include ultimo carico");
ok(aiCtx.includes("Consiglio del motore"), "contesto AI include consiglio");
ok(!/apiKey|sk-|AIza/i.test(aiCtx), "contesto AI non contiene chiavi");

console.log((fails.length ? "FAIL" : "OK") + ": " + pass + " controlli superati, " + fails.length + " falliti");
fails.slice(0, 20).forEach(f => console.log(" - " + f));
process.exitCode = fails.length ? 1 : 0;
