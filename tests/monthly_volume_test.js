globalThis.window = globalThis;
require("../www/js/storage.js");
require("../www/js/coach.js");
require("../www/js/ask.js");
const C = globalThis.GymCoach;
const S = globalThis.GymStorage;
const A = globalThis.GymAsk;
const prefs = S.getDefaultPrefs();

let pass = 0;
const fails = [];
function ok(cond, msg) { if (cond) pass++; else fails.push(msg); }
const day = 86400000;
const now = Date.parse("2026-12-14T12:00:00");
const iso = daysAgo => new Date(now - daysAgo * day).toISOString();
const set = (weight, reps, rir = "1") => ({ weight, reps, rir });
const sets = n => Array.from({ length: n }, () => set(60, 12));
const entry = (daysAgo, count = 10, mg = "Petto") => ({
  dateISO: iso(daysAgo),
  exercises: [{
    name: mg === "Petto" ? "Panca Piana" : "Rematore",
    muscleGroup: mg,
    focus: "Ipertrofia",
    sets: Array.from({ length: count }, () => set(60, 8))
  }]
});

// 1. Finestra chiusa: 28 giorni escludono la seduta di 30 giorni fa.
{
  const history = [entry(30), entry(10), entry(3)];
  const map = C.computeRollingMuscleVolume(history, false, 28, now);
  ok(map.Petto.total === 20, "28d total 20: " + map.Petto.total);
  ok(map.Petto.weeklyAvg === 5, "28d weeklyAvg 5: " + map.Petto.weeklyAvg);
  ok(map.Petto.sessions === 2, "28d sessions 2: " + map.Petto.sessions);
  ok(map.Petto.reliable === false, "28d unreliable con 2 sedute/2 settimane");
}

// 2. Quattro settimane complete: media settimanale e zona.
{
  const history = [entry(1), entry(8), entry(15), entry(22)];
  const map = C.computeRollingMuscleVolume(history, false, 28, now);
  const p = map.Petto;
  ok(p.total === 40, "4w total 40: " + p.total);
  ok(p.weeklyAvg === 10, "4w weeklyAvg 10: " + p.weeklyAvg);
  ok(p.zone === "optimal_mav", "4w zone optimal: " + p.zone);
  ok(p.reliable === true, "4w reliable true");
  ok(p.windowDays === 28 && p.weeks === 4, "4w metadata 28/4");
}

// 3. La settimana di calendario resta invariata (solo cutoff).
{
  const history = [entry(1), entry(8)];
  const map = C.computeWeeklyMuscleVolume(history, false, now - 7 * day);
  ok(map.Petto.total === 10, "weekly cutoff include solo 1 seduta: " + map.Petto.total);
  ok(map.Petto.weeks === 1, "weekly weeks 1: " + map.Petto.weeks);
}

// 4. Motore: la media alta blocca l'aumento serie, la media bassa lo conferma.
const ex = {
  id: "ex1", name: "Panca Piana", muscleGroup: "Petto", focus: "Ipertrofia",
  stimulus: "Ipertrofia", sets: 3, repsTarget: "8–12", restSec: 90, defaultWeight: 60
};
const landmarks = S.WEEKLY_VOLUME_LANDMARKS.Petto;
function ctx(o) {
  return Object.assign({
    ex,
    lastInfo: { sets: sets(3) },
    recentHistory: [
      { sets: sets(3), dateISO: iso(2) },
      { sets: sets(3), dateISO: iso(5) }
    ],
    plannedSets: 3,
    sessionMuscleSets: 3,
    prefs,
    weeklyMuscleInfo: { muscleGroup: "Petto", direct: 3, indirect: 0, total: 3, zone: "below_mev", landmarks },
    monthlyMuscleInfo: null
  }, o);
}

{
  const r = C.evaluateExercise(ctx({
    monthlyMuscleInfo: { muscleGroup: "Petto", direct: 80, indirect: 0, total: 80, weeklyAvg: 20, sessions: 4, weeks: 4, reliable: true, zone: "high_mrv", landmarks }
  }));
  ok(r && r.setProgression === null, "media 4w alta blocca aumento serie");
}

{
  const r = C.evaluateExercise(ctx({
    weeklyMuscleInfo: { muscleGroup: "Petto", direct: 10, indirect: 0, total: 10, zone: "optimal_mav", landmarks },
    monthlyMuscleInfo: { muscleGroup: "Petto", direct: 20, indirect: 0, total: 20, weeklyAvg: 5, sessions: 3, weeks: 3, reliable: true, zone: "below_mev", landmarks }
  }));
  ok(r && r.setProgression && r.setProgression.nextSets === 4, "media 4w bassa conferma aumento serie: " + JSON.stringify(r && r.setProgression));
}

{
  const r = C.evaluateExercise(ctx({
    monthlyMuscleInfo: { muscleGroup: "Petto", direct: 20, indirect: 0, total: 20, weeklyAvg: 5, sessions: 2, weeks: 2, reliable: false, zone: "below_mev", landmarks }
  }));
  ok(r && r.setProgression && r.setProgression.nextSets === 4, "media 4w non affidabile non blocca: " + JSON.stringify(r && r.setProgression));
}

