globalThis.window = globalThis;
require("../www/js/storage.js");
require("../www/js/coach.js");
const C = globalThis.GymCoach;
const S = globalThis.GymStorage;
const prefs = S.getDefaultPrefs();

let pass = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) { pass++; } else { fails.push(msg); }
}
function ctx(o) {
  return Object.assign({
    ex: { id: "ex1", name: "Panca Piana", muscleGroup: "Petto", focus: "Ipertrofia", stimulus: "Ipertrofia", sets: 3, repsTarget: "8–12", restSec: 90, defaultWeight: 60 },
    plannedSets: 3, sessionMuscleSets: 3, prefs, recentHistory: []
  }, o);
}
const sets = (pairs) => pairs.map(([w, r]) => ({ weight: w, reps: r, rir: "-" }));

// 1. parseRepsRange usa tutti i numeri
ok(JSON.stringify(C.parseRepsRange("6/8/10")) === JSON.stringify({ min: 6, max: 10 }), "parseRepsRange 6/8/10");
ok(JSON.stringify(C.parseRepsRange("8–12")) === JSON.stringify({ min: 8, max: 12 }), "parseRepsRange 8–12");
ok(JSON.stringify(C.parseRepsRange("", "Core")) === JSON.stringify({ min: 12, max: 15 }), "parseRepsRange fallback Core");

// 2. Corpo libero: niente più dead-end "calibrate"
{
  const s = sets([[0, 10], [0, 9], [0, 8]]);
  const r = C.evaluateExercise(ctx({ exOver: {}, lastInfo: { sets: s }, recentHistory: [{ sets: s, dateISO: "2026-12-01" }] }));
  ok(r && r.action !== "calibrate", "corpo libero non calibrate");
  ok(r && r.suggestedWeight === null, "corpo libero suggestedWeight null");
  ok(r && r.actions.length > 0 && r.actions[0].payload.reps > 0, "corpo libero azione reps");
  ok(r && !/kg/.test(r.title), "corpo libero titolo senza kg");
}
{
  const s = sets([[0, 12], [0, 12], [0, 12]]);
  const r = C.evaluateExercise(ctx({ lastInfo: { sets: s }, recentHistory: [{ sets: s, dateISO: "2026-12-01" }] }));
  ok(r && r.action === "increase", "corpo libero tetto -> increase");
}

// 3. Stima live parziale con serie al tetto: niente "sali sulla Serie 1"
{
  const done = sets([[60, 12]]);
  const r = C.evaluateExercise(ctx({
    lastInfo: { sets: done }, recentHistory: [{ sets: sets([[55, 10], [55, 9], [55, 8]]), dateISO: "2026-12-01" }],
    isLiveEstimate: true
  }));
  ok(r && r.title.includes("serie rimaste"), "live parziale titolo serie rimaste: " + (r && r.title));
  ok(r && !r.title.includes("Sali su Serie"), "live parziale niente aumento su serie svolta");
  ok(r && r.reason.includes("prossima seduta"), "live parziale proiezione prossima seduta");
  ok(r && r.actions[0].type === "apply_sets", "live parziale azione apply_sets");
}

// 4. Stima live parziale a metà range: il bottone deve cambiare le serie rimaste
{
  const done = sets([[60, 10]]);
  const r = C.evaluateExercise(ctx({
    lastInfo: { sets: done }, recentHistory: [{ sets: sets([[60, 9], [60, 9], [60, 8]]), dateISO: "2026-12-01" }],
    isLiveEstimate: true
  }));
  ok(r && r.suggestedReps === 10, "live parziale target 10 rip: " + (r && r.suggestedReps));
  ok(r && r.title.includes("serie rimaste"), "live parziale mid titolo");
}

