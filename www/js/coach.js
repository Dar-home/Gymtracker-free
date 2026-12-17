/* ==========================================================================
   GYMTRACKER ABC — MOTORE INTERNO DI RAGIONAMENTO EVIDENCE-BASED (GymCoach)
   Analisi multi-seduta, 6 metodi, consolidamento, recuperi, volume & 1-Click
   ========================================================================== */
(function (global) {
  "use strict";

  const S = global.GymStorage;

  function formatDec(num) {
    const n = Math.round(S.parseNum(num) * 100) / 100;
    if (Number.isInteger(n)) return String(n);
    return String(n).replace(".", ",");
  }

  function formatRestShort(sec) {
    const s = Math.max(10, Math.round(Number(sec) || 60));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r === 0 ? `${m}m` : `${m}m ${r}s`;
  }

  function parseRepsRange(repsTarget, focus) {
    const nums = String(repsTarget || "").match(/\d+/g);
    if (nums && nums.length >= 1) {
      // Usa tutti i numeri del target (es. "6/8/10" -> 6-10), non solo i primi due.
      const vals = nums.slice(0, 6).map(n => parseInt(n, 10)).filter(v => v > 0);
      if (vals.length) {
        return { min: Math.min.apply(null, vals), max: Math.max.apply(null, vals) };
      }
    }
    if (focus === "Forza") return { min: 4, max: 6 };
    if (focus === "Core") return { min: 12, max: 15 };
    return { min: 8, max: 12 };
  }

  function parseRirNumeric(rirStr) {
    const val = String(rirStr == null ? "" : rirStr).trim();
    if (val === "0") return 0;
    if (val === "1") return 1;
    if (val === "2") return 2;
    if (val === "3+" || val === "3") return 3;
    return null;
  }

  function roundToStep(val, step) {
    const v = S.parseNum(val);
    if (v <= 0) return 0;
    const st = S.parseNum(step) > 0 ? S.parseNum(step) : 2.5;
    return Math.round(Math.round(v / st) * st * 100) / 100;
  }

  function getStartOfCurrentWeekMs(nowMs) {
    const d = new Date(nowMs || Date.now());
    const diffToMon = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - diffToMon);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function classifyVolumeZone(total, landmarks) {
    const lm = landmarks || { mev: 6, mavLow: 10, mavHigh: 16, mrv: 20 };
    if (total >= lm.mrv) return "high_mrv";
    if (total >= lm.mev) return "optimal_mav";
    return "below_mev";
  }

  function createVolumeEntry(muscleGroup) {
    const lm = (S.WEEKLY_VOLUME_LANDMARKS && S.WEEKLY_VOLUME_LANDMARKS[muscleGroup]) ||
      { mev: 6, mavLow: 10, mavHigh: 16, mrv: 20 };
    return {
      muscleGroup,
      direct: 0,
      indirect: 0,
      total: 0,
      volumeKg: 0,
      sessions: 0,
      weekKeys: {},
      landmarks: lm,
      zone: "below_mev"
    };
  }

  /**
   * Calcola il volume per gruppo muscolare (serie dirette + 0.5 indirette opzionali)
   * in una finestra temporale arbitraria. La finestra chiusa permette di usare
   * sia la settimana di calendario sia una media scorrevole di 28 giorni.
   */
  function computeMuscleVolume(history, includeIndirect, fromMs, toMs) {
    const cutoff = typeof fromMs === "number" ? fromMs : 0;
    const until = typeof toMs === "number" ? toMs : Infinity;
    const useInd = includeIndirect !== false;
    const map = {};

    (S.MUSCLE_GROUPS || []).forEach(mg => {
      map[mg] = createVolumeEntry(mg);
    });

    (history || []).forEach(sess => {
      const t = new Date(sess.dateISO).getTime();
      if (isNaN(t) || t < cutoff || t > until) return;
      const seenGroups = new Set();
      (sess.exercises || []).forEach(ex => {
        const mg = ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus);
        const workingSets = (ex.sets || []).filter(s => !s.warmup && Math.round(S.parseNum(s.reps)) > 0);
        if (!workingSets.length) return;
        const count = workingSets.length;
        const vol = workingSets.reduce((acc, s) => acc + S.parseNum(s.weight) * Math.round(S.parseNum(s.reps)), 0);

        if (!map[mg]) map[mg] = createVolumeEntry(mg);
        if (!seenGroups.has(mg)) {
          seenGroups.add(mg);
          map[mg].sessions += 1;
          map[mg].weekKeys[getStartOfCurrentWeekMs(t)] = true;
        }
        map[mg].direct += count;
        map[mg].volumeKg += vol;

        if (useInd && typeof S.getSecondaryMuscleGroups === "function") {
          const secList = S.getSecondaryMuscleGroups(mg, ex.name) || [];
          secList.forEach(smg => {
            if (map[smg]) {
              map[smg].indirect = Math.round((map[smg].indirect + count * 0.5) * 10) / 10;
            }
          });
        }
      });
    });

    Object.keys(map).forEach(mg => {
      const entry = map[mg];
      entry.total = Math.round((entry.direct + (useInd ? entry.indirect : 0)) * 10) / 10;
      entry.zone = classifyVolumeZone(entry.total, entry.landmarks);
      entry.weeks = Object.keys(entry.weekKeys).length;
      delete entry.weekKeys;
    });

    return map;
  }

  /**
   * Volume della settimana di calendario (compatibilità con la UI Progressi).
   */
  function computeWeeklyMuscleVolume(history, includeIndirect, sinceMs) {
    const cutoff = typeof sinceMs === "number" ? sinceMs : getStartOfCurrentWeekMs();
    return computeMuscleVolume(history, includeIndirect, cutoff, undefined);
  }

  /**
   * Volume su finestra scorrevole, normalizzato a media settimanale.
   * `days = 28` è la finestra "mensile": il totale viene diviso per 4,
   * così resta confrontabile con i landmarks MEV/MAV/MRV settimanali.
   * `reliable` richiede almeno 3 sedute distribuite su 3 settimane diverse.
   */
  function computeRollingMuscleVolume(history, includeIndirect, days, nowMs) {
    const span = Math.max(1, parseInt(days, 10) || 28);
    const endMs = typeof nowMs === "number" ? nowMs : Date.now();
    const fromMs = endMs - span * 86400000;
    const map = computeMuscleVolume(history, includeIndirect, fromMs, endMs);
    const weeks = span / 7;

    let earliestMs = null;
    (history || []).forEach(sess => {
      const t = new Date(sess.dateISO).getTime();
      if (isNaN(t) || t > endMs) return;
      if (earliestMs === null || t < earliestMs) earliestMs = t;
    });
    const coverageDays = earliestMs === null
      ? 0
      : Math.max(0, Math.min(span, (endMs - earliestMs) / 86400000));
    const minSessions = span >= 21 ? 3 : 1;
    const minWeeks = span >= 21 ? 3 : 1;

    Object.keys(map).forEach(mg => {
      const entry = map[mg];
      entry.windowDays = span;
      entry.coverageDays = Math.round(coverageDays * 10) / 10;
      entry.weeklyAvg = Math.round((entry.total / weeks) * 10) / 10;
      entry.weeklyDirect = Math.round((entry.direct / weeks) * 10) / 10;
      entry.weeklyIndirect = Math.round((entry.indirect / weeks) * 10) / 10;
      entry.zone = classifyVolumeZone(entry.weeklyAvg, entry.landmarks);
      entry.reliable = entry.sessions >= minSessions && entry.weeks >= minWeeks;
    });

    return map;
  }

  function resolveAdviceStep(ex, topWeight, prefs) {
    const customStep = ex && S.parseNum(ex.weightStep);
    if (customStep > 0) return Math.round(customStep * 100) / 100;
    if (S.isHeavyLegExercise(ex && ex.muscleGroup, ex && ex.name)) {
      if (topWeight >= 70) return 10;
      if (topWeight >= 35) return 5;
      return S.normalizeWeightStep(prefs && prefs.weightStep);
    }
    if (topWeight >= 30) return 5;
    return S.normalizeWeightStep(prefs && prefs.weightStep);
  }

  function getOptimalRestBounds(exType, isForza, methodId, isSuperset) {
    if (methodId === "myo_reps") return { min: 15, rec: 20, max: 30 };
    if (exType === "core") return { min: 45, rec: 60, max: 90 };
    if (exType === "heavy_lower") {
      return isForza ? { min: 150, rec: 180, max: 240 } : { min: 120, rec: 150, max: 180 };
    }
    if (exType === "isolation") {
      if (isSuperset) return { min: 60, rec: 90, max: 120 };
      return isForza ? { min: 90, rec: 105, max: 135 } : { min: 60, rec: 75, max: 105 };
    }
    // compound_upper
    if (isSuperset) return { min: 90, rec: 120, max: 180 };
    return isForza ? { min: 120, rec: 150, max: 210 } : { min: 90, rec: 120, max: 165 };
  }

  /**
   * Stadio 1 — Estrazione fatti oggettivi da ultima seduta, storico recente, volume e recupero.
   */
  function extractFacts(ctx) {
    const ex = ctx.ex || {};
    const lastInfo = ctx.lastInfo;
    const prefs = ctx.prefs || {};
    const validSets = (lastInfo && Array.isArray(lastInfo.sets) ? lastInfo.sets : [])
      .filter(s => !s.warmup && Math.round(S.parseNum(s.reps)) > 0)
      .map(s => {
        const w = S.parseNum(s.weight);
        const r = Math.round(S.parseNum(s.reps));
        return {
          weight: w,
          reps: r,
          rir: s.rir || "-",
          orm: S.calcEpley1RM(w, r)
        };
      });

    const range = parseRepsRange(ex.repsTarget, ex.focus);
    const isForza = ex.focus === "Forza" || ex.stimulus === "Forza";
    const isCore = ex.focus === "Core" || ex.muscleGroup === "Core";
    const categoryLabel = isForza ? "Forza" : (isCore ? "Core" : "Ipertrofia");
    const exType = S.classifyExerciseType(ex.muscleGroup, ex.name, ex.focus);
    const plannedSets = Math.max(1, parseInt(ctx.plannedSets || ex.sets, 10) || 3);

    const weights = validSets.map(s => s.weight);
    const repsList = validSets.map(s => s.reps);
    const n = validSets.length;
    const topWeight = n ? Math.max(...weights) : 0;
    const minWeight = n ? Math.min(...weights) : 0;
    const totalReps = repsList.reduce((a, b) => a + b, 0);
    const avgReps = n ? totalReps / n : 0;
    const minRepsDone = n ? Math.min(...repsList) : 0;
    const maxRepsDone = n ? Math.max(...repsList) : 0;
    const bestOrm = n ? Math.max(...validSets.map(s => s.orm)) : 0;

    // Rilevazione pattern di carico tra le serie
    let setPattern = "straight";
    if (n >= 2 && topWeight > 0) {
      const spreadPct = (topWeight - minWeight) / topWeight;
      if (spreadPct <= 0.03) {
        setPattern = "straight";
      } else if (weights[0] >= topWeight * 0.99 && weights.slice(1).every(w => w <= weights[0] * 0.96)) {
        setPattern = "top_backoff";
      } else if (weights[n - 1] >= topWeight * 0.99 && weights[0] <= topWeight * 0.96) {
        setPattern = "ascending";
      } else {
        setPattern = "mixed";
      }
    }

    // Calo di ripetizioni intra-seduta (fatica acuta) sulle serie a carico uniforme
    let repDropOffPct = 0;
    if (setPattern === "straight" && n >= 2 && repsList[0] > 0) {
      repDropOffPct = Math.max(0, Math.round(((repsList[0] - repsList[n - 1]) / repsList[0]) * 100));
    }

    const adviceStep = resolveAdviceStep(ex, topWeight, prefs);
    const stepJumpPct = topWeight > 0 ? Math.round((adviceStep / topWeight) * 1000) / 10 : 0;
    const maxWeight = typeof S.getExerciseMaxWeight === "function"
      ? S.getExerciseMaxWeight(ex)
      : S.normalizeMaxWeight(ex && ex.maxWeight);
    const hasMaxWeight = maxWeight != null && maxWeight > 0;
    const maxWeightReached = hasMaxWeight && topWeight > 0 && topWeight >= maxWeight - 0.001;
    const nextIncreaseExceedsMax = hasMaxWeight && topWeight > 0 && (topWeight + adviceStep) > maxWeight + 0.001;
    const limitActive = maxWeightReached || nextIncreaseExceedsMax;
    const incompleteVolume = n > 0 && n < plannedSets;

    const hitTopCount = repsList.filter(r => r >= range.max).length;
    const belowMinCount = repsList.filter(r => r < range.min).length;
    const hitTopOnAll = n > 0 && hitTopCount === n;
    const hitTopOnMajority = n > 0 && hitTopCount >= Math.ceil(n / 2);
    const belowMinOnMajority = n > 0 && (belowMinCount > n / 2 || (belowMinCount >= Math.ceil(n / 2) && avgReps < range.min));

    // RIR: solo modificatore secondario (NESSUN bonus sull'1RM!)
    const useRir = prefs.useRirInAdvice !== false;
    const rirNums = useRir ? validSets.map(s => parseRirNumeric(s.rir)).filter(v => v !== null) : [];
    const hasRir = rirNums.length > 0;
    const avgRir = hasRir ? rirNums.reduce((a, b) => a + b, 0) / rirNums.length : null;
    const isZeroRir = hasRir && avgRir <= 0.4;
    const isEasyRir = hasRir && avgRir >= 2.5;

    // Analisi storico multi-seduta (recentHistory[0] è la seduta più recente)
    const rawRecent = Array.isArray(ctx.recentHistory) ? ctx.recentHistory : [];
    const historySeries = rawRecent.length > 0
      ? rawRecent
      : (n > 0 ? [{ sets: validSets, dateISO: lastInfo && lastInfo.dateISO }] : []);

    const histSummaries = historySeries.map(entry => {
      const ws = (entry.sets || []).filter(s => !s.warmup && Math.round(S.parseNum(s.reps)) > 0);
      const rArr = ws.map(s => Math.round(S.parseNum(s.reps)));
      const wArr = ws.map(s => S.parseNum(s.weight));
      const tw = wArr.length ? Math.max(...wArr) : 0;
      const totR = rArr.reduce((a, b) => a + b, 0);
      const bOrm = ws.length ? Math.max(...ws.map(s => S.calcEpley1RM(s.weight, s.reps))) : 0;
      const avgEntryR = ws.length ? totR / ws.length : 0;
      const rirs = useRir ? ws.map(s => parseRirNumeric(s.rir)).filter(v => v !== null) : [];
      const aRir = rirs.length ? rirs.reduce((a, b) => a + b, 0) / rirs.length : null;
      const topAll = ws.length > 0 && rArr.every(r => r >= range.max);
      const cleanAll = ws.length >= plannedSets && rArr.every(r => r >= range.min);
      const bCount = rArr.filter(r => r < range.min).length;
      // Una seduta salvata con una sola serie non è una "maggioranza sotto
      // target": non deve contribuire a streak di calo o a un deload.
      const belowMaj = ws.length >= 2 && (bCount > ws.length / 2 || (bCount >= Math.ceil(ws.length / 2) && avgEntryR < range.min));
      const dropPct = (ws.length >= 2 && wArr[0] > 0 && Math.abs(wArr[0] - wArr[ws.length - 1]) / wArr[0] <= 0.03 && rArr[0] > 0)
        ? Math.max(0, Math.round(((rArr[0] - rArr[ws.length - 1]) / rArr[0]) * 100))
        : 0;
      return {
        dateISO: entry.dateISO || "",
        count: ws.length,
        topWeight: tw,
        totalReps: totR,
        minReps: rArr.length ? Math.min(...rArr) : 0,
        bestOrm: bOrm,
        avgRir: aRir,
        topAll,
        cleanAll,
        belowMaj,
        dropPct
      };
    });

    // Conteggi consecutivi (2-for-2, giornate sotto target, sedute pulite, stallo)
    let consecutiveTopHits = 0;
    for (let i = 0; i < histSummaries.length; i++) {
      const h = histSummaries[i];
      if (h.topAll && h.count >= plannedSets && h.topWeight >= topWeight * 0.98) {
        consecutiveTopHits++;
      } else {
        break;
      }
    }

    const isPartialLive = Boolean(ctx.isLiveEstimate) && n > 0 && n < plannedSets;

    let consecutiveBelowMin = 0;
    for (let i = isPartialLive ? 1 : 0; i < histSummaries.length; i++) {
      if (histSummaries[i].belowMaj) consecutiveBelowMin++;
      else break;
    }

    let cleanSessionsCount = 0;
    for (let i = 0; i < histSummaries.length; i++) {
      const h = histSummaries[i];
      if (h.cleanAll && h.dropPct <= (isForza ? 15 : 20)) cleanSessionsCount++;
      else break;
    }

    let stagnationSessions = 0;
    if (histSummaries.length >= 3 && topWeight > 0 && !isPartialLive) {
      const refW = histSummaries[0].topWeight;
      let sameWeightRun = 1;
      for (let i = 1; i < Math.min(4, histSummaries.length); i++) {
        if (Math.abs(histSummaries[i].topWeight - refW) / Math.max(1, refW) <= 0.025) {
          sameWeightRun++;
        } else {
          break;
        }
      }
      if (sameWeightRun >= 3) {
        const newest = histSummaries[0];
        const oldest = histSummaries[sameWeightRun - 1];
        const ormGainPct = oldest.bestOrm > 0 ? ((newest.bestOrm - oldest.bestOrm) / oldest.bestOrm) : 0;
        const repGain = newest.totalReps - oldest.totalReps;
        if (ormGainPct < 0.01 && repGain <= 1 && !hitTopOnAll) {
          stagnationSessions = sameWeightRun;
        }
      }
    }

    const hadGoodPreviousSession = histSummaries.length >= 2 && !histSummaries[1].belowMaj;

    // Risoluzione metodo attivo
    const exMethod = ex.progressionMethod && S.TRAINING_METHODS[ex.progressionMethod] ? ex.progressionMethod : "auto";
    const prefMethod = prefs.defaultProgressionMethod && S.TRAINING_METHODS[prefs.defaultProgressionMethod] ? prefs.defaultProgressionMethod : "auto";
    let methodId;
    let methodSource = "auto";
    if (exMethod !== "auto") {
      methodId = exMethod;
      methodSource = "exercise";
    } else if (setPattern === "top_backoff") {
      methodId = "top_backoff";
      methodSource = "detected";
    } else if (prefMethod !== "auto") {
      methodId = prefMethod;
      methodSource = "global";
    } else {
      methodId = S.getRecommendedMethodForExercise(ex, prefs.trainingGoal || "Misto");
      methodSource = "auto";
    }

    // Valutazione recupero
    const currentRestSec = Math.max(10, parseInt(ex.restSec, 10) || 90);
    const restBounds = getOptimalRestBounds(exType, isForza, methodId, Boolean(ctx.isSuperset));
    const dropThreshold = isForza ? 20 : 30;
    const highDropOff = repDropOffPct > dropThreshold;
    let suggestedRestSec = null;
    let restIssue = null;
    if (highDropOff && currentRestSec < restBounds.max) {
      suggestedRestSec = Math.min(restBounds.max, Math.max(restBounds.rec, Math.ceil((currentRestSec + 30) / 15) * 15));
      restIssue = "dropoff_short_rest";
    } else if (currentRestSec < restBounds.min && methodId !== "myo_reps") {
      suggestedRestSec = restBounds.rec;
      restIssue = "below_optimal_rest";
    }

    const consolidationMode = (prefs.consolidationMode && S.CONSOLIDATION_MODES[prefs.consolidationMode])
      ? prefs.consolidationMode
      : "balanced";

    return {
      validSets,
      n,
      range,
      isForza,
      isCore,
      categoryLabel,
      exType,
      plannedSets,
      topWeight,
      minWeight,
      totalReps,
      avgReps,
      minRepsDone,
      maxRepsDone,
      bestOrm,
      setPattern,
      repDropOffPct,
      dropThreshold,
      highDropOff,
      adviceStep,
      stepJumpPct,
      maxWeight,
      hasMaxWeight,
      maxWeightReached,
      nextIncreaseExceedsMax,
      limitActive,
      incompleteVolume,
      hitTopCount,
      belowMinCount,
      hitTopOnAll,
      hitTopOnMajority,
      belowMinOnMajority,
      useRir,
      hasRir,
      avgRir,
      isZeroRir,
      isEasyRir,
      histSummaries,
      consecutiveTopHits,
      consecutiveBelowMin,
      cleanSessionsCount,
      stagnationSessions,
      hadGoodPreviousSession,
      methodId,
      methodSource,
      methodMeta: S.TRAINING_METHODS[methodId] || S.TRAINING_METHODS.double,
      consolidationMode,
      currentRestSec,
      restBounds,
      suggestedRestSec,
      restIssue,
      sessionMuscleSets: Math.max(plannedSets, parseInt(ctx.sessionMuscleSets, 10) || plannedSets),
      weeklyMuscleInfo: ctx.weeklyMuscleInfo || null,
      monthlyMuscleInfo: ctx.monthlyMuscleInfo || null,
      isLiveEstimate: Boolean(ctx.isLiveEstimate)
    };
  }

  /**
   * Crea un passo del ragionamento con lo stesso contenuto in tre registri:
   * discorsivo/semplice, standard e sintetico/tecnico. Il livello scelto
   * dall'utente viene applicato solo in fase di rendering (app.js).
   */
  function reasonStep(icon, label, texts) {
    const src = texts || {};
    const standard = src.standard || src.detail || src.simple || src.advanced || "";
    return {
      icon,
      label,
      detail: standard,
      simple: src.simple || standard,
      advanced: src.advanced || standard
    };
  }

  /**
   * Valuta necessità di scarico (deload) su base multi-seduta e volume settimanale.
   */
  function evaluateDeload(facts) {
    if (facts.isLiveEstimate && facts.incompleteVolume) return null;
    const hs = facts.histSummaries;
    if (hs.length < 2 || facts.topWeight <= 0) return null;

    const deloadStep = facts.adviceStep >= 10 ? 5 : Math.min(2.5, facts.adviceStep);
    const deloadWeight = Math.max(0, roundToStep(facts.topWeight * 0.85, deloadStep));

    // Trigger 1: 1RM in calo per 3 sedute consecutive >= 5%
    if (
      hs.length >= 3 &&
      hs[0].bestOrm > 0 &&
      hs[0].bestOrm < hs[1].bestOrm &&
      hs[1].bestOrm < hs[2].bestOrm &&
      ((hs[2].bestOrm - hs[0].bestOrm) / hs[2].bestOrm) >= 0.05
    ) {
      return {
        reason: "1RM in calo per 3 sedute consecutive (≥5%): scarico (−15% carico) per smaltire fatica accumulata.",
        reasonSimple: "Nelle ultime tre sedute hai sollevato sempre meno. Un periodo più leggero (−15% di carico) ti aiuta a recuperare e a ripartire più forte.",
        reasonAdvanced: "1RM stimato in calo per 3 sedute consecutive (≥5%) → deload −15% per smaltimento fatica.",
        deloadWeight,
        targetReps: facts.range.min,
        reduceSets: facts.plannedSets >= 4
      };
    }

    // Trigger 2: 2 sedute consecutive sotto il minimo (a cedimento o con calo marcato)
    if (
      facts.consecutiveBelowMin >= 2 &&
      ((hs[0].avgRir !== null && hs[0].avgRir <= 0.5 && hs[1].avgRir !== null && hs[1].avgRir <= 0.5) ||
        (hs[0].minReps < facts.range.min - 1 && hs[1].minReps < facts.range.min - 1))
    ) {
      return {
        reason: "2 sedute consecutive sotto il target con alta fatica: uno scarico (−15%) accelera il recupero.",
        reasonSimple: "Da due sedute fai fatica a chiudere le ripetizioni previste. Alleggerire del 15% per un po' ti permette di recuperare e tornare a spingere.",
        reasonAdvanced: "2 sedute consecutive sotto target con fatica elevata (RIR ≤0,5 o calo marcato) → deload −15%.",
        deloadWeight,
        targetReps: facts.range.min,
        reduceSets: facts.plannedSets >= 4
      };
    }

    // Trigger 3: stallo 3+ sedute con volume alto.
    // La finestra di 28 giorni evita che un picco isolato della settimana
    // di calendario faccia scattare uno scarico.
    const wInfo = facts.weeklyMuscleInfo;
    const mInfo = facts.monthlyMuscleInfo;
    const monthlyReliable = Boolean(mInfo && mInfo.reliable);
    const monthlyHigh = monthlyReliable && (mInfo.zone === "high_mrv" || mInfo.weeklyAvg >= mInfo.landmarks.mavHigh);
    const acuteHigh = Boolean(wInfo && wInfo.zone === "high_mrv");
    // Con almeno 3 settimane di storico decide la media mensile: un picco
    // isolato della settimana di calendario non basta per lo scarico.
    const volumeHighSignal = monthlyReliable ? monthlyHigh : acuteHigh;
    if (facts.stagnationSessions >= 3 && volumeHighSignal) {
      const volParts = [];
      if (monthlyHigh) volParts.push(`media 4 settimane ${formatDec(mInfo.weeklyAvg)} serie/sett.`);
      if (wInfo && (acuteHigh || !monthlyHigh)) volParts.push(`volume settimanale ${formatDec(wInfo.total)} serie`);
      const volTxt = volParts.join(" e ");
      const muscle = (mInfo && mInfo.muscleGroup) || (wInfo && wInfo.muscleGroup) || "il gruppo muscolare";
      return {
        reason: `Stallo da ${facts.stagnationSessions} sedute con ${volTxt} su ${muscle}: settimana di scarico consigliata.`,
        reasonSimple: `Sono ${facts.stagnationSessions} sedute che il peso non sale e il volume per ${muscle} è alto${monthlyReliable ? " anche guardando le ultime 4 settimane" : ""}. Una settimana più leggera ti aiuta a sbloccarti.`,
        reasonAdvanced: `Stallo ${facts.stagnationSessions} sedute + ${volTxt} su ${muscle} → deload 1 settimana.`,
        deloadWeight,
        targetReps: facts.range.min,
        reduceSets: true
      };
    }

    return null;
  }

  /**
   * Calcolo automatico aumento numero di serie (es. 3 -> 4 serie) con 5 criteri evidence-based.
   */
  function evaluateSetProgression(facts, deload) {
    if (facts.isLiveEstimate || deload || facts.topWeight <= 0) return null;
    if (facts.methodId === "myo_reps") return null;

    const maxExSets = facts.isForza ? 4 : 5;
    if (facts.plannedSets < 2 || facts.plannedSets >= maxExSets) return null;

    // Cap anti junk-volume in singola seduta (5-8 serie per gruppo muscolare)
    if (facts.sessionMuscleSets >= 8) return null;

    // Margine settimanale e medio: il breve termine non basta, serve che
    // anche la media delle ultime 4 settimane non sia già alta.
    const wInfo = facts.weeklyMuscleInfo;
    const mInfo = facts.monthlyMuscleInfo;
    const monthlyReliable = Boolean(mInfo && mInfo.reliable);
    const monthlyNearHigh = monthlyReliable && (mInfo.zone === "high_mrv" || mInfo.weeklyAvg >= mInfo.landmarks.mavHigh);
    if (wInfo && (wInfo.zone === "high_mrv" || wInfo.total >= wInfo.landmarks.mavHigh)) {
      return null;
    }
    if (monthlyNearHigh) {
      return null;
    }

    // Qualità dimostrata: nessuna serie sotto range, basso drop-off, non a RIR 0, almeno 2 sedute pulite
    if (facts.incompleteVolume || facts.belowMinCount > 0 || facts.isZeroRir) return null;
    const maxDrop = facts.isForza ? 15 : 20;
    if (facts.repDropOffPct > maxDrop) return null;
    if (facts.cleanSessionsCount < 2) return null;

    const nextSets = facts.plannedSets + 1;
    const isLowWeeklyVol = Boolean(wInfo && (wInfo.zone === "below_mev" || wInfo.total < wInfo.landmarks.mavLow));
    const isLowMonthlyVol = Boolean(monthlyReliable && (mInfo.zone === "below_mev" || mInfo.weeklyAvg < mInfo.landmarks.mavLow));
    const isSteepJumpBridge = facts.hitTopOnAll && facts.stepJumpPct > 10;
    const isPlateauBridge = facts.stagnationSessions >= 2;

    if (!isLowWeeklyVol && !isLowMonthlyVol && !isSteepJumpBridge && !isPlateauBridge) return null;

    let reason;
    let reasonSimple;
    let reasonAdvanced;
    if (isLowWeeklyVol || isLowMonthlyVol) {
      const volBits = [];
      if (isLowWeeklyVol) volBits.push(`volume settimanale ${formatDec(wInfo.total)} serie`);
      if (isLowMonthlyVol) volBits.push(`media 4 settimane ${formatDec(mInfo.weeklyAvg)} serie/sett.`);
      const volTxt = volBits.join(" e ");
      const muscle = (mInfo && mInfo.muscleGroup) || (wInfo && wInfo.muscleGroup) || "il gruppo muscolare";
      const lowTarget = (mInfo && mInfo.landmarks.mavLow) || (wInfo && wInfo.landmarks.mavLow) || 10;
      const highTarget = (mInfo && mInfo.landmarks.mavHigh) || (wInfo && wInfo.landmarks.mavHigh) || 16;
      reason = `${facts.plannedSets} serie chiuse bene per ${facts.cleanSessionsCount} sedute (calo ${facts.repDropOffPct}%) e ${volTxt} su ${muscle} ancora sotto il range (${lowTarget}–${highTarget} serie): ha senso passare a ${nextSets} serie.`;
      reasonSimple = `Da ${facts.cleanSessionsCount} sedute chiudi bene le serie previste, ma per ${muscle} fai ancora poche serie rispetto a quelle consigliate. Aggiungere una serie ti aiuta a crescere.`;
      reasonAdvanced = `${facts.plannedSets} set chiusi per ${facts.cleanSessionsCount} sedute (drop-off ${facts.repDropOffPct}%) con ${volTxt} su ${muscle} sotto MAV (${lowTarget}–${highTarget}) → ${nextSets} set.`;
    } else if (isSteepJumpBridge) {
      reason = `Il salto di carico (+${formatDec(facts.adviceStep)} kg = +${facts.stepJumpPct}%) è ampio e chiudi ${facts.plannedSets} serie pulite (calo ${facts.repDropOffPct}%): passare a ${nextSets} serie consolida il volume (+${Math.round((1 / facts.plannedSets) * 100)}%) prima del salto.`;
      reasonSimple = `Il prossimo aumento di peso è bello grande, ma chiudi bene le serie che fai. Aggiungerne una ti dà più margine prima di alzare ancora il carico.`;
      reasonAdvanced = `Salto +${formatDec(facts.adviceStep)} kg (+${facts.stepJumpPct}%) con ${facts.plannedSets} set puliti (drop-off ${facts.repDropOffPct}%) → ${nextSets} set (+${Math.round((1 / facts.plannedSets) * 100)}% volume) come ponte.`;
    } else {
      reason = `Stallo da ${facts.stagnationSessions} sedute ma con basso calo intra-seduta (${facts.repDropOffPct}%) e margine di volume: aggiungere la ${nextSets}ª serie sblocca lo stimolo.`;
      reasonSimple = `Il peso è fermo da ${facts.stagnationSessions} sedute, però non cali molto tra una serie e l'altra. Prova ad aggiungere una serie per dare uno stimolo nuovo.`;
      reasonAdvanced = `Stallo ${facts.stagnationSessions} sedute con drop-off basso (${facts.repDropOffPct}%) e margine volume → ${nextSets} set.`;
    }

    return {
      nextSets,
      reason,
      reasonSimple,
      reasonAdvanced,
      weight: facts.topWeight,
      reps: Math.min(facts.range.max, Math.max(facts.range.min, Math.round(facts.avgReps)))
    };
  }

  /**
   * Decide se consolidare 1 seduta o aumentare subito il carico (profilo Bilanciato / Conservativo / Diretto).
   */
  function shouldConsolidateBeforeJump(facts) {
    if (facts.consolidationMode === "direct") {
      return {
        consolidate: false,
        why: "Profilo Diretto: aumento immediato al raggiungimento del tetto.",
        whySimple: "Hai scelto il profilo Diretto: appena arrivi in cima al range di ripetizioni, il peso sale subito.",
        whyAdvanced: "Profilo Diretto → incremento immediato al top range."
      };
    }

    // Margine schiacciante (+2 rip. oltre il tetto o RIR 3+) -> salita sempre giustificata
    if (facts.avgReps >= facts.range.max + 2 || facts.isEasyRir) {
      return {
        consolidate: false,
        why: "Margine evidente oltre il target: carico pronto per salire subito.",
        whySimple: "Hai superato il numero di ripetizioni previsto con margine: il peso è pronto per salire.",
        whyAdvanced: `Margine oltre target (${formatDec(facts.avgReps)} rip.${facts.isEasyRir ? ", RIR 3+" : ""}) → aumento immediato.`
      };
    }

    // 2ª seduta consecutiva al tetto (regola NSCA 2-for-2) -> confermato!
    if (facts.consecutiveTopHits >= 2) {
      return {
        consolidate: false,
        why: `Target chiuso per ${facts.consecutiveTopHits} sedute consecutive (regola 2-for-2): peso consolidato.`,
        whySimple: `Hai chiuso il massimo delle ripetizioni per ${facts.consecutiveTopHits} sedute di fila: il peso è ormai tuo, puoi salire.`,
        whyAdvanced: `Top-hit ${facts.consecutiveTopHits} sedute (2-for-2) → carico consolidato, +step.`
      };
    }

    if (facts.consolidationMode === "conservative") {
      return {
        consolidate: true,
        why: "Profilo Conservativo (2-for-2): consolida questo peso per 1 altra seduta per proteggere tendini e tecnica prima di salire.",
        whySimple: "Hai scelto il profilo Conservativo: fai un'altra seduta con questo peso per sicurezza, poi sali.",
        whyAdvanced: "Profilo Conservativo (2-for-2) → 1 seduta di consolidamento prima del +step."
      };
    }

    // Profilo Bilanciato (default):
    if (facts.isZeroRir) {
      return {
        consolidate: true,
        why: "Target chiuso al limite (RIR 0): stabilizza 1 seduta per consolidare tecnica e controllo prima di aumentare.",
        whySimple: "Hai chiuso le ripetizioni arrivando proprio al limite. Fai un'altra seduta con lo stesso peso per consolidare la tecnica, poi sali.",
        whyAdvanced: "Top range a RIR 0 → 1 seduta di consolidamento (tecnica/controllo) prima del +step."
      };
    }
    if (facts.stepJumpPct > 10) {
      return {
        consolidate: true,
        why: `1ª chiusura del target prima di un salto ampio (+${formatDec(facts.adviceStep)} kg = +${facts.stepJumpPct}%): stabilizza 1 seduta (o testa il nuovo peso solo sulla Serie 1).`,
        whySimple: `Hai chiuso il target per la prima volta, ma il prossimo aumento è bello grande (+${formatDec(facts.adviceStep)} kg). Fai un'altra seduta con questo peso, oppure prova il nuovo peso solo sulla prima serie.`,
        whyAdvanced: `Prima chiusura target con salto +${formatDec(facts.adviceStep)} kg (+${facts.stepJumpPct}%) → 1 seduta di consolidamento o bridge solo S1.`
      };
    }
    if (facts.isForza && !facts.hasRir && facts.repDropOffPct > 10) {
      return {
        consolidate: true,
        why: "In Forza il carico va consolidato con velocità costante su tutte le serie prima di salire.",
        whySimple: "Nella forza conta la velocità: se le ripetizioni calano tra le serie, meglio consolidare il peso ancora un po' prima di salire.",
        whyAdvanced: `Forza senza RIR con drop-off ${facts.repDropOffPct}% → consolidamento (velocità costante).`
      };
    }
    return {
      consolidate: false,
      why: `Salto sostenibile (+${facts.stepJumpPct}%) e chiusura pulita su tutte le serie: pronto a progredire.`,
      whySimple: "L'aumento di peso è ragionevole e hai chiuso bene tutte le serie: puoi salire.",
      whyAdvanced: `Salto +${facts.stepJumpPct}% sostenibile con chiusura pulita → progressione.`
    };
  }

  function buildDdpBridgeSets(facts, incWeight) {
    const sets = [];
    for (let i = 0; i < facts.plannedSets; i++) {
      if (i === 0) {
        sets.push({ weight: incWeight, reps: facts.range.min });
      } else {
        sets.push({ weight: facts.topWeight, reps: facts.range.max });
      }
    }
    return sets;
  }

  /**
   * Stadio 2 — Motore principale per esercizio.
   */
  function evaluateExercise(ctx) {
    const facts = extractFacts(ctx);
    const ex = ctx.ex || {};
    const reasoning = [];

    if (!facts.n) return null;

    if (facts.topWeight <= 0) {
      // Corpo libero / esercizi a carico esterno 0: niente dead-end "calibra il carico",
      // proponi la progressione sulle ripetizioni (o la zavorra, se l'utente la registra).
      const liveIncomplete = facts.isLiveEstimate && facts.incompleteVolume;
      const remainingSets = Math.max(0, facts.plannedSets - facts.n);
      const targetReps = Math.min(
        facts.range.max + 5,
        Math.max(facts.range.min, Math.round(facts.avgReps) + (facts.avgReps < facts.range.max ? 1 : 2))
      );
      const startReps = Math.max(facts.range.min, Math.min(facts.range.max, Math.round(facts.avgReps)));

      let action = "maintain";
      let title;
      let reason;
      if (liveIncomplete && remainingSets > 0) {
        action = "maintain";
        title = `🎯 Completa ${remainingSets === 1 ? "l'ultima serie" : `le ${remainingSets} serie rimaste`} (corpo libero)`;
        reason = `Senza carico esterno la progressione è sulle ripetizioni: chiudi il volume di oggi puntando ad almeno ${startReps} rip. per serie.`;
      } else if (facts.hitTopOnAll || facts.avgReps >= facts.range.max + 1) {
        action = "increase";
        title = `📈 Corpo libero: punta a ${targetReps} rip.`;
        reason = `Hai chiuso il tetto del range (${facts.range.max}+ rip.) su tutte le serie senza carico: sali a ${targetReps} rip. per serie, oppure aggiungi zavorra e registra i kg.`;
      } else if (facts.belowMinOnMajority && facts.consecutiveBelowMin >= 2) {
        action = "decrease";
        title = `🎯 Corpo libero: torna a ${startReps} rip. pulite`;
        reason = `Serie sotto il minimo per più sedute: riduci il target a ${startReps} rip. o usa una variante più facile, poi riparti.`;
      } else {
        title = `🎯 Corpo libero: mantieni e aggiungi ripetizioni (target ${startReps + 1} rip.)`;
        reason = `Media attuale ${formatDec(facts.avgReps)} rip. su ${facts.range.min}–${facts.range.max}: aggiungi +1 rip. pulita per serie prima di alzare il target.`;
      }

      const suggestedReps = liveIncomplete
        ? startReps
        : (action === "increase" ? targetReps : action === "decrease" ? startReps : Math.min(facts.range.max, startReps + 1));
      return {
        action,
        methodId: facts.methodId,
        methodLabel: facts.methodMeta.shortLabel,
        methodFullLabel: facts.methodMeta.label,
        categoryLabel: facts.categoryLabel,
        title,
        reason,
        diagnosticTip: "Se usi zavorra, manubri o una macchina, registra i kg: il motore calcolerà anche i salti di carico.",
        suggestedWeight: null,
        suggestedReps,
        suggestedSets: null,
        actions: [{
          type: "apply_uniform",
          primary: true,
          label: `Imposta target ${suggestedReps} rip.`,
          payload: { reps: suggestedReps }
        }],
        reasoning: [
          reasonStep("🎯", `Metodo attivo: ${facts.methodMeta.label}`, {
            simple: `Qui non c'è un peso esterno da registrare: lavoriamo sulle ripetizioni. L'obiettivo è ${facts.categoryLabel.toLowerCase()}, con ${facts.plannedSets} serie da ${facts.range.min} a ${facts.range.max} ripetizioni.`,
            standard: `Scopo ${facts.categoryLabel} (${facts.plannedSets} × ${facts.range.min}–${facts.range.max} rip.).`,
            advanced: `Metodo ${facts.methodMeta.label} · ${facts.categoryLabel} ${facts.plannedSets}×${facts.range.min}–${facts.range.max} · progressione a reps (carico esterno 0).`
          }),
          reasonStep(
            "📊",
            liveIncomplete
              ? `Seduta in corso (${facts.n}/${facts.plannedSets} serie)`
              : `Ultima seduta (${facts.n}/${facts.plannedSets} serie)`,
            {
              simple: `Hai fatto queste ripetizioni: ${facts.validSets.map(s => s.reps).join(", ")}. In totale ${facts.totalReps} ripetizioni, senza peso esterno.`,
              standard: `Ripetizioni: [${facts.validSets.map(s => s.reps).join(", ")}] (tot. ${facts.totalReps}) · Nessun carico esterno registrato.`,
              advanced: `Reps [${facts.validSets.map(s => s.reps).join(", ")}] · tot ${facts.totalReps} · carico esterno assente.`
            }
          )
        ],
        deload: null,
        setProgression: null
      };
    }

    // ------------------------------------------------------------------
    // LIMITE PESO MASSIMO MACCHINA
    // Al raggiungimento (o se il prossimo salto supererebbe il max) non
    // proporre mai aumenti oltre il limite: passa a Ipertrofia (più rip.,
    // recupero adeguato) oppure lavora a ripetizioni sul max con alternative.
    // ------------------------------------------------------------------
    if (facts.limitActive) {
      const maxW = facts.maxWeight;
      const atLimit = facts.topWeight >= maxW - 0.001;
      const alreadyIpertrofia = !facts.isForza && !facts.isCore;
      const recommendedRest = Math.max(10, Math.round(S.estimateRecommendedRestSec(
        Object.assign({}, ex, { focus: "Ipertrofia", stimulus: "Ipertrofia" }),
        "Ipertrofia",
        Boolean(ctx.isSuperset),
        ex.progressionMethod === "myo_reps" ? "myo_reps" : "auto"
      ) || 90));
      const limitLabel = atLimit
        ? `Limite macchina raggiunto: ${formatDec(facts.topWeight)} kg = max ${formatDec(maxW)} kg`
        : `Sei a ${formatDec(facts.topWeight)} kg su max ${formatDec(maxW)} kg: il prossimo salto supererebbe il limite`;
      const muscleLabel = ex.muscleGroup || "lo stesso muscolo";
      let action;
      let title;
      let reason;
      let suggestedReps;
      let actions;
      if (!alreadyIpertrofia) {
        action = "maintain";
        suggestedReps = 8;
        title = `🏁 ${limitLabel} → passa a Ipertrofia (8–12 rip.)`;
        reason = `Non salire oltre il peso massimo della macchina: cambia stimolo con Ipertrofia, più ripetizioni (8–12) e recupero adeguato (${formatRestShort(recommendedRest)}), oppure scegli un esercizio alternativo per ${muscleLabel}.`;
        actions = [
          {
            type: "switch_stimulus",
            primary: true,
            label: `🎯 Passa a Ipertrofia (8–12 rip. · ${formatRestShort(recommendedRest)})`,
            payload: {
              focus: "Ipertrofia",
              stimulus: "Ipertrofia",
              repsTarget: "8–12",
              restSec: recommendedRest
            }
          },
          {
            type: "pick_alternative",
            primary: false,
            label: "🔄 Scegli esercizio alternativo",
            payload: { muscleGroup: ex.muscleGroup || "" }
          }
        ];
      } else {
        action = "maintain";
        suggestedReps = Math.min(facts.range.max, Math.max(facts.range.min, Math.round(facts.avgReps) + 1));
        title = `🏁 ${limitLabel} · resta in Ipertrofia e lavora di ripetizioni (${suggestedReps} rip.)`;
        reason = `Sei al carico massimo della macchina: non aumentare oltre. Resta in Ipertrofia, porta le serie a ${suggestedReps} ripetizioni pulite e valuta un esercizio alternativo per ${muscleLabel}.`;
        actions = [
          {
            type: "apply_uniform",
            primary: true,
            label: `📈 Max ${formatDec(maxW)} kg × ${suggestedReps} rip.`,
            payload: { weight: maxW, reps: suggestedReps }
          },
          {
            type: "pick_alternative",
            primary: false,
            label: "🔄 Scegli esercizio alternativo",
            payload: { muscleGroup: ex.muscleGroup || "" }
          }
        ];
      }
      const maxLabel = `Limite macchina ${formatDec(maxW)} kg (${atLimit ? `raggiunto a ${formatDec(facts.topWeight)} kg` : `prossimo salto oltre il max da ${formatDec(facts.topWeight)} kg`})`;
      const reasoning = [
        reasonStep("🏁", "Limite peso massimo macchina", {
          simple: `Questo macchinario arriva al massimo a ${formatDec(maxW)} kg. Hai usato ${formatDec(facts.topWeight)} kg: non possiamo consigliarti di salire ancora oltre.`,
          standard: `${maxLabel}: nessun aumento oltre il tetto. ${alreadyIpertrofia ? "Mantieni il carico massimo e progredisci sulle ripetizioni." : "Cambia stimolo passando a Ipertrofia (più ripetizioni, recupero adeguato)."}`,
          advanced: `${maxLabel} · top ${formatDec(facts.topWeight)} kg · cap ${formatDec(maxW)} kg · ${alreadyIpertrofia ? "progressione a reps sul max" : "switch stimolo Forza→Ipertrofia"}.`
        }),
        reasonStep("🎯", alreadyIpertrofia ? "Piano Ipertrofia al max" : "Cambio stimolo consigliato", {
          simple: alreadyIpertrofia
            ? `Resta sul carico massimo di ${formatDec(maxW)} kg e cerca ${suggestedReps} ripetizioni pulite per serie. Se vuoi cambiare, scegli un altro esercizio per lo stesso muscolo.`
            : `Passa a Ipertrofia: più ripetizioni (8–12) e recupero adeguato (${formatRestShort(recommendedRest)}). In alternativa scegli un esercizio alternativo per lo stesso muscolo.`,
          standard: alreadyIpertrofia
            ? `Ipertrofia già attiva: max ${formatDec(maxW)} kg × ${suggestedReps} rip. (range ${facts.range.min}–${facts.range.max}) · alternative stesso muscolo consigliate.`
            : `Switch a Ipertrofia: 8–12 rip. · recupero ${formatRestShort(recommendedRest)} · alternative stesso muscolo consigliate.`,
          advanced: alreadyIpertrofia
            ? `Cap raggiunto · focus Ipertrofia · apply_uniform ${formatDec(maxW)} kg × ${suggestedReps} rip.`
            : `Cap raggiunto · focus Forza→Ipertrofia · reps 8–12 · rest ${recommendedRest}s · alternative stesso gruppo.`
        })
      ];
      return {
        action,
        methodId: facts.methodId,
        methodLabel: facts.methodMeta.shortLabel,
        methodFullLabel: facts.methodMeta.label,
        categoryLabel: "Ipertrofia",
        title,
        reason,
        diagnosticTip: `🏁 Limite macchina ${formatDec(maxW)} kg: nessun aumento oltre il massimo. ${alreadyIpertrofia ? "Progredisci sulle ripetizioni al max" : "Passa a Ipertrofia (più rip., recupero adeguato)"} oppure scegli un esercizio alternativo per ${muscleLabel}.`,
        suggestedWeight: maxW,
        suggestedReps,
        suggestedSets: null,
        actions,
        reasoning,
        isDeload: false,
        deload: null,
        setProgression: null,
        limitReached: true,
        facts
      };
    }

    const incWeight = Math.round((facts.topWeight + facts.adviceStep) * 100) / 100;
    const decWeight = Math.max(0, Math.round((facts.topWeight - facts.adviceStep) * 100) / 100);
    const deload = evaluateDeload(facts);
    const setProg = evaluateSetProgression(facts, deload);

    // Popola i fatti base nel trace di ragionamento
    reasoning.push(reasonStep("🎯", `Metodo attivo: ${facts.methodMeta.label}`, {
      simple: `Lavoriamo su ${facts.plannedSets} serie da ${facts.range.min} a ${facts.range.max} ripetizioni, con un obiettivo di ${facts.categoryLabel.toLowerCase()}. Il peso si muove di ${formatDec(facts.adviceStep)} kg per volta.`,
      standard: `Scopo ${facts.categoryLabel} (${facts.plannedSets}×${facts.range.min}–${facts.range.max}) · Incremento ±${formatDec(facts.adviceStep)} kg (${facts.stepJumpPct > 0 ? "+" + facts.stepJumpPct + "%" : "—"}).`,
      advanced: `${facts.categoryLabel} ${facts.plannedSets}×${facts.range.min}–${facts.range.max} · step ±${formatDec(facts.adviceStep)} kg${facts.stepJumpPct > 0 ? ` (+${facts.stepJumpPct}%)` : ""}.`
    }));
    reasoning.push(reasonStep(
      "📊",
      facts.isLiveEstimate
        ? `Seduta in corso (${facts.n}/${facts.plannedSets} serie)`
        : `Ultima seduta (${facts.n}/${facts.plannedSets} serie)`,
      {
        simple: `Hai usato ${formatDec(facts.topWeight)} kg e hai fatto queste ripetizioni: ${facts.validSets.map(s => s.reps).join(", ")}, per un totale di ${facts.totalReps}.${facts.repDropOffPct > 0 ? ` Tra la prima e l'ultima serie hai perso il ${facts.repDropOffPct}% delle ripetizioni.` : ""}${facts.hasRir ? ` Il RIR medio è ${formatDec(facts.avgRir)}: in pratica ti restavano circa ${formatDec(facts.avgRir)} ripetizioni di riserva.` : ""}`,
        standard: `Carico ${facts.isLiveEstimate ? "attuale" : "top"} ${formatDec(facts.topWeight)} kg · Ripetizioni: [${facts.validSets.map(s => s.reps).join(", ")}] (tot. ${facts.totalReps})${facts.repDropOffPct > 0 ? " · Calo S1→ultima: " + facts.repDropOffPct + "%" : ""}${facts.hasRir ? " · RIR medio " + formatDec(facts.avgRir) : ""}.`,
        advanced: `Top ${formatDec(facts.topWeight)} kg · reps [${facts.validSets.map(s => s.reps).join(", ")}] · tot ${facts.totalReps}${facts.repDropOffPct > 0 ? ` · drop-off S1→Sn ${facts.repDropOffPct}%` : ""}${facts.hasRir ? ` · RIR medio ${formatDec(facts.avgRir)}` : ""}.`
      }
    ));
    if (facts.histSummaries.length >= 2) {
      reasoning.push(reasonStep("🗓️", `Trend multi-seduta (${facts.histSummaries.length} sedute)`, {
        simple: `Nelle ultime ${facts.histSummaries.length} sedute hai chiuso il massimo delle ripetizioni ${facts.consecutiveTopHits} volte e sei rimasto sotto il minimo ${facts.consecutiveBelowMin} volte.${facts.stagnationSessions >= 3 ? ` Il peso è fermo da ${facts.stagnationSessions} sedute.` : ""}`,
        standard: `Conferme al tetto: ${facts.consecutiveTopHits} · Sedute sotto minimo: ${facts.consecutiveBelowMin}${facts.stagnationSessions >= 3 ? " · Stallo rilevato (" + facts.stagnationSessions + " sedute)" : ""}.`,
        advanced: `Storico ${facts.histSummaries.length} sedute · top-hit ${facts.consecutiveTopHits} · below-min ${facts.consecutiveBelowMin}${facts.stagnationSessions >= 3 ? ` · stallo ${facts.stagnationSessions}` : ""}.`
      }));
    }
    if (facts.weeklyMuscleInfo) {
      const w = facts.weeklyMuscleInfo;
      const zLbl = w.zone === "below_mev" ? "Sotto MEV" : (w.zone === "high_mrv" ? "Alto / MRV" : "Ottimale MAV");
      const zSimple = w.zone === "below_mev" ? "sotto il minimo consigliato" : (w.zone === "high_mrv" ? "sopra il massimo consigliato" : "nel range giusto");
      reasoning.push(reasonStep("🧱", `Volume settimanale ${w.muscleGroup}`, {
        simple: `Questa settimana hai fatto circa ${formatDec(w.total)} serie per ${w.muscleGroup}, di cui ${w.direct} direttamente. La zona consigliata va da ${w.landmarks.mavLow} a ${w.landmarks.mavHigh} serie: sei ${zSimple}.`,
        standard: `${formatDec(w.total)} serie effettive (${w.direct} dir.${w.indirect > 0 ? " + " + formatDec(w.indirect) + " ind." : ""}) · Zona: ${zLbl} (target ${w.landmarks.mavLow}–${w.landmarks.mavHigh}).`,
        advanced: `${formatDec(w.total)} set eff. (${w.direct} dir.${w.indirect > 0 ? ` + ${formatDec(w.indirect)} ind.` : ""}) · ${zLbl} · MAV ${w.landmarks.mavLow}–${w.landmarks.mavHigh}.`
      }));
    }
    if (facts.monthlyMuscleInfo && (facts.monthlyMuscleInfo.total > 0 || facts.monthlyMuscleInfo.sessions > 0)) {
      const m = facts.monthlyMuscleInfo;
      const zLbl = m.zone === "below_mev" ? "Sotto MEV" : (m.zone === "high_mrv" ? "Alto / MRV" : "Ottimale MAV");
      const zSimple = m.zone === "below_mev" ? "sotto il minimo consigliato" : (m.zone === "high_mrv" ? "sopra il massimo consigliato" : "nel range giusto");
      const reliabilityTxt = m.reliable ? "" : " (dati ancora in raccolta)";
      reasoning.push(reasonStep("📈", `Volume medio 4 settimane ${m.muscleGroup}`, {
        simple: `Nelle ultime 4 settimane hai fatto in media circa ${formatDec(m.weeklyAvg)} serie a settimana per ${m.muscleGroup}${reliabilityTxt}. La zona consigliata va da ${m.landmarks.mavLow} a ${m.landmarks.mavHigh} serie: sei ${zSimple}.`,
        standard: `Media ${formatDec(m.weeklyAvg)} serie/sett. (${formatDec(m.total)} set in ${m.windowDays} giorni · ${m.sessions} sedute)${reliabilityTxt} · Zona: ${zLbl} (target ${m.landmarks.mavLow}–${m.landmarks.mavHigh}).`,
        advanced: `28d: ${formatDec(m.total)} set → ${formatDec(m.weeklyAvg)} set/wk (${m.sessions} sedute / ${m.weeks} settimane)${m.reliable ? "" : " · unreliable"} · ${zLbl} · MAV ${m.landmarks.mavLow}–${m.landmarks.mavHigh}.`
      }));
    }

    let result = null;

    // ------------------------------------------------------------------
    // GESTIONE VOLUME INCOMPLETO (es. fatte 1-2 serie su 4 pianificate)
    // ------------------------------------------------------------------
    if (facts.incompleteVolume && !facts.isLiveEstimate && facts.avgReps < facts.range.max + 3 && !facts.belowMinOnMajority) {
      reasoning.push(reasonStep("⚠️", "Volume incompleto", {
        simple: `Hai fatto solo ${facts.n} serie su ${facts.plannedSets} previste. Prima di aumentare il peso conviene completare tutte le serie.`,
        standard: `Hai svolto ${facts.n} serie su ${facts.plannedSets} pianificate: completa prima tutte le serie prima di salire di peso.`,
        advanced: `Volume ${facts.n}/${facts.plannedSets} · incremento sospeso finché il volume non è completo.`
      }));
      result = {
        action: "maintain",
        title: `🎯 Completa ${facts.plannedSets} serie a ${formatDec(facts.topWeight)} kg`,
        reason: `Nell'ultima seduta hai registrato ${facts.n}/${facts.plannedSets} serie: chiudi tutto il volume previsto prima di aumentare il carico.`,
        suggestedWeight: facts.topWeight,
        suggestedReps: Math.min(facts.range.max, Math.max(facts.range.min, Math.round(facts.avgReps))),
        suggestedSets: null,
        actions: [{
          type: "apply_uniform",
          primary: true,
          label: `Applica ${formatDec(facts.topWeight)} kg × ${Math.min(facts.range.max, Math.max(facts.range.min, Math.round(facts.avgReps)))}`,
          payload: { weight: facts.topWeight, reps: Math.min(facts.range.max, Math.max(facts.range.min, Math.round(facts.avgReps))) }
        }]
      };
    }

    // ------------------------------------------------------------------
    // GUARDIA SEDUTA IN CORSO (metodi multi-sessione)
    // Con una stima parziale (serie ancora da fare) Top-Set/Back-Off,
    // Wave e Myo-Reps non devono proporre un salto di carico a metà
    // seduta: il carico si cambia nella seduta successiva.
    // ------------------------------------------------------------------
    if (
      !result &&
      facts.isLiveEstimate &&
      facts.incompleteVolume &&
      (facts.methodId === "top_backoff" || facts.methodId === "wave" || facts.methodId === "myo_reps")
    ) {
      const remaining = Math.max(1, facts.plannedSets - facts.n);
      const remainingTxt = remaining === 1 ? "l'ultima serie" : `le ${remaining} serie rimaste`;
      const isMyo = facts.methodId === "myo_reps";
      const targetR = isMyo
        ? Math.min(5, facts.range.max)
        : Math.min(facts.range.max, Math.max(facts.range.min, facts.maxRepsDone + 1));
      // Carichi delle serie rimaste già presenti nella bozza: se non sono
      // uniformi non offriamo un'azione che li appiattirebbe.
      const guardPending = Array.isArray(ctx.pendingSets) ? ctx.pendingSets : null;
      const guardWeights = guardPending
        ? guardPending.map(s => S.parseNum(s && s.weight)).filter(w => w > 0)
        : [];
      const guardUniform = guardWeights.length === 0 ||
        guardWeights.every(w => Math.abs(w - guardWeights[0]) < 0.001);
      const displayWeight = guardPending
        ? (guardUniform ? (guardWeights[0] || facts.topWeight) : null)
        : facts.topWeight;
      const weightTxt = displayWeight != null ? ` a ${formatDec(displayWeight)} kg` : " (piano attuale)";
      reasoning.push(reasonStep("⏳", "Seduta in corso", {
        simple: `Oggi stai seguendo il metodo ${facts.methodMeta.label}. Il peso non si cambia a metà allenamento: finisci le serie rimaste a ${formatDec(facts.topWeight)} kg e decideremo il salto alla prossima seduta.`,
        standard: `Metodo ${facts.methodMeta.label}: oggi chiudi il volume a ${formatDec(facts.topWeight)} kg; il salto di carico si decide a fine seduta.`,
        advanced: `${facts.methodMeta.label} · volume residuo a ${formatDec(facts.topWeight)} kg · progressione carico rimandata a fine sessione.`
      }));
      result = {
        action: "maintain",
        title: isMyo
          ? `🔥 Myo-Reps: completa ${remainingTxt}${weightTxt}`
          : `🎯 Completa ${remainingTxt}${weightTxt}`,
        reason: isMyo
          ? `Attivazione chiusa (${facts.validSets[0].reps} rip.): prosegui con mini-serie da 3–5 rip. e pause di 15–20 s. Il carico per la prossima seduta si calcola a fine allenamento.`
          : displayWeight != null
            ? `Non alzare il carico a metà seduta: chiudi ${remainingTxt} a ${formatDec(displayWeight)} kg puntando ad almeno ${targetR} rip. Il salto di carico lo decidiamo a fine allenamento.`
            : `Non alzare il carico a metà seduta: mantieni i carichi del piano e completa le ripetizioni previste. Il salto di carico lo decidiamo a fine allenamento.`,
        suggestedWeight: displayWeight != null ? displayWeight : facts.topWeight,
        suggestedReps: targetR,
        suggestedSets: null,
        actions: (isMyo || displayWeight == null) ? [] : [{
          type: "apply_uniform",
          primary: true,
          label: `Applica ${formatDec(displayWeight)} kg × ${targetR}`,
          payload: { weight: displayWeight, reps: targetR }
        }]
      };
    }

    // ------------------------------------------------------------------
    // METODO 1: TOP-SET + BACK-OFF (RPT)
    // ------------------------------------------------------------------
    if (!result && facts.methodId === "top_backoff") {
      // Il Top-Set è la serie col carico più alto, non necessariamente la prima
      // (con piramidali crescenti la Serie 1 è la più leggera).
      const topSet = facts.validSets.reduce((best, s) => (s.weight > best.weight ? s : best), facts.validSets[0]);
      const topW = topSet.weight;
      const topR = topSet.reps;
      const backOffRangeMin = Math.min(15, facts.range.max + 2);
      const backOffRangeMax = Math.min(18, backOffRangeMin + 2);
      const alreadyScaled = facts.setPattern === "top_backoff" && facts.n >= 2;
      const backSets = alreadyScaled ? facts.validSets.slice(1) : [];
      const curBackW = alreadyScaled
        ? Math.max(...backSets.map(s => s.weight))
        : Math.max(facts.adviceStep, roundToStep(topW * 0.9, facts.adviceStep));

      let nextTopW = topW;
      let nextTopR = Math.min(facts.range.max, Math.max(facts.range.min, topR + 1));
      let action = "maintain";
      let title;
      let reason;

      if (topR < facts.range.min) {
        if (facts.consecutiveBelowMin <= 1 && facts.hadGoodPreviousSession && topR >= facts.range.min - 1) {
          action = "maintain";
          nextTopW = topW;
          nextTopR = facts.range.min;
          title = `🎯 Giornata no: mantieni Top-Set ${formatDec(topW)} kg`;
          reason = `Top-Set leggermente sotto (${topR} < ${facts.range.min}), ma la seduta precedente era positiva: riprova prima di ridurre.`;
        } else {
          action = "decrease";
          nextTopW = Math.max(0, Math.round((topW - facts.adviceStep) * 100) / 100);
          nextTopR = facts.range.min;
          title = `📉 Riduci Top-Set a ${formatDec(nextTopW)} kg (−${formatDec(facts.adviceStep)} kg)`;
          reason = `Top-Set sotto il target (${topR} < ${facts.range.min}): alleggerisci per ritrovare esplosività sulla Serie 1.`;
        }
      } else if (topR >= facts.range.max) {
        const cons = shouldConsolidateBeforeJump(Object.assign({}, facts, {
          hitTopOnAll: true,
          avgReps: topR,
          topWeight: topW
        }));
        if (cons.consolidate) {
          action = "consolidate";
          nextTopW = topW;
          nextTopR = facts.range.max;
          title = `🛡️ Consolida Top-Set ${formatDec(topW)} kg × ${facts.range.max}`;
          reason = cons.why;
        } else {
          action = "increase";
          nextTopW = Math.round((topW + facts.adviceStep) * 100) / 100;
          nextTopR = facts.range.min;
          title = `📈 Top-Set → ${formatDec(nextTopW)} kg (+${formatDec(facts.adviceStep)} kg)`;
          reason = `Top-Set chiuso (${formatDec(topW)} kg × ${topR}): sali a ${formatDec(nextTopW)} kg × ${facts.range.min} e scala i Back-Off al −10%.`;
        }
      } else {
        title = `🎯 Mantieni Top-Set ${formatDec(topW)} kg (punta a ${nextTopR} rip.)`;
        reason = alreadyScaled
          ? `Top-Set a ${topR}/${facts.range.max} rip. · Back-Off a ${formatDec(curBackW)} kg: aggiungi +1 rip. al Top-Set.`
          : `Imposta la struttura Top-Set + Back-Off: Serie 1 a ${formatDec(topW)} kg × ${nextTopR}, Serie 2–${facts.plannedSets} a ${formatDec(curBackW)} kg × ${backOffRangeMin}.`;
      }

      const nextBackW = Math.max(
        facts.adviceStep,
        Math.min(nextTopW - facts.adviceStep, roundToStep(nextTopW * 0.9, facts.adviceStep))
      );
      const backClosedAll = alreadyScaled && backSets.every(s => s.reps >= backOffRangeMax);
      const finalBackW = (action === "maintain" && backClosedAll && curBackW + facts.adviceStep < nextTopW)
        ? Math.round((curBackW + facts.adviceStep) * 100) / 100
        : (action === "increase" || action === "decrease" ? nextBackW : curBackW);
      const finalBackR = (action === "maintain" && alreadyScaled && !backClosedAll)
        ? Math.min(backOffRangeMax, Math.max(backOffRangeMin, Math.round(backSets.reduce((a, b) => a + b.reps, 0) / backSets.length) + 1))
        : backOffRangeMin;

      const suggestedSets = [];
      for (let i = 0; i < facts.plannedSets; i++) {
        suggestedSets.push(i === 0 ? { weight: nextTopW, reps: nextTopR } : { weight: finalBackW, reps: finalBackR });
      }

      reasoning.push(reasonStep("⚡", "Valutazione Top-Set + Back-Off", {
        simple: `Oggi fai la prima serie più pesante (${formatDec(nextTopW)} kg per ${nextTopR} ripetizioni) e le altre un po' più leggere, circa il 90% del carico (${formatDec(finalBackW)} kg per ${finalBackR}).`,
        standard: `Top-Set ${formatDec(nextTopW)} kg × ${nextTopR} · ${Math.max(0, facts.plannedSets - 1)} Back-Off a ${formatDec(finalBackW)} kg × ${finalBackR} (~90%).`,
        advanced: `Top ${formatDec(nextTopW)}×${nextTopR} + ${Math.max(0, facts.plannedSets - 1)}× back-off ${formatDec(finalBackW)}×${finalBackR} (≈90% top).`
      }));

      result = {
        action,
        title,
        reason,
        suggestedWeight: nextTopW,
        suggestedReps: nextTopR,
        suggestedSets,
        actions: [{
          type: "apply_sets",
          primary: true,
          label: `Applica Top ${formatDec(nextTopW)}×${nextTopR} + Back ${formatDec(finalBackW)}×${finalBackR}`,
          payload: { sets: suggestedSets }
        }]
      };
    }

    // ------------------------------------------------------------------
    // METODO 2: DOPPIA PROGRESSIONE DINAMICA (DDP — per singola serie)
    // ------------------------------------------------------------------
    if (!result && facts.methodId === "dynamic_double") {
      if (facts.belowMinOnMajority && (facts.consecutiveBelowMin >= 2 || facts.minRepsDone < facts.range.min - 2)) {
        result = {
          action: "decrease",
          title: `📉 Riduci a ${formatDec(decWeight)} kg (−${formatDec(facts.adviceStep)} kg)`,
          reason: `Ripetizioni sotto il target (${facts.minRepsDone} < ${facts.range.min}) su più serie: rientra nel range ${facts.range.min}–${facts.range.max}.`,
          suggestedWeight: decWeight,
          suggestedReps: facts.range.min,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Applica ${formatDec(decWeight)} kg × ${facts.range.min}`,
            payload: { weight: decWeight, reps: facts.range.min }
          }]
        };
      } else if (facts.belowMinOnMajority && facts.consecutiveBelowMin <= 1 && facts.hadGoodPreviousSession) {
        result = {
          action: "maintain",
          title: `🎯 Giornata no: mantieni ${formatDec(facts.topWeight)} kg`,
          reason: `1 sola seduta sotto il minimo (${facts.minRepsDone} < ${facts.range.min}) dopo una seduta positiva: mantieni il carico e riprova.`,
          suggestedWeight: facts.topWeight,
          suggestedReps: facts.range.min,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Mantieni ${formatDec(facts.topWeight)} kg × ${facts.range.min}`,
            payload: { weight: facts.topWeight, reps: facts.range.min }
          }]
        };
      } else {
        const consAll = (!facts.isLiveEstimate || !facts.incompleteVolume) && facts.hitTopOnAll
          ? shouldConsolidateBeforeJump(facts)
          : { consolidate: false, why: "" };
        if ((!facts.isLiveEstimate || !facts.incompleteVolume) && facts.hitTopOnAll && consAll.consolidate) {
          const bridgeSets = buildDdpBridgeSets(facts, incWeight);
          reasoning.push(reasonStep("🛡️", "Consolidamento Bilanciato", {
            simple: consAll.whySimple || consAll.why,
            standard: consAll.why,
            advanced: consAll.whyAdvanced || consAll.why
          }));
          result = {
            action: "consolidate",
            title: `🛡️ Consolida ${formatDec(facts.topWeight)} kg × ${facts.range.max} (1 seduta)`,
            reason: consAll.why,
            suggestedWeight: facts.topWeight,
            suggestedReps: facts.range.max,
            suggestedSets: null,
            actions: [
              {
                type: "apply_uniform",
                primary: true,
                label: `Consolida ${formatDec(facts.topWeight)} kg × ${facts.range.max}`,
                payload: { weight: facts.topWeight, reps: facts.range.max }
              },
              {
                type: "apply_sets",
                primary: false,
                label: `Prova ${formatDec(incWeight)} kg solo su Serie 1`,
                payload: { sets: bridgeSets }
              }
            ]
          };
        } else {
          const isPartialLive = facts.isLiveEstimate && facts.incompleteVolume;
          const isAscendingRamp = facts.setPattern === "ascending";
          const topThreshold = facts.topWeight * 0.96;
          const perSetPlan = [];
          const upgradedIndices = [];
          let workingSetCount = 0;
          // Piano attuale delle serie ancora da svolgere (dalla bozza): serve
          // per non appiattire i piramidali quando si applica il consiglio.
          const pendingPlan = Array.isArray(ctx.pendingSets) ? ctx.pendingSets : null;
          const pendingWeights = pendingPlan
            ? pendingPlan.map(s => S.parseNum(s && s.weight)).filter(w => w > 0)
            : [];
          const uniformPending = pendingWeights.length === 0 ||
            pendingWeights.every(w => Math.abs(w - pendingWeights[0]) < 0.001);

          for (let i = 0; i < facts.plannedSets; i++) {
            const isDoneSet = !isPartialLive || i < facts.n;
            const prev = facts.validSets[i] || facts.validSets[facts.validSets.length - 1];
            const prevRir = facts.useRir ? parseRirNumeric(prev.rir) : null;
            const isLighterRampSet = prev.weight < topThreshold;
            const setReady = isDoneSet && prev.reps >= facts.range.max && !(prevRir === 0 && facts.stepJumpPct > 10);

            if (!isDoneSet) {
              // Serie non ancora svolta nella stima parziale: mantieni il peso attuale senza anticipare aumenti.
              const remReps = isAscendingRamp
                ? facts.range.min
                : Math.min(facts.range.max, Math.max(facts.range.min, prev.reps));
              const pend = pendingPlan ? pendingPlan[i - facts.n] : null;
              let planWeight;
              let planReps = remReps;
              if (pendingPlan) {
                const pw = pend ? S.parseNum(pend.weight) : 0;
                const pr = pend ? Math.round(S.parseNum(pend.reps)) : 0;
                // null = non toccare il carico già presente nella bozza.
                planWeight = pw > 0 ? pw : null;
                // Con carichi non uniformi (piramidale) preserva le ripetizioni del piano.
                if (!uniformPending && pr > 0) planReps = pr;
              } else {
                planWeight = isAscendingRamp ? facts.topWeight : prev.weight;
              }
              perSetPlan.push({ weight: planWeight, reps: planReps });
              continue;
            }

            if (isAscendingRamp && isLighterRampSet) {
              // Serie di avvicinamento/piramidale crescente: non scavalca mai il carico top
              perSetPlan.push({
                weight: prev.weight,
                reps: Math.min(facts.range.max, Math.max(facts.range.min, prev.reps))
              });
              continue;
            }

            workingSetCount++;
            if (setReady) {
              let nw = Math.round((prev.weight + facts.adviceStep) * 100) / 100;
              if (isLighterRampSet && nw > facts.topWeight) {
                nw = facts.topWeight;
              }
              perSetPlan.push({ weight: nw, reps: facts.range.min });
              upgradedIndices.push(i + 1);
            } else {
              perSetPlan.push({
                weight: prev.weight,
                reps: Math.min(facts.range.max, Math.max(facts.range.min, prev.reps + 1))
              });
            }
          }

          if (isAscendingRamp) {
            reasoning.push(reasonStep("📶", "Serie a carico crescente rilevate", {
              simple: `Hai usato pesi diversi tra le serie, da ${formatDec(facts.minWeight)} a ${formatDec(facts.topWeight)} kg. Il consiglio si basa sulle serie più pesanti, quelle a ${formatDec(facts.topWeight)} kg, e non tocca quelle più leggere.`,
              standard: `Carichi da ${formatDec(facts.minWeight)} a ${formatDec(facts.topWeight)} kg: la progressione viene valutata sulle serie al carico top (${formatDec(facts.topWeight)} kg) senza far scavalcare le serie più leggere.`,
              advanced: `Ramp ${formatDec(facts.minWeight)}→${formatDec(facts.topWeight)} kg: progressione valutata sul top set (${formatDec(facts.topWeight)} kg), set leggeri esclusi.`
            }));
          }

          const allWorkingUpgraded = workingSetCount > 0 && upgradedIndices.length === workingSetCount;
          if (isPartialLive) {
            // Stima parziale: non proporre aumenti su serie già svolte. L'obiettivo
            // immediato è chiudere le serie rimaste; il salto di carico è la proiezione
            // per la prossima seduta (evita il mismatch col bottone "Applica alle serie rimaste").
            const remainingCount = Math.max(0, facts.plannedSets - facts.n);
            const planRem = perSetPlan[facts.n] || perSetPlan[perSetPlan.length - 1]
              || { weight: facts.topWeight, reps: facts.range.min };
            const targetR = Math.min(facts.range.max, Math.max(facts.range.min, Math.round(planRem.reps)));
            const displayWeight = pendingPlan
              ? (uniformPending ? (pendingWeights[0] || facts.topWeight) : null)
              : facts.topWeight;
            const projBase = pendingWeights.length
              ? Math.max(facts.topWeight, ...pendingWeights)
              : facts.topWeight;
            const projWeight = Math.round((projBase + facts.adviceStep) * 100) / 100;
            const closedSetsTxt = upgradedIndices.length > 0
              ? `${upgradedIndices.length === 1 ? "La Serie " + upgradedIndices[0] + " ha" : "Le Serie " + upgradedIndices.join(", ") + " hanno"} già chiuso ${facts.range.max}+ rip.`
              : `Media attuale ${formatDec(facts.avgReps)} rip./serie.`;
            const targetTxt = displayWeight != null
              ? `Punta a ${targetR} rip. a ${formatDec(displayWeight)} kg`
              : "Mantieni i carichi del piano e completa le ripetizioni previste";
            const projectionTxt = upgradedIndices.length > 0 && displayWeight != null
              ? ` Dalla prossima seduta sali a ${formatDec(projWeight)} kg × ${facts.range.min}.`
              : "";
            result = {
              action: "maintain",
              title: `🎯 Completa ${remainingCount === 1 ? "l'ultima serie" : `le ${remainingCount} serie rimaste`}${displayWeight != null ? ` a ${formatDec(displayWeight)} kg` : " (piano attuale)"}`,
              reason: `${closedSetsTxt} ${targetTxt} per chiudere il volume di oggi.${projectionTxt}`,
              suggestedWeight: displayWeight != null ? displayWeight : facts.topWeight,
              suggestedReps: targetR,
              suggestedSets: perSetPlan,
              actions: [{
                type: "apply_sets",
                primary: true,
                label: `Applica il piano alle ${remainingCount} serie rimaste`,
                payload: { sets: perSetPlan }
              }]
            };
          } else if (!isAscendingRamp && upgradedIndices.length === facts.plannedSets) {
            result = {
              action: "increase",
              title: `📈 Aumenta tutte le serie a ${formatDec(perSetPlan[0].weight)} kg (+${formatDec(facts.adviceStep)} kg)`,
              reason: `Tutte le serie hanno chiuso ${facts.range.max}+ rip.: sali di +${formatDec(facts.adviceStep)} kg ripartendo da ${facts.range.min} rip.`,
              suggestedWeight: perSetPlan[0].weight,
              suggestedReps: facts.range.min,
              suggestedSets: perSetPlan,
              actions: [{
                type: "apply_sets",
                primary: true,
                label: `Applica ${formatDec(perSetPlan[0].weight)} kg × ${facts.range.min}`,
                payload: { sets: perSetPlan }
              }]
            };
          } else if (isAscendingRamp && allWorkingUpgraded) {
            const topNewW = perSetPlan[upgradedIndices[0] - 1].weight;
            const summaryTxt = perSetPlan.map((s, idx) => `S${idx + 1}: ${formatDec(s.weight)}×${s.reps}`).join(" · ");
            result = {
              action: "increase",
              title: `📈 Carico top pronto → ${formatDec(topNewW)} kg (+${formatDec(facts.adviceStep)} kg)`,
              reason: `Hai chiuso ${facts.range.max}+ rip. sul carico top (${formatDec(facts.topWeight)} kg). Piano consigliato: ${summaryTxt}.`,
              suggestedWeight: topNewW,
              suggestedReps: facts.range.min,
              suggestedSets: perSetPlan,
              actions: [{
                type: "apply_sets",
                primary: true,
                label: `Applica piano (${summaryTxt})`,
                payload: { sets: perSetPlan }
              }]
            };
          } else if (upgradedIndices.length > 0) {
            const summaryTxt = perSetPlan.map((s, idx) => `S${idx + 1}: ${formatDec(s.weight)}×${s.reps}`).join(" · ");
            reasoning.push(reasonStep("🔄", "Progressione per singola serie (DDP)", {
              simple: `Le serie ${upgradedIndices.join(", ")} hanno già raggiunto ${facts.range.max} ripetizioni, quindi salgono subito di ${formatDec(facts.adviceStep)} kg. Le altre restano al peso di prima e puntano a una ripetizione in più.`,
              standard: `Serie ${upgradedIndices.join(", ")} al tetto (${facts.range.max}+ rip.) → salgono subito di +${formatDec(facts.adviceStep)} kg; le altre restano al peso attuale puntando a +1 rip.`,
              advanced: `Set ${upgradedIndices.join(", ")} @top → +${formatDec(facts.adviceStep)} kg; altri set invariati, target +1 rep.`
            }));
            result = {
              action: "increase",
              title: `📈 Sali su Serie ${upgradedIndices.join(", ")} → ${formatDec(perSetPlan[upgradedIndices[0] - 1].weight)} kg`,
              reason: `DDP: non restare bloccato dall'ultima serie. Piano consigliato: ${summaryTxt}.`,
              suggestedWeight: perSetPlan[0].weight,
              suggestedReps: perSetPlan[0].reps,
              suggestedSets: perSetPlan,
              actions: [{
                type: "apply_sets",
                primary: true,
                label: `Applica piano serie (${summaryTxt})`,
                payload: { sets: perSetPlan }
              }]
            };
          } else {
            const topSetsOnly = isAscendingRamp
              ? facts.validSets.filter(s => s.weight >= topThreshold)
              : facts.validSets;
            const refAvgReps = topSetsOnly.length
              ? topSetsOnly.reduce((a, b) => a + b.reps, 0) / topSetsOnly.length
              : facts.avgReps;
            const targetR = Math.min(facts.range.max, Math.max(facts.range.min, Math.round(refAvgReps) + 1));
            result = {
              action: "maintain",
              title: isAscendingRamp
                ? `🎯 Mantieni ${formatDec(facts.topWeight)} kg sul carico top · punta a ${targetR} rip.`
                : `🎯 Mantieni ${formatDec(facts.topWeight)} kg · punta a +1 rip.`,
              reason: isAscendingRamp
                ? `Carico crescente (${formatDec(facts.minWeight)} → ${formatDec(facts.topWeight)} kg): consolida le ripetizioni sul carico top prima di salire.`
                : `Nessuna serie ha ancora chiuso ${facts.range.max} rip.: aggiungi ripetizioni pulite verso il tetto del range.`,
              suggestedWeight: facts.topWeight,
              suggestedReps: targetR,
              suggestedSets: perSetPlan,
              actions: [{
                type: "apply_sets",
                primary: true,
                label: `Applica target (+1 rip. a ${formatDec(facts.topWeight)} kg)`,
                payload: { sets: perSetPlan }
              }]
            };
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // METODO 3: REP-GOAL (Ripetizioni Totali — ottimo per isolamenti/Core)
    // ------------------------------------------------------------------
    if (!result && facts.methodId === "rep_goal") {
      const isPartialLive = facts.isLiveEstimate && facts.incompleteVolume;
      const repGoal = facts.plannedSets * facts.range.max;
      const minGoal = facts.plannedSets * facts.range.min;
      const activeSets = isPartialLive ? facts.n : facts.plannedSets;
      const minPace = activeSets * facts.range.min;
      const goalPace = activeSets * facts.range.max;
      const remainingSets = Math.max(1, facts.plannedSets - facts.n);
      const missingToGoal = Math.max(0, repGoal - facts.totalReps);
      const missingToMin = Math.max(0, minGoal - facts.totalReps);

      reasoning.push(reasonStep("🔢", `Obiettivo Rep-Goal: ${facts.totalReps} / ${repGoal} rip.`, {
        simple: isPartialLive
          ? `Hai fatto ${facts.totalReps} ripetizioni. Per restare in linea te ne servono tra ${minPace} e ${goalPace} su ognuna delle ${activeSets} serie svolte; in tutta la seduta il minimo è ${minGoal}.`
          : `Il minimo per una seduta completa è ${minGoal} ripetizioni su ${facts.plannedSets} serie, con un range da ${facts.range.min} a ${facts.range.max} per serie.`,
        standard: isPartialLive
          ? `Passo su ${activeSets} serie svolte: ${minPace}–${goalPace} rip. · Totale seduta atteso ${minGoal}–${repGoal} rip. su ${facts.plannedSets} serie.`
          : `Minimo accettabile ${minGoal} rip. su ${facts.plannedSets} serie (range ${facts.range.min}–${facts.range.max}).`,
        advanced: isPartialLive
          ? `${facts.totalReps}/${repGoal} · passo ${activeSets} set: ${minPace}–${goalPace} · totale ${minGoal}–${repGoal} su ${facts.plannedSets}.`
          : `Rep-Goal ${repGoal} · min ${minGoal} su ${facts.plannedSets} set (${facts.range.min}–${facts.range.max}/set).`
      }));

      const belowPacePartial = isPartialLive && facts.totalReps < minPace - Math.max(1, activeSets);
      const belowFullSession = !isPartialLive && facts.totalReps < minGoal - 2 && (facts.consecutiveBelowMin >= 2 || facts.totalReps < minGoal - facts.plannedSets);

      if (belowPacePartial || belowFullSession) {
        result = {
          action: "decrease",
          title: `📉 Riduci a ${formatDec(decWeight)} kg (−${formatDec(facts.adviceStep)} kg)`,
          reason: isPartialLive
            ? `Totale parziale ${facts.totalReps} rip. su ${activeSets} serie sotto il passo minimo (${minPace}): alleggerisci per chiudere le serie rimaste nel range.`
            : `Totale ${facts.totalReps} rip. sotto il minimo (${minGoal}): alleggerisci per accumulare volume pulito.`,
          suggestedWeight: decWeight,
          suggestedReps: facts.range.min,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Applica ${formatDec(decWeight)} kg × ${facts.range.min}`,
            payload: { weight: decWeight, reps: facts.range.min }
          }]
        };
      } else if (facts.totalReps >= repGoal) {
        const cons = isPartialLive
          ? { consolidate: false, why: "" }
          : shouldConsolidateBeforeJump(Object.assign({}, facts, { hitTopOnAll: true }));
        if (cons.consolidate) {
          const bridgeSets = buildDdpBridgeSets(facts, incWeight);
          result = {
            action: "consolidate",
            title: `🛡️ Consolida ${formatDec(facts.topWeight)} kg (${facts.totalReps}/${repGoal} rip.)`,
            reason: cons.why,
            suggestedWeight: facts.topWeight,
            suggestedReps: facts.range.max,
            suggestedSets: null,
            actions: [
              {
                type: "apply_uniform",
                primary: true,
                label: `Consolida ${formatDec(facts.topWeight)} kg`,
                payload: { weight: facts.topWeight, reps: facts.range.max }
              },
              {
                type: "apply_sets",
                primary: false,
                label: `Prova ${formatDec(incWeight)} kg su Serie 1`,
                payload: { sets: bridgeSets }
              }
            ]
          };
        } else {
          result = {
            action: "increase",
            title: isPartialLive
              ? `📈 Rep-Goal (${repGoal}) già raggiunto in ${activeSets}/${facts.plannedSets} serie!`
              : `📈 Aumenta a ${formatDec(incWeight)} kg (+${formatDec(facts.adviceStep)} kg)`,
            reason: isPartialLive
              ? `Hai già totalizzato ${facts.totalReps}/${repGoal} rip.: dalla prossima seduta (o sulla serie rimasta) puoi salire a ${formatDec(incWeight)} kg × ${facts.range.min}.`
              : `Rep-Goal centrato (${facts.totalReps}/${repGoal} rip. totali): sali di +${formatDec(facts.adviceStep)} kg ripartendo da ${facts.range.min} rip.`,
            suggestedWeight: incWeight,
            suggestedReps: facts.range.min,
            suggestedSets: null,
            actions: [{
              type: "apply_uniform",
              primary: true,
              label: `Applica ${formatDec(incWeight)} kg × ${facts.range.min}`,
              payload: { weight: incWeight, reps: facts.range.min }
            }]
          };
        }
      } else if (isPartialLive) {
        const minPerRem = Math.ceil(missingToMin / remainingSets);
        const goalPerRem = Math.ceil(missingToGoal / remainingSets);
        const nextR = Math.min(facts.range.max, Math.max(facts.range.min, goalPerRem));
        result = {
          action: "maintain",
          title: `🎯 Mantieni ${formatDec(facts.topWeight)} kg (${facts.totalReps}/${repGoal} rip. · ${activeSets}/${facts.plannedSets} serie)`,
          reason: missingToMin > 0
            ? `Media ${formatDec(facts.avgReps)} rip./serie: ${remainingSets === 1 ? "sulla serie rimasta" : `sulle ${remainingSets} serie rimaste`} punta ad almeno ${minPerRem} rip. (minimo ${minGoal}) o ${goalPerRem} verso il Rep-Goal (${repGoal}).`
            : `Minimo (${minGoal} rip.) già superato! Mancano ${missingToGoal} rip. ${remainingSets === 1 ? "sull'ultima serie" : `sulle ${remainingSets} serie rimaste`} per chiudere il Rep-Goal (${repGoal}).`,
          suggestedWeight: facts.topWeight,
          suggestedReps: nextR,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Imposta ${formatDec(facts.topWeight)} kg × ${nextR}`,
            payload: { weight: facts.topWeight, reps: nextR }
          }]
        };
      } else {
        const missing = repGoal - facts.totalReps;
        const nextR = Math.min(facts.range.max, Math.max(facts.range.min, Math.ceil((facts.totalReps + Math.min(3, missing)) / facts.plannedSets)));
        result = {
          action: "maintain",
          title: `🎯 Mantieni ${formatDec(facts.topWeight)} kg (${facts.totalReps}/${repGoal} rip.)`,
          reason: `Mancano ${missing} rip. complessive per chiudere il Rep-Goal (${repGoal}): punta ad aggiungere +1/2 rip. totali.`,
          suggestedWeight: facts.topWeight,
          suggestedReps: nextR,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Imposta ${formatDec(facts.topWeight)} kg × ${nextR}`,
            payload: { weight: facts.topWeight, reps: nextR }
          }]
        };
      }
    }

    // ------------------------------------------------------------------
    // METODO 4: WAVE LOADING (3 Onde su sedute consecutive — Forza)
    // ------------------------------------------------------------------
    if (!result && facts.methodId === "wave") {
      const midReps = Math.max(facts.range.min, Math.round((facts.range.min + facts.range.max) / 2));
      const step = facts.adviceStep;
      // Deduce fase dell'ultima seduta in base alle ripetizioni medie nel range
      let nextWaveLabel;
      let nextW;
      let nextR;
      let action = "increase";
      if (facts.belowMinOnMajority) {
        action = "decrease";
        nextWaveLabel = "Reset Onda 1 (Accumulo)";
        nextW = decWeight;
        nextR = facts.range.max;
      } else if (facts.avgReps >= facts.range.max) {
        // Completata Onda 1 (Accumulo) -> passa a Onda 2 (Intensificazione)
        nextWaveLabel = "Onda 2 · Intensificazione";
        nextW = incWeight;
        nextR = midReps;
      } else if (facts.avgReps > facts.range.min) {
        // Completata Onda 2 -> passa a Onda 3 (Picco)
        nextWaveLabel = "Onda 3 · Picco Neurale";
        nextW = incWeight;
        nextR = facts.range.min;
      } else {
        // Completata Onda 3 (Picco) -> nuova Onda 1 con base alzata (−step rispetto al picco = vecchia base + step!)
        action = "maintain";
        nextWaveLabel = "Nuovo Ciclo · Onda 1 (Accumulo +base)";
        nextW = Math.max(step, Math.round((facts.topWeight - step) * 100) / 100);
        nextR = facts.range.max;
      }

      reasoning.push(reasonStep("🌊", nextWaveLabel, {
        simple: `Il ciclo a onde alterna tre fasi: una con più ripetizioni e peso base, una intermedia e una con peso più alto e meno ripetizioni. Adesso tocca a: ${nextWaveLabel}.`,
        standard: `Ciclo 3 onde: Accumulo (${facts.range.max} rip.) → Intensificazione (+${formatDec(step)} kg × ${midReps}) → Picco (+${formatDec(step * 2)} kg × ${facts.range.min}).`,
        advanced: `Onde: accumulo ${facts.range.max} rep → +${formatDec(step)} kg × ${midReps} → +${formatDec(step * 2)} kg × ${facts.range.min}. Fase corrente: ${nextWaveLabel}.`
      }));

      result = {
        action,
        title: `🌊 ${nextWaveLabel}: ${formatDec(nextW)} kg × ${nextR}`,
        reason: `Progressione ondulatoria per stimolare il SNC senza stallo lineare: ${facts.plannedSets} serie × ${nextR} rip. a ${formatDec(nextW)} kg.`,
        suggestedWeight: nextW,
        suggestedReps: nextR,
        suggestedSets: null,
        actions: [{
          type: "apply_uniform",
          primary: true,
          label: `Applica ${formatDec(nextW)} kg × ${nextR}`,
          payload: { weight: nextW, reps: nextR }
        }]
      };
    }

    // ------------------------------------------------------------------
    // METODO 5: MYO-REPS / REST-PAUSE (Isolamenti alta densità)
    // ------------------------------------------------------------------
    if (!result && facts.methodId === "myo_reps") {
      const actSet = facts.validSets[0];
      const miniSets = facts.validSets.slice(1);
      const miniGoodCount = miniSets.filter(s => s.reps >= 3).length;
      const activationTarget = Math.max(12, facts.range.max);

      if (actSet.reps >= activationTarget && (miniGoodCount >= 3 || (miniSets.length === 0 && actSet.reps >= activationTarget + 2))) {
        result = {
          action: "increase",
          title: `📈 Myo-Reps: aumenta a ${formatDec(incWeight)} kg (+${formatDec(facts.adviceStep)} kg)`,
          reason: `Attivazione chiusa (${actSet.reps} rip.) con ${miniGoodCount} mini-serie solide: sali di carico mantenendo pause da 15–20s.`,
          suggestedWeight: incWeight,
          suggestedReps: Math.max(12, facts.range.min),
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Applica ${formatDec(incWeight)} kg`,
            payload: { weight: incWeight, reps: Math.max(12, facts.range.min) }
          }]
        };
      } else if (actSet.reps < Math.max(10, facts.range.min - 2)) {
        result = {
          action: "decrease",
          title: `📉 Myo-Reps: scendi a ${formatDec(decWeight)} kg`,
          reason: `Serie di attivazione troppo corta (${actSet.reps} rip.): per le Myo-Reps serve attivare almeno 12–15 rip. prima delle mini-serie.`,
          suggestedWeight: decWeight,
          suggestedReps: Math.max(12, facts.range.min),
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Applica ${formatDec(decWeight)} kg × ${Math.max(12, facts.range.min)}`,
            payload: { weight: decWeight, reps: Math.max(12, facts.range.min) }
          }]
        };
      } else {
        result = {
          action: "maintain",
          title: `🔥 Myo-Reps a ${formatDec(facts.topWeight)} kg (pause 15–20s)`,
          reason: `Serie 1 di attivazione verso ${activationTarget} rip., poi 3–4 mini-serie da 3–5 rip. con 15–20s di pausa.`,
          suggestedWeight: facts.topWeight,
          suggestedReps: activationTarget,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Imposta ${formatDec(facts.topWeight)} kg`,
            payload: { weight: facts.topWeight, reps: activationTarget }
          }]
        };
      }
    }

    // ------------------------------------------------------------------
    // METODO 6 (DEFAULT CLASSICO): DOPPIA PROGRESSIONE (DP)
    // ------------------------------------------------------------------
    if (!result) {
      if (facts.belowMinOnMajority || (facts.isForza && facts.belowMinCount > 0 && facts.isZeroRir)) {
        if (facts.consecutiveBelowMin <= 1 && facts.hadGoodPreviousSession && facts.minRepsDone >= facts.range.min - 2) {
          reasoning.push(reasonStep("🌤️", "Protezione giornata storta", {
            simple: "È andata male una sola volta dopo una seduta buona: può succedere per stanchezza o poco sonno. Tieni lo stesso peso e riprova.",
            standard: "Solo 1 seduta sotto il minimo dopo una seduta positiva: nessun taglio immediato del carico.",
            advanced: `1 seduta sotto range (${facts.minRepsDone} < ${facts.range.min}) dopo sessione positiva → nessun decremento.`
          }));
          result = {
            action: "maintain",
            title: `🎯 Giornata no: mantieni ${formatDec(facts.topWeight)} kg`,
            reason: `1 sola seduta sotto il range (${facts.minRepsDone} < ${facts.range.min}): può essere fatica o sonno. Riprova lo stesso peso prima di calare.`,
            suggestedWeight: facts.topWeight,
            suggestedReps: facts.range.min,
            suggestedSets: null,
            actions: [{
              type: "apply_uniform",
              primary: true,
              label: `Mantieni ${formatDec(facts.topWeight)} kg × ${facts.range.min}`,
              payload: { weight: facts.topWeight, reps: facts.range.min }
            }]
          };
        } else {
          result = {
            action: "decrease",
            title: `📉 Riduci a ${formatDec(decWeight)} kg (−${formatDec(facts.adviceStep)} kg)`,
            reason: `Ripetizioni sotto il target (${facts.minRepsDone} < ${facts.range.min}): scendi a ${formatDec(decWeight)} kg per rientrare nel range ${facts.range.min}–${facts.range.max} con tecnica pulita.`,
            suggestedWeight: decWeight,
            suggestedReps: facts.range.min,
            suggestedSets: null,
            actions: [{
              type: "apply_uniform",
              primary: true,
              label: `Applica ${formatDec(decWeight)} kg × ${facts.range.min}`,
              payload: { weight: decWeight, reps: facts.range.min }
            }]
          };
        }
      } else if (!(facts.isLiveEstimate && facts.incompleteVolume) && (facts.hitTopOnAll || facts.avgReps >= facts.range.max + 2 || (facts.isEasyRir && facts.avgReps >= facts.range.min && !facts.isForza))) {
        const cons = shouldConsolidateBeforeJump(facts);
        reasoning.push(reasonStep(cons.consolidate ? "🛡️" : "✅", cons.consolidate ? "Consolidamento consigliato" : "Pronto all'aumento", {
          simple: cons.whySimple || cons.why,
          standard: cons.why,
          advanced: cons.whyAdvanced || cons.why
        }));

        if (cons.consolidate) {
          const bridgeSets = buildDdpBridgeSets(facts, incWeight);
          result = {
            action: "consolidate",
            title: `🛡️ Consolida ${formatDec(facts.topWeight)} kg × ${facts.range.max} (1 seduta)`,
            reason: cons.why,
            suggestedWeight: facts.topWeight,
            suggestedReps: facts.range.max,
            suggestedSets: null,
            actions: [
              {
                type: "apply_uniform",
                primary: true,
                label: `Consolida ${formatDec(facts.topWeight)} kg × ${facts.range.max}`,
                payload: { weight: facts.topWeight, reps: facts.range.max }
              },
              {
                type: "apply_sets",
                primary: false,
                label: `Prova ${formatDec(incWeight)} kg solo su Serie 1`,
                payload: { sets: bridgeSets }
              }
            ]
          };
        } else {
          result = {
            action: "increase",
            title: `📈 Aumenta a ${formatDec(incWeight)} kg (+${formatDec(facts.adviceStep)} kg)`,
            reason: facts.consecutiveTopHits >= 2
              ? `Target ${facts.range.max} rip. confermato per ${facts.consecutiveTopHits} sedute (2-for-2): sali a ${formatDec(incWeight)} kg ripartendo da ${facts.range.min} rip.`
              : (facts.hitTopOnAll || facts.avgReps >= facts.range.max + 2)
                ? `Tutte le serie chiuse al target (${facts.range.max}+ rip.): pronto a salire a ${formatDec(incWeight)} kg × ${facts.range.min}.`
                : `Margine ampio (RIR ${formatDec(facts.avgRir)} con ${formatDec(facts.avgReps)} rip. su range ${facts.range.min}–${facts.range.max}): sali a ${formatDec(incWeight)} kg ripartendo da ${facts.range.min} rip.`,
            suggestedWeight: incWeight,
            suggestedReps: facts.range.min,
            suggestedSets: null,
            actions: [{
              type: "apply_uniform",
              primary: true,
              label: `Applica ${formatDec(incWeight)} kg × ${facts.range.min}`,
              payload: { weight: incWeight, reps: facts.range.min }
            }]
          };
        }
      } else if (facts.isLiveEstimate && facts.incompleteVolume && (facts.hitTopOnAll || facts.avgReps >= facts.range.max + 2)) {
        const remSets = Math.max(1, facts.plannedSets - facts.n);
        result = {
          action: "maintain",
          title: `🎯 Mantieni ${formatDec(facts.topWeight)} kg (${facts.n}/${facts.plannedSets} serie)`,
          reason: `Ottimo avvio (${facts.range.max}+ rip.): completa anche ${remSets === 1 ? "l'ultima serie" : `le ${remSets} serie rimaste`} a ${formatDec(facts.topWeight)} kg prima di salire di carico.`,
          suggestedWeight: facts.topWeight,
          suggestedReps: facts.range.max,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Imposta ${formatDec(facts.topWeight)} kg × ${facts.range.max}`,
            payload: { weight: facts.topWeight, reps: facts.range.max }
          }]
        };
      } else {
        const nextR = Math.min(facts.range.max, Math.max(facts.range.min, Math.round(facts.avgReps) + 1));
        result = {
          action: "maintain",
          title: `🎯 Mantieni ${formatDec(facts.topWeight)} kg`,
          reason: `Aggiungi +1 rip. verso ${facts.range.max} su tutte le serie prima di aumentare il carico.`,
          suggestedWeight: facts.topWeight,
          suggestedReps: nextR,
          suggestedSets: null,
          actions: [{
            type: "apply_uniform",
            primary: true,
            label: `Imposta ${formatDec(facts.topWeight)} kg × ${nextR}`,
            payload: { weight: facts.topWeight, reps: nextR }
          }]
        };
      }
    }

    // ------------------------------------------------------------------
    // SCARICO PRIORITARIO
    // Se il motore multi-seduta ha rilevato uno scarico, diventa LA
    // raccomandazione principale: evita consigli contraddittori
    // ("Riduci a 55 kg" accanto a "Scarico a 50 kg" nello stesso box).
    // ------------------------------------------------------------------
    if (deload && result && result.action !== "calibrate" && !result.isDeload) {
      reasoning.push(reasonStep("🔋", "Scarico consigliato", {
        simple: deload.reasonSimple || deload.reason,
        standard: deload.reason,
        advanced: deload.reasonAdvanced || deload.reason
      }));
      result = {
        action: "decrease",
        isDeload: true,
        title: `🔋 Scarico: ${formatDec(deload.deloadWeight)} kg (−15%)`,
        reason: deload.reason,
        suggestedWeight: deload.deloadWeight,
        suggestedReps: deload.targetReps,
        suggestedSets: null,
        actions: [{
          type: "apply_deload",
          primary: true,
          label: `Applica scarico ${formatDec(deload.deloadWeight)} kg × ${deload.targetReps}`,
          payload: { weight: deload.deloadWeight, reps: deload.targetReps, reduceSets: Boolean(deload.reduceSets) }
        }]
      };
    }

    // ------------------------------------------------------------------
    // DIAGNOSTICA AGGIUNTIVA + AZIONI 1-CLICK SECONDARIE
    // ------------------------------------------------------------------
    const tips = [];
    const actions = Array.isArray(result.actions) ? result.actions.slice() : [];

    // 0. Suggerimento warm-up se serie iniziali più leggere in piramidale crescente
    if (facts.setPattern === "ascending" && facts.minWeight > 0 && facts.minWeight < facts.topWeight * 0.9) {
      tips.push(`🔥 Se le prime serie più leggere (${formatDec(facts.minWeight)} kg) erano riscaldamento, tocca il numero a sinistra per marcarle come W.`);
    }

    // 1. Aumento automatico numero di serie (3 -> 4)
    if (setProg) {
      tips.push(`➕ Volume: ${setProg.reason}`);
      reasoning.push(reasonStep("➕", `Aumento serie (${facts.plannedSets}→${setProg.nextSets})`, {
        simple: setProg.reasonSimple || setProg.reason,
        standard: setProg.reason,
        advanced: setProg.reasonAdvanced || setProg.reason
      }));
      actions.push({
        type: "add_set",
        primary: false,
        label: `➕ Passa a ${setProg.nextSets} serie`,
        payload: { nextSets: setProg.nextSets, weight: setProg.weight, reps: setProg.reps }
      });
    }

    // 2. Diagnosi Drop-off e Recupero (Singer 2024 / Grgic 2018)
    if (facts.suggestedRestSec && facts.suggestedRestSec !== facts.currentRestSec) {
      const restMsg = facts.restIssue === "dropoff_short_rest"
        ? `Calo ripetizioni del ${facts.repDropOffPct}% tra Serie 1 e ultima (soglia ${facts.dropThreshold}%): allunga il recupero a ${formatRestShort(facts.suggestedRestSec)} per proteggere il volume.`
        : `Recupero attuale (${formatRestShort(facts.currentRestSec)}) breve per ${facts.categoryLabel} su questo esercizio: ottimale ${formatRestShort(facts.suggestedRestSec)}.`;
      const restSimple = facts.restIssue === "dropoff_short_rest"
        ? `Tra la prima e l'ultima serie hai perso il ${facts.repDropOffPct}% delle ripetizioni. Succede spesso quando il recupero è troppo corto: prova ad allungarlo a ${formatRestShort(facts.suggestedRestSec)}.`
        : `Per questo tipo di esercizio il recupero attuale (${formatRestShort(facts.currentRestSec)}) è un po' corto: meglio ${formatRestShort(facts.suggestedRestSec)}.`;
      const restAdvanced = facts.restIssue === "dropoff_short_rest"
        ? `Drop-off S1→Sn ${facts.repDropOffPct}% (soglia ${facts.dropThreshold}%) → recupero ${formatRestShort(facts.currentRestSec)}→${formatRestShort(facts.suggestedRestSec)}.`
        : `Recupero ${formatRestShort(facts.currentRestSec)} < ottimale ${formatRestShort(facts.suggestedRestSec)} per ${facts.categoryLabel}.`;
      tips.push(`⏱️ ${restMsg}`);
      reasoning.push(reasonStep("⏱️", "Analisi recupero", {
        simple: restSimple,
        standard: restMsg,
        advanced: restAdvanced
      }));
      actions.push({
        type: "adjust_rest",
        primary: false,
        label: `⏱️ Recupero → ${formatRestShort(facts.suggestedRestSec)}`,
        payload: { restSec: facts.suggestedRestSec }
      });
    } else if (facts.highDropOff) {
      const dropMsg = `Calo del ${facts.repDropOffPct}% tra Serie 1 e ultima: prova a lasciare 1 rip. di buffer sulla Serie 1 oppure passa a Top-Set + Back-Off.`;
      tips.push(`⚡ ${dropMsg}`);
      reasoning.push(reasonStep("⚡", "Drop-off elevato", {
        simple: `Hai perso il ${facts.repDropOffPct}% di ripetizioni tra la prima e l'ultima serie. Prova a lasciare una ripetizione di riserva nella prima serie, oppure passa a Top-Set + Back-Off.`,
        standard: dropMsg,
        advanced: `Drop-off ${facts.repDropOffPct}% oltre soglia → buffer −1 rep sul set 1 o switch a Top-Set/Back-Off.`
      }));
    }

    // 3. Stallo multi-seduta (3+ sedute piatte) -> suggerisci cambio metodo 1-Click
    if (facts.stagnationSessions >= 3 && !deload) {
      const altMethod = facts.isForza
        ? (facts.methodId === "top_backoff" ? "wave" : "top_backoff")
        : (facts.methodId === "dynamic_double" ? "rep_goal" : "dynamic_double");
      const altMeta = S.TRAINING_METHODS[altMethod];
      const stallMsg = `Stallo da ${facts.stagnationSessions} sedute sullo stesso carico: prova a cambiare stimolo con ${altMeta.label}.`;
      tips.push(`🔀 ${stallMsg}`);
      reasoning.push(reasonStep("🔀", "Uscita da stallo", {
        simple: `Sono ${facts.stagnationSessions} sedute che il peso non sale. Per sbloccarti prova a cambiare stimolo con ${altMeta.label}.`,
        standard: stallMsg,
        advanced: `Stallo ${facts.stagnationSessions} sedute @${formatDec(facts.topWeight)} kg → switch metodo ${altMeta.label}.`
      }));
      actions.push({
        type: "switch_method",
        primary: false,
        label: `⚡ Prova ${altMeta.shortLabel}`,
        payload: { methodId: altMethod }
      });
    }

    if (facts.hasMaxWeight) {
      const cap = facts.maxWeight;
      const clampWeight = w => Math.min(S.parseNum(w), cap);
      actions.forEach(a => {
        if (!a || !a.payload || typeof a.payload !== "object") return;
        if (a.payload.weight != null && a.payload.weight !== "") a.payload.weight = clampWeight(a.payload.weight);
        if (Array.isArray(a.payload.sets)) {
          a.payload.sets.forEach(s => {
            if (s && s.weight != null && s.weight !== "") s.weight = clampWeight(s.weight);
          });
        }
      });
      if (result.suggestedWeight != null) result.suggestedWeight = clampWeight(result.suggestedWeight);
      if (Array.isArray(result.suggestedSets)) {
        result.suggestedSets.forEach(s => {
          if (s && s.weight != null && s.weight !== "") s.weight = clampWeight(s.weight);
        });
      }
    }

    return {
      action: result.action,
      methodId: facts.methodId,
      methodLabel: facts.methodMeta.shortLabel,
      methodFullLabel: facts.methodMeta.label,
      categoryLabel: facts.categoryLabel,
      title: result.title,
      reason: result.reason,
      diagnosticTip: tips.join(" · "),
      suggestedWeight: result.suggestedWeight,
      suggestedReps: result.suggestedReps,
      suggestedSets: result.suggestedSets || null,
      actions,
      reasoning,
      isDeload: Boolean(result.isDeload),
      deload,
      setProgression: setProg,
      facts
    };
  }

  global.GymCoach = {
    parseRepsRange,
    parseRirNumeric,
    computeMuscleVolume,
    computeWeeklyMuscleVolume,
    computeRollingMuscleVolume,
    extractFacts,
    evaluateDeload,
    evaluateSetProgression,
    evaluateExercise
  };
})(window);