// 5. Deload: picco isolato smentito dalla media bassa; media alta lo conferma.
function deloadCtx(o) {
  const same = sets(3).map(s => set(60, 8, "2"));
  return Object.assign({
    ex,
    lastInfo: { sets: same },
    recentHistory: [
      { sets: same, dateISO: iso(2) },
      { sets: same, dateISO: iso(5) },
      { sets: same, dateISO: iso(8) }
    ],
    plannedSets: 3,
    sessionMuscleSets: 3,
    prefs,
    weeklyMuscleInfo: { muscleGroup: "Petto", direct: 20, indirect: 2, total: 22, zone: "high_mrv", landmarks },
    monthlyMuscleInfo: null
  }, o);
}
const highMonthly = { muscleGroup: "Petto", direct: 80, indirect: 0, total: 80, weeklyAvg: 20, sessions: 4, weeks: 4, reliable: true, zone: "high_mrv", landmarks };
const lowMonthly = { muscleGroup: "Petto", direct: 20, indirect: 0, total: 20, weeklyAvg: 5, sessions: 3, weeks: 3, reliable: true, zone: "below_mev", landmarks };

{
  const r = C.evaluateExercise(deloadCtx({ monthlyMuscleInfo: lowMonthly }));
  ok(r && !r.isDeload, "stallo + picco settimanale + media bassa: niente deload");
}
{
  const midMonthly = { muscleGroup: "Petto", direct: 48, indirect: 0, total: 48, weeklyAvg: 12, sessions: 4, weeks: 4, reliable: true, zone: "optimal_mav", landmarks };
  const r = C.evaluateExercise(deloadCtx({ monthlyMuscleInfo: midMonthly }));
  ok(r && !r.isDeload, "stallo + picco settimanale + media 4w ottimale: niente deload");
}
{
  const r = C.evaluateExercise(deloadCtx({
    monthlyMuscleInfo: { muscleGroup: "Petto", direct: 20, indirect: 0, total: 20, weeklyAvg: 5, sessions: 2, weeks: 2, reliable: false, zone: "below_mev", landmarks }
  }));
  ok(r && r.isDeload === true, "stallo + picco settimanale + media non affidabile: deload come fallback");
}
{
  const r = C.evaluateExercise(deloadCtx({ monthlyMuscleInfo: highMonthly }));
  ok(r && r.isDeload === true, "stallo + media alta: deload");
  ok(r && /4 settimane/.test(r.reason), "deload reason cita media 4 settimane: " + (r && r.reason));
}
{
  const r = C.evaluateExercise(deloadCtx({
    weeklyMuscleInfo: { muscleGroup: "Petto", direct: 4, indirect: 0, total: 4, zone: "below_mev", landmarks },
    monthlyMuscleInfo: highMonthly
  }));
  ok(r && r.isDeload === true, "stallo + media alta anche con settimana bassa: deload");
}

// 6. Il ragionamento espone il volume medio a 4 settimane.
{
  const r = C.evaluateExercise(ctx({
    monthlyMuscleInfo: { muscleGroup: "Petto", direct: 80, indirect: 0, total: 80, weeklyAvg: 20, sessions: 4, weeks: 4, reliable: true, zone: "high_mrv", landmarks }
  }));
  const step = r && r.reasoning.find(x => /Volume medio 4 settimane/.test(x.label));
  ok(Boolean(step), "reasoning contiene volume medio 4 settimane");
  ok(step && step.simple && step.detail && step.advanced, "volume medio: tre registri");
}

// 7. Domanda offline "volume": usa la media 4 settimane quando affidabile.
{
  const askCtx = {
    ex: { muscleGroup: "Petto" },
    weekly: { sets: 12, landmarks },
    monthly: { sets: 10, sessions: 4, reliable: true, landmarks }
  };
  const txt = A.answer("volume", askCtx);
  ok(/ultime 4 settimane/.test(txt), "ask volume cita le 4 settimane: " + txt);
  ok(/media 10 serie a settimana/.test(txt), "ask volume usa la media 10: " + txt);
  ok(/Questa settimana sei a 12 serie/.test(txt), "ask volume riporta anche il dato settimanale: " + txt);
}
{
  const askCtx = {
    ex: { muscleGroup: "Petto" },
    weekly: { sets: 12, landmarks },
    monthly: { sets: 5, sessions: 2, reliable: false, landmarks }
  };
  const txt = A.answer("volume", askCtx);
  ok(!/ultime 4 settimane/.test(txt), "ask volume non usa dati non affidabili: " + txt);
  ok(/hai circa 12 serie settimanali/.test(txt), "ask volume fallback al dato settimanale: " + txt);
}

// 8. Integrazione: dal volume reale a 28 giorni al fatto del motore.
{
  const history = [entry(1), entry(8), entry(15), entry(22)];
  const map = C.computeRollingMuscleVolume(history, false, 28, now);
  const r = C.evaluateExercise(ctx({ monthlyMuscleInfo: map.Petto }));
  const m = r && r.facts && r.facts.monthlyMuscleInfo;
  ok(m && m.weeklyAvg === 10 && m.reliable === true, "integrazione rolling -> facts: " + JSON.stringify(m && { avg: m.weeklyAvg, reliable: m.reliable }));
}

console.log((fails.length ? "FAIL" : "OK") + ": " + pass + " controlli superati, " + fails.length + " falliti");
fails.forEach(f => console.log(" - " + f));
process.exitCode = fails.length ? 1 : 0;