// 5. Top-Set + Back-Off su piramidale crescente: il top è 60, non 40
{
  const s = sets([[40, 6], [50, 5], [60, 4]]);
  const r = C.evaluateExercise(ctx({
    ex: Object.assign({}, ctx({}).ex, { progressionMethod: "top_backoff", focus: "Forza", stimulus: "Forza", repsTarget: "4–6", sets: 3 }),
    plannedSets: 3, sessionMuscleSets: 3,
    lastInfo: { sets: s }, recentHistory: [{ sets: s, dateISO: "2026-12-01" }]
  }));
  ok(r && r.suggestedWeight === 60, "top_backoff piramidale usa il top 60 kg: " + (r && r.suggestedWeight));
  ok(r && r.title.includes("60"), "top_backoff titolo con 60 kg: " + (r && r.title));
}

// 6. Seduta in corso: Top-Set/Back-Off, Wave e Myo-Reps non alzano il carico a metà seduta
{
  const done = sets([[100, 6]]);
  const hist = [{ sets: sets([[100, 6], [100, 5], [100, 5], [100, 4]]), dateISO: "2026-12-01" }];
  const r = C.evaluateExercise(ctx({
    ex: Object.assign({}, ctx({}).ex, { progressionMethod: "top_backoff", focus: "Forza", stimulus: "Forza", repsTarget: "4–6", sets: 4 }),
    plannedSets: 4, sessionMuscleSets: 4,
    lastInfo: { sets: done }, recentHistory: hist, isLiveEstimate: true
  }));
  ok(r && r.action === "maintain", "top_backoff live maintain: " + (r && r.action));
  ok(r && r.suggestedWeight === 100, "top_backoff live stesso carico: " + (r && r.suggestedWeight));
  ok(r && r.title.includes("serie rimaste"), "top_backoff live titolo serie rimaste: " + (r && r.title));
  ok(r && !r.actions.some(a => a.type === "apply_sets"), "top_backoff live niente piano di salto");
}
{
  const done = sets([[120, 6]]);
  const hist = [{ sets: sets([[110, 6], [110, 5], [110, 5], [110, 4]]), dateISO: "2026-12-01" }];
  const r = C.evaluateExercise(ctx({
    ex: Object.assign({}, ctx({}).ex, { progressionMethod: "wave", focus: "Forza", stimulus: "Forza", repsTarget: "4–6", sets: 4 }),
    plannedSets: 4, sessionMuscleSets: 4,
    lastInfo: { sets: done }, recentHistory: hist, isLiveEstimate: true
  }));
  ok(r && r.action === "maintain", "wave live maintain: " + (r && r.action));
  ok(r && r.suggestedWeight === 120, "wave live stesso carico: " + (r && r.suggestedWeight));
  ok(r && r.title.includes("serie rimaste"), "wave live titolo serie rimaste: " + (r && r.title));
}
{
  const done = sets([[14, 15]]);
  const hist = [{ sets: sets([[14, 14], [14, 4], [14, 3], [14, 3]]), dateISO: "2026-12-01" }];
  const r = C.evaluateExercise(ctx({
    ex: Object.assign({}, ctx({}).ex, { progressionMethod: "myo_reps", repsTarget: "12–15", sets: 4 }),
    plannedSets: 4, sessionMuscleSets: 4,
    lastInfo: { sets: done }, recentHistory: hist, isLiveEstimate: true
  }));
  ok(r && r.action === "maintain", "myo_reps live maintain: " + (r && r.action));
  ok(r && r.suggestedWeight === 14, "myo_reps live stesso carico: " + (r && r.suggestedWeight));
  ok(r && r.actions.length === 0, "myo_reps live nessun apply fuorviante");
}
// Carichi misti tra le serie rimaste (es. back-off più leggeri): niente apply che li appiattisce
{
  const done = sets([[100, 6]]);
  const r = C.evaluateExercise(ctx({
    ex: Object.assign({}, ctx({}).ex, { progressionMethod: "top_backoff", focus: "Forza", stimulus: "Forza", repsTarget: "4–6", sets: 4 }),
    plannedSets: 4, sessionMuscleSets: 4,
    lastInfo: { sets: done }, isLiveEstimate: true,
    pendingSets: [{ weight: 100, reps: 8 }, { weight: 90, reps: 8 }, { weight: 90, reps: 8 }]
  }));
  ok(r && !r.actions.some(a => a.type === "apply_sets" || a.type === "apply_uniform"), "top_backoff live carichi misti: nessun apply: " + JSON.stringify(r && r.actions));
  ok(r && r.title.includes("piano attuale"), "top_backoff live carichi misti titolo: " + (r && r.title));
}

