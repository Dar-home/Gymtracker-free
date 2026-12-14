/* ============================================================================
   GYMTRACKER ABC — CHIEDI AL COACH (OFFLINE)
   Risposte deterministiche costruite dai dati reali della scheda e dello storico.
   Nessuna rete, nessuna chiave, nessun dato che esce dal dispositivo.
   Il modulo non tocca il DOM: espone solo testi e un contesto compatto per l'AI.
   ========================================================================== */
(function (global) {
  "use strict";

  const GROUPS = [
    { id: "oggi", label: "Oggi" },
    { id: "tecnica", label: "Tecnica e sicurezza" },
    { id: "programma", label: "Programma e progressi" }
  ];

  const MUSCLE_CUES = {
    Petto: "Scendi controllando le scapole addotte, gomiti a circa 45–60° dal busto. Cerca un allungamento del pettorale in basso senza perdere l'assetto delle spalle; spingi senza far rimbalzare il carico.",
    Schiena: "Inizia ogni ripetizione dalle scapole, non dalle braccia. Petto alto e addome attivo, tira i gomiti verso il bacino e controlla la fase di ritorno: è lì che si costruisce gran parte del risultato.",
    Spalle: "Mantieni le costole basse e il core contratto per non inarcare la schiena. Spingi in linea con l'orecchio, senza portare il carico troppo avanti; scendi fino a dove il gomito resta comodo.",
    Quadricipiti: "Scendi con il peso distribuito su tutto il piede e il ginocchio che segue la punta. Il busto resta stabile, senza colpi di bacino; spingi con tutto il piede risalendo.",
    Femorali: "Carica il movimento con l'anca, non con la schiena. Mantieni il carico vicino alle gambe e fermati quando senti allungare i femorali, poi risali stringendo i glutei.",
    Glutei: "Spingi l'anca in avanti e indietro con il bacino neutro, senza inarcare la zona lombare. Il gluteo lavora soprattutto nella chiusura: fermati un istante in cima prima di scendere.",
    Braccia: "Blocca il gomito nella posizione di partenza e muovi solo l'avambraccio, senza slanci con il busto. Controlla la fase di ritorno: se non la senti, riduci il carico.",
    Core: "Espira durante la contrazione e mantieni la zona lombare stabile. Meglio poche ripetizioni pulite che molte ripetizioni con la schiena che si inarca.",
    Polpacci: "Fermati un secondo in massimo allungamento e un secondo in massimo accorciamento. Evita il rimbalzo: il polpaccio risponde meglio a un range completo e controllato.",
    "Full Body": "Mantieni il carico vicino al corpo e il core attivo. Cerca un movimento fluido e controllato, senza perdere l'assetto della schiena."
  };

  function num(v) {
    const n = parseFloat(String(v == null ? "" : v).replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }

  function fmtNum(n) {
    const v = Math.round(n * 100) / 100;
    if (Number.isInteger(v)) return String(v);
    return String(v).replace(".", ",");
  }

  function fmtDateIt(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return "";
    return `${parseInt(m[3], 10)}/${parseInt(m[2], 10)}`;
  }

  function daysBetween(iso, todayISO) {
    const a = String(iso || "").slice(0, 10);
    const b = String(todayISO || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
    const ta = Date.parse(a + "T12:00:00");
    const tb = Date.parse(b + "T12:00:00");
    if (Number.isNaN(ta) || Number.isNaN(tb)) return null;
    return Math.max(0, Math.round((tb - ta) / 86400000));
  }

  function workingSets(sets) {
    return (Array.isArray(sets) ? sets : []).filter(s => s && !s.warmup);
  }

  function pendingSets(sets) {
    return workingSets(sets).filter(s => !s.done);
  }

  function bestWorkingSet(info) {
    if (!info || !Array.isArray(info.sets)) return null;
    const list = workingSets(info.sets).filter(s => num(s.weight) > 0 || num(s.reps) > 0);
    if (!list.length) return null;
    return list.slice().sort((a, b) => {
      const oa = num(a.weight) * (1 + num(a.reps) / 30);
      const ob = num(b.weight) * (1 + num(b.reps) / 30);
      return ob - oa;
    })[0];
  }

  function lastWorkingSet(info) {
    if (!info || !Array.isArray(info.sets)) return null;
    const list = workingSets(info.sets);
    return list.length ? list[list.length - 1] : null;
  }

  function exerciseName(ctx) {
    return (ctx && ctx.ex && ctx.ex.name) || "questo esercizio";
  }

  function normalized(text) {
    return String(text || "").toLowerCase().replace(/[’']/g, "'");
  }

  function containsWord(text, word) {
    if (!word) return false;
    if (word.length > 4) return text.includes(word);
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(text);
  }

  function topicWeight(ctx) {
    const sets = workingSets(ctx && ctx.sets);
    if (!sets.length) return Math.max(1, parseInt(ctx && ctx.ex && ctx.ex.sets, 10) || 3);
    return sets.length;
  }

  const TOPICS = [
    {
      id: "weight",
      group: "oggi",
      label: "Con che peso parto oggi?",
      keywords: ["peso", "carico", "kg", "parto", "partire", "inizio", "quanto", "aumento", "sale", "scendo"],
      build(ctx) {
        const ls = lastWorkingSet(ctx.lastInfo);
        const advice = ctx.advice;
        if (advice && advice.title) {
          const why = advice.reason ? `\nPerché: ${advice.reason}` : "";
          return `${advice.title}.${why}`;
        }
        if (ls) {
          const w = num(ls.weight);
          const r = Math.round(num(ls.reps));
          if (w <= 0) {
            return `La scorsa seduta hai fatto ${r} ripetizioni a corpo libero. Oggi cerca di aggiungere almeno una ripetizione pulita o una serie in più, senza perdere il controllo: per gli esercizi a corpo libero la progressione passa da ripetizioni e qualità, non dai kg.`;
          }
          return `La scorsa seduta hai chiuso ${fmtNum(w)} kg × ${r} rip. Oggi parti da quel carico e cerca ${ctx.ex.repsTarget || "il range di ripetizioni previsto"}. Se la prima serie esce facile, valuta il passo successivo solo dalla serie dopo.`;
        }
        if (ctx.ex.defaultWeight > 0) {
          return `Prima seduta registrata: parti dal carico base di ${fmtNum(num(ctx.ex.defaultWeight))} kg. Scegli un peso che ti lasci 2–3 ripetizioni di margine, così puoi chiudere tutte le serie con la stessa tecnica.`;
        }
        return "Prima seduta: scegli un carico che ti lasci 3–4 ripetizioni di margine e che ti permetta di chiudere tutte le serie con la stessa tecnica. Il peso giusto si calibra in questa prima seduta, non serve indovinarlo.";
      }
    },
    {
      id: "sets",
      group: "oggi",
      label: "Quante serie e ripetizioni devo fare?",
      keywords: ["serie", "ripetizioni", "rip", "quante", "target", "volume", "set"],
      build(ctx) {
        const target = topicWeight(ctx);
        const done = workingSets(ctx.sets).filter(s => s.done).length;
        const reps = ctx.ex.repsTarget || "range indicato in scheda";
        return `Oggi ${exerciseName(ctx)} ha ${target} serie allenanti da ${reps}. Ne hai completate ${done} e ne restano ${Math.max(0, target - done)}. Se una serie chiude sopra il tetto del range, non aggiungere serie a metà seduta: annota il risultato e pianifica l'aumento la prossima volta.`;
      }
    },
    {
      id: "rest",
      group: "oggi",
      label: "Quanto recupero tra le serie?",
      keywords: ["recupero", "pausa", "riposo", "quanto", "secondi", "timer"],
      build(ctx) {
        const rest = parseInt(ctx.ex.restSec, 10) || 90;
        const method = ctx.method && ctx.method.id;
        if (method === "myo_reps") {
          return `${exerciseName(ctx)} usa Myo-Reps: la serie di attivazione ha un recupero pieno (circa ${rest}s), poi le mini-serie viaggiano con pause brevi da 15–20s. Se la tecnica cede, allunga la pausa invece di forzare.`;
        }
        return `Il recupero previsto per ${exerciseName(ctx)} è ${rest}s. Nelle serie pesanti e nei compound conviene restare vicino a questo valore; se chiudi le ripetizioni con la tecnica che peggiora, aggiungi 15–30s invece di ridurre il carico. Nelle superserie il recupero è condiviso tra i due esercizi.`;
      }
    },
    {
      id: "technique",
      group: "tecnica",
      label: "Come eseguo questo esercizio?",
      keywords: ["tecnica", "esecuzione", "come", "eseguo", "forma", "rom", "movimento", "postura"],
      build(ctx) {
        const note = String(ctx.ex.note || "").trim();
        const cue = MUSCLE_CUES[ctx.ex.muscleGroup] || MUSCLE_CUES["Full Body"];
        const intro = note ? `${exerciseName(ctx)}: ${note}` : `${exerciseName(ctx)} (${ctx.ex.muscleGroup || "gruppo muscolare"})`;
        return `${intro}.\n${cue}\nRegola pratica: se la traiettoria cambia o subentra lo slancio, il carico è troppo alto per oggi.`;
      }
    },
    {
      id: "substitute",
      group: "tecnica",
      label: "Posso sostituirlo con un altro esercizio?",
      keywords: ["sostituire", "sostituirlo", "alternativa", "cambiare", "altro", "esercizio", "macchina", "occupato"],
      build(ctx) {
        const alts = Array.isArray(ctx.alternatives) ? ctx.alternatives.filter(a => a && a.name) : [];
        if (alts.length) {
          const names = alts.slice(0, 4).map(a => a.name);
          return `Per ${exerciseName(ctx)} puoi valutare: ${names.join(", ")}. Scegli quello che colpisce lo stesso gruppo (${ctx.ex.muscleGroup || "muscolo target"}) e mantieni serie e range di ripetizioni. Se cambi esercizio, riparti dal carico dell'ultima volta per quel movimento, non da quello dell'esercizio originale.`;
        }
        return `Con l'attrezzatura e le articolazioni impostate non ho alternative automatiche sicure per ${exerciseName(ctx)}. Puoi usare lo stesso pattern con un attrezzo simile mantenendo serie e range, oppure chiedere all'AI una variante spiegando cosa hai a disposizione.`;
      }
    },
    {
      id: "pain",
      group: "tecnica",
      label: "Ho un dolore: cosa faccio?",
      keywords: ["dolore", "male", "fastidio", "spalla", "ginocchio", "schiena", "gomito", "infortunio", "articolazione"],
      build(ctx) {
        return "Se il dolore è acuto, improvviso o aumenta durante la serie, fermati: non è un ostacolo da superare con la forza.\nRiduci carico e range di movimento, lavora nella zona indolore e osserva nelle 24–48 ore successive. Se il fastidio resta, peggiora o limita i gesti quotidiani, fai valutare la zona da un professionista sanitario.\nPer oggi evita di aggiungere volume o di cambiare esercizio a caso: meglio mantenere un movimento controllato e chiudere la seduta prima.";
      }
    },
    {
      id: "progress",
      group: "programma",
      label: "Sto progredendo abbastanza?",
      keywords: ["progresso", "progredendo", "stallo", "fermo", "miglioro", "cresco", "risultati"],
      build(ctx) {
        const advice = ctx.advice;
        if (advice && advice.reason) {
          return `Per ${exerciseName(ctx)}: ${advice.reason}\nLa progressione non è solo più peso: contano anche ripetizioni in più a parità di carico, migliore tecnica e recuperi più brevi. Guarda la tendenza su 3–4 sedute, non il singolo allenamento.`;
        }
        return `Per ${exerciseName(ctx)} non ho ancora abbastanza sedute per una tendenza affidabile. Servono almeno 2–3 sedute comparabili: stesso esercizio, stesso range e stessa qualità di esecuzione. Da lì il motore può distinguere un vero stallo da una giornata storta.`;
      }
    },
    {
      id: "missed",
      group: "programma",
      label: "Ho saltato una seduta: come riprendo?",
      keywords: ["saltato", "salto", "persa", "mancato", "fermo", "pausa", "vacanza", "riprendo", "rientro", "settimana"],
      build(ctx) {
        const days = ctx.daysSinceLast;
        if (days == null) {
          return "Riprendi dalla prossima seduta in programma senza recuperare a tutti i costi quella saltata. Usa il carico dell'ultima seduta dello stesso esercizio e valuta come rispondi nella prima serie.";
        }
        if (days <= 7) {
          return `Sono passati ${days} giorni: riprendi con il carico dell'ultima seduta e lo stesso numero di serie. Non aggiungere volume per recuperare quella saltata; se la prima serie è più dura del solito, mantieni il peso e chiudi il range.`;
        }
        if (days <= 14) {
          return `Sono passati ${days} giorni: riparti con lo stesso carico ma una serie in meno, poi torna al volume normale la seduta successiva. Se senti la tecnica ruvida, scendi del 5% e ricostruisci in una o due sedute.`;
        }
        return `Sono passati ${days} giorni: riparti con circa il 10–20% in meno e una serie in meno. La priorità è ritrovare tecnica e controllo, non recuperare il volume perso. Torna ai carichi precedenti nell'arco di 2–3 sedute.`;
      }
    },
    {
      id: "method",
      group: "programma",
      label: "Che metodo sto usando?",
      keywords: ["metodo", "progressione", "ddp", "piramidale", "myo", "onda", "rep goal", "back off"],
      build(ctx) {
        const m = ctx.method;
        if (!m) {
          return `Per ${exerciseName(ctx)} il metodo segue le preferenze globali. Apri la Guida Metodi dalla pillola 📘 nel consiglio per il dettaglio completo.`;
        }
        const parts = [`${m.label}.`];
        if (m.summary) parts.push(m.summary);
        if (m.bestFor) parts.push(`Ideale per: ${m.bestFor}.`);
        if (ctx.advice && ctx.advice.title) parts.push(`Oggi il consiglio è: ${ctx.advice.title}.`);
        return parts.join("\n");
      }
    },
    {
      id: "volume",
      group: "programma",
      label: "Quanto volume faccio per questo muscolo?",
      keywords: ["volume", "serie settimanali", "settimana", "mese", "mensile", "4 settimane", "muscolo", "mev", "mav", "troppo", "poco"],
      build(ctx) {
        const w = ctx.weekly;
        const m = ctx.monthly;
        const monthlyOk = Boolean(m && m.reliable && typeof m.sets === "number");
        const weeklyOk = Boolean(w && typeof w.sets === "number");
        if (!monthlyOk && !weeklyOk) {
          return `Non ho ancora abbastanza storico per stimare il volume di ${ctx.ex.muscleGroup || "questo muscolo"}. Con 2–3 sedute registrate il conteggio diventa affidabile.`;
        }
        const ref = monthlyOk ? m : w;
        const lm = ref.landmarks || (w && w.landmarks) || {};
        const low = lm.mavLow != null ? lm.mavLow : 10;
        const high = lm.mavHigh != null ? lm.mavHigh : 16;
        const mev = lm.mev != null ? lm.mev : 6;
        const mrv = lm.mrv != null ? lm.mrv : 20;
        const value = ref.sets;
        let verdict = "Sei in una zona di lavoro produttiva.";
        if (value < mev) verdict = "Sei sotto il volume minimo efficace: valuta di aggiungere serie nell'arco della settimana.";
        else if (value > mrv) verdict = "Sei oltre il volume massimo recuperabile: attenzione a fatica e qualità delle serie.";
        else if (value < low) verdict = "Sei nella parte bassa del range: va bene se stai ricostruendo o se il recupero è limitato.";
        else if (value > high) verdict = "Sei nella parte alta del range: controlla recupero e tecnica prima di aggiungere altro.";
        const horizon = monthlyOk
          ? `nelle ultime 4 settimane fai in media ${value} serie a settimana`
          : `hai circa ${value} serie settimanali`;
        const weeklyNote = monthlyOk && weeklyOk ? ` Questa settimana sei a ${w.sets} serie.` : "";
        return `Per ${ctx.ex.muscleGroup || "questo muscolo"} ${horizon} (range di riferimento ${low}–${high}, minimo efficace ${mev}).${weeklyNote} ${verdict}`;
      }
    },
    {
      id: "deload",
      group: "programma",
      label: "Devo fare uno scarico?",
      keywords: ["scarico", "deload", "scaricare", "riposo", "fatica", "stanchezza", "calo", "fermo"],
      build(ctx) {
        const advice = ctx.advice;
        if (advice && advice.isDeload) {
          return `Sì, per ${exerciseName(ctx)} il motore vede segnali di fatica accumulata: ${advice.reason || "prestazioni in calo da più sedute"}. Riduci il carico come indicato e mantieni la tecnica pulita; lo scarico serve a recuperare, non a cercare record.`;
        }
        return `Per ${exerciseName(ctx)} non vedo segnali sufficienti per uno scarico automatico. Consideralo se hai cali di prestazione per 2–3 sedute di fila, dolori articolari che aumentano, sonno scarso o recupero lento. In quel caso riduci il carico del 10–15% per una settimana mantenendo le stesse serie.`;
      }
    },
    {
      id: "rir",
      group: "programma",
      label: "Quante ripetizioni di margine (RIR) tengo?",
      keywords: ["rir", "margine", "cedimento", "sforzo", "rpe", "quante ripetizioni"],
      build(ctx) {
        const useRir = !ctx.prefs || ctx.prefs.useRirInAdvice !== false;
        const base = "Il RIR è quante ripetizioni pulite avresti ancora potuto fare a fine serie. RIR 0 significa cedimento tecnico.";
        if (!useRir) return `${base}\nNelle tue preferenze il RIR è disattivato nei consigli: per ora lavora a sensazione, lasciando 1–2 ripetizioni di margine sulle serie normali.`;
        return `${base}\nPer l'ipertrofia resta di norma a RIR 1–2 sulle serie normali e a RIR 0–1 solo sull'ultima serie dell'esercizio. Se il margine è più ampio, il carico è troppo leggero; se arrivi a cedimento già dalla prima serie, è troppo pesante.`;
      }
    }
  ];

  function answer(topicId, ctx) {
    const t = TOPICS.find(x => x.id === topicId);
    if (!t) return null;
    try {
      return t.build(ctx || {});
    } catch (e) {
      return "Non riesco a costruire la risposta con i dati attuali. Riprova dopo aver registrato almeno una seduta.";
    }
  }

  function search(query, ctx) {
    const q = normalized(query).trim();
    if (!q) return null;
    let best = null;
    let bestScore = 0;
    TOPICS.forEach(t => {
      let score = 0;
      const label = normalized(t.label);
      if (label.includes(q) || q.includes(label)) score += 4;
      t.keywords.forEach(k => {
        const key = normalized(k);
        if (containsWord(q, key)) score += key.length >= 5 ? 2 : (key.length <= 3 ? 2 : 1);
      });
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    });
    if (!best || bestScore < 2) return null;
    return { topicId: best.id, label: best.label, text: answer(best.id, ctx) };
  }

  function suggestions(query, limit) {
    const q = normalized(query).trim();
    const max = limit || 4;
    const scored = TOPICS.map(t => {
      let score = 0;
      if (q) {
        t.keywords.forEach(k => {
          if (containsWord(q, normalized(k))) score += 2;
        });
        if (normalized(t.label).includes(q)) score += 3;
      }
      return { t, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, max).map(x => ({ id: x.t.id, label: x.t.label }));
  }

  function buildAiContext(ctx) {
    if (!ctx) return "";
    const ls = bestWorkingSet(ctx.lastInfo);
    const lines = [
      "Contesto reale dell'utente (non inventare altri dati):",
      `- Scheda attiva: ${ctx.routineName || "nessuna"}`,
      `- Esercizio selezionato: ${exerciseName(ctx)} (${ctx.ex.muscleGroup || "gruppo non indicato"}, focus ${ctx.ex.focus || "non indicato"})`,
      `- Programmazione: ${topicWeight(ctx)} serie da ${ctx.ex.repsTarget || "range non indicato"}, recupero ${parseInt(ctx.ex.restSec, 10) || 90}s`
    ];
    if (ls) {
      lines.push(`- Ultima seduta (${fmtDateIt(ctx.lastInfo.dateISO) || "data non disponibile"}): ${fmtNum(num(ls.weight))} kg × ${Math.round(num(ls.reps))} rip.`);
    } else {
      lines.push("- Nessuna seduta precedente registrata per questo esercizio.");
    }
    if (ctx.advice && (ctx.advice.title || ctx.advice.reason)) {
      lines.push(`- Consiglio del motore: ${ctx.advice.title || ""}${ctx.advice.reason ? " — " + ctx.advice.reason : ""}`);
    }
    if (ctx.method && ctx.method.label) lines.push(`- Metodo: ${ctx.method.label}`);
    if (ctx.monthly && ctx.monthly.reliable) {
      lines.push(`- Volume medio ultime 4 settimane: ${ctx.monthly.sets} serie/sett. (${ctx.monthly.sessions} sedute).`);
    }
    if (ctx.daysSinceLast != null) lines.push(`- Giorni dall'ultima seduta registrata: ${ctx.daysSinceLast}`);
    const lvl = ctx.level === "simple" ? "semplice e discorsivo" : ctx.level === "advanced" ? "sintetico e tecnico" : "intermedio";
    lines.push(`- Registro richiesto: ${lvl}.`);
    return lines.join("\n");
  }

  global.GymAsk = {
    GROUPS,
    TOPICS,
    getTopics() {
      return TOPICS.map(t => ({ id: t.id, label: t.label, group: t.group }));
    },
    answer,
    search,
    suggestions,
    buildAiContext
  };
})(typeof window !== "undefined" ? window : globalThis);