// 6b. Corpo libero sotto il minimo per 2 sedute: il bottone usa lo stesso
//     target ripetizioni indicato nel titolo (nessuna incoerenza 8 vs 9)
{
  const bad = sets([[0, 6], [0, 5], [0, 5]]);
  const r = C.evaluateExercise(ctx({
    lastInfo: { sets: bad },
    recentHistory: [{ sets: bad, dateISO: "2026-12-03" }, { sets: bad, dateISO: "2026-12-01" }]
  }));
  ok(r && r.action === "decrease", "corpo libero sotto minimo 2 sedute decrease: " + (r && r.action));
  ok(r && r.actions[0].payload.reps === 8, "corpo libero decrease target 8 rip: " + (r && r.actions[0].payload.reps));
  ok(r && /torna a 8 rip/.test(r.title), "corpo libero decrease titolo coerente: " + (r && r.title));
}

// 6c. Piramidale in seduta: il piano passato dalla bozza non viene appiattito
{
  const done = sets([[40, 12]]);
  const r = C.evaluateExercise(ctx({
    lastInfo: { sets: done },
    recentHistory: [{ sets: sets([[40, 10], [50, 8], [60, 6]]), dateISO: "2026-12-05" }],
    isLiveEstimate: true, plannedSets: 3,
    pendingSets: [{ weight: 50, reps: 10 }, { weight: 60, reps: 8 }]
  }));
  ok(r && r.suggestedSets[1].weight === 50 && r.suggestedSets[2].weight === 60, "piramidale live preserva i carichi: " + JSON.stringify(r && r.suggestedSets));
  ok(r && !/a 40 kg/.test(r.title), "piramidale live titolo senza peso appiattito: " + (r && r.title));
  ok(r && r.title.includes("piano attuale"), "piramidale live titolo piano attuale");
}
// carichi uniformi: il target ripetizioni resta quello consigliato
{
  const done = sets([[60, 12]]);
  const r = C.evaluateExercise(ctx({
    lastInfo: { sets: done }, recentHistory: [{ sets: sets([[60, 10], [60, 9], [60, 8]]), dateISO: "2026-12-05" }],
    isLiveEstimate: true, plannedSets: 3,
    pendingSets: [{ weight: 60, reps: 8 }, { weight: 60, reps: 8 }]
  }));
  ok(r && r.title.includes("a 60 kg"), "uniforme live titolo con peso: " + (r && r.title));
  ok(r && r.suggestedSets[1].reps === 12, "uniforme live target 12 rip: " + (r && r.suggestedSets[1].reps));
}

// 6d. Doppia Progressione classica con RIR alto a metà range:
//     il motivo non deve dire "tutte al tetto" se il tetto non è stato chiuso.
{
  const s = [9, 9, 9].map(x => ({ weight: 60, reps: x, rir: "3+" }));
  const exDouble = Object.assign({}, ctx({}).ex, { progressionMethod: "double" });
  const r = C.evaluateExercise(ctx({
    ex: exDouble, lastInfo: { sets: s },
    recentHistory: [{ sets: s, dateISO: "2026-12-07" }, { sets: sets([[60, 8], [60, 8], [60, 8]]), dateISO: "2026-12-05" }]
  }));
  ok(r && r.action === "increase", "RIR alto double increase: " + (r && r.action));
  ok(r && r.reason.includes("Margine ampio"), "RIR alto motivo corretto: " + (r && r.reason));
  ok(r && !r.reason.includes("12+ rip."), "RIR alto niente falso '12+ rip.'");
}

// 6e. Una seduta da 1 serie non conta come "sotto target" per lo scarico
{
  const oneSet = (day) => ({ sets: [{ weight: 60, reps: 5, rir: "-" }], dateISO: day });
  const r = C.evaluateExercise(ctx({
    lastInfo: { sets: [{ weight: 60, reps: 5, rir: "-" }] },
    recentHistory: [oneSet("2026-12-07"), oneSet("2026-12-05")]
  }));
  ok(r && !r.isDeload, "sedute da 1 serie non generano scarico");
}

// 7. Deload: lo scarico è la raccomandazione principale (niente doppio consiglio)
{
  const h = [
    { sets: sets([[60, 8], [60, 7], [60, 6]]), dateISO: "2026-12-01" },
    { sets: sets([[65, 8], [65, 7], [65, 6]]), dateISO: "2026-11-29" },
    { sets: sets([[70, 8], [70, 7], [70, 6]]), dateISO: "2026-11-27" }
  ];
  const r = C.evaluateExercise(ctx({ lastInfo: { sets: sets([[60, 8], [60, 7], [60, 6]]) }, recentHistory: h }));
  ok(r && r.isDeload === true, "deload è il consiglio principale");
  ok(r && r.actions[0].type === "apply_deload", "deload azione apply_deload");
  ok(r && r.title.includes("Scarico"), "deload titolo Scarico: " + (r && r.title));
  ok(r && r.suggestedWeight < 60, "deload carico ridotto: " + (r && r.suggestedWeight));
}

// 8. Spiegazioni su tre registri: stesso contenuto, tono diverso
{
  const h = [
    { sets: sets([[60, 10], [60, 9], [60, 8]]), dateISO: "2026-12-08" },
    { sets: sets([[60, 8], [60, 8], [60, 8]]), dateISO: "2026-12-05" }
  ];
  const r = C.evaluateExercise(ctx({ lastInfo: h[0], recentHistory: h }));
  ok(r && Array.isArray(r.reasoning) && r.reasoning.length >= 2, "reasoning presente");
  ok(r && r.reasoning.every(st => st.detail && st.simple && st.advanced), "ogni passo ha standard/semplice/avanzato");
  const first = r.reasoning[0];
  ok(first.simple !== first.detail, "semplice diverso dallo standard");
  ok(first.advanced !== first.detail, "avanzato diverso dallo standard");
  ok(!/MAV|RIR|1RM|drop-off/i.test(first.simple), "semplice senza gergo tecnico: " + first.simple);
  ok(/Metodo|step/.test(first.advanced), "avanzato sintetico-tecnico: " + first.advanced);
}
// Corpo libero: anche i suoi passi hanno i tre registri
{
  const s = sets([[0, 10], [0, 9], [0, 8]]);
  const r = C.evaluateExercise(ctx({ lastInfo: { sets: s }, recentHistory: [{ sets: s, dateISO: "2026-12-01" }] }));
  ok(r && r.reasoning.every(st => st.detail && st.simple && st.advanced), "corpo libero: tre registri presenti");
  ok(r && r.reasoning[0].simple.includes("ripetizioni"), "corpo libero semplice discorsivo");
}
// Scarico: il passo usa le varianti semplice e avanzata
{
  const h = [
    { sets: sets([[60, 8], [60, 7], [60, 6]]), dateISO: "2026-12-01" },
    { sets: sets([[65, 8], [65, 7], [65, 6]]), dateISO: "2026-11-29" },
    { sets: sets([[70, 8], [70, 7], [70, 6]]), dateISO: "2026-11-27" }
  ];
  const r = C.evaluateExercise(ctx({ lastInfo: { sets: sets([[60, 8], [60, 7], [60, 6]]) }, recentHistory: h }));
  const step = r && r.reasoning.find(st => /Scarico/i.test(st.label));
  ok(step && step.simple && step.advanced, "scarico: varianti presenti");
  ok(step && step.simple !== step.detail && step.advanced !== step.detail, "scarico: registri distinti");
}

console.log((fails.length ? "FAIL" : "OK") + ": " + pass + " controlli superati, " + fails.length + " falliti");
fails.forEach(f => console.log(" - " + f));
process.exitCode = fails.length ? 1 : 0;
