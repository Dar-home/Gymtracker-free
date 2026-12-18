/* ==========================================================================
   GYMTRACKER ABC — LOGICA APPLICATIVA PRINCIPALE (UI, SUPERSERIE, CATALOGO)
   ========================================================================== */
(function (global) {
  "use strict";

  const S = global.GymStorage;
  const T = global.GymTimers;
  const C = global.GymCoach;
  const PT = global.GymTrainer || null;
  const ASK = global.GymAsk || null;
  const APP_BUILD = "1.2.1 (2026-12-18.1)";
  const HOLD_TO_EDIT_MS = 1500;
  const BACKUP_ROTATION_PREFIX = "gymtracker-abc-backup-";
  const BACKUP_ROTATION_KEEP = 3;
  const BROWSER_BACKUP_KEEP = 3;
  const BROWSER_BACKUP_MIN_INTERVAL_MS = 5 * 60 * 1000;
  const DRAFT_STALE_MS = 30 * 86400000;
  const HISTORY_ARCHIVE_AGE_MS = 365 * 86400000;
  const STORAGE_WARN_RATIO = 0.75;
  let lastHoldEditHintAt = 0;
  let idbPromise = null;
  let browserBackupTimerId = null;
  let lastStorageUsagePct = null;

  let state = null;
  let currentTab = "train";
  let selectedProgressKey = ""; // catalogId oppure "name:<norm>"
  let selectedProgressMetric = "orm"; // "orm" | "maxWeight" | "volume"
  let weeklyScope = "week"; // "week" | "month" | "year" | "all"
  let selectedHistoryRoutine = "ALL";
  let showArchivedHistory = false;
  const _initCalDate = new Date();
  let calendarYear = _initCalDate.getFullYear();
  let calendarMonth = _initCalDate.getMonth();
  let selectedCalendarDateKey = `${_initCalDate.getFullYear()}-${String(_initCalDate.getMonth() + 1).padStart(2, "0")}-${String(_initCalDate.getDate()).padStart(2, "0")}`;
  let extAutoSyncTimerId = null;
  let extAutoSyncInFlight = false;
  const collapsedExerciseIds = new Set();
  let recoveryBannerDismissed = false;
  let toastTimer = null;
  let restAutoCloseTimerId = null;
  let jumpNextFabTarget = null;
  let lastNativePillSig = "";

  function hapticTap(ms) {
    if (navigator && typeof navigator.vibrate === "function") {
      try { navigator.vibrate(ms || 12); } catch { /* ignorato */ }
    }
  }

  /* ========================================================================
     FORMATTAZIONE & UTILITY UI
     ======================================================================== */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDec(num) {
    const n = Math.round(S.parseNum(num) * 100) / 100;
    if (Number.isInteger(n)) return String(n);
    return String(n).replace(".", ",");
  }

  function weightInputValue(value) {
    return String(value == null ? "" : value).trim().replace(".", ",");
  }

  function cloneJson(obj) {
    return obj == null ? obj : JSON.parse(JSON.stringify(obj));
  }

  function isHoldToEditEnabled() {
    return !(state && state.prefs && state.prefs.holdToEdit === false);
  }

  function prefersReducedMotion() {
    return Boolean(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType || "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function formatInt(num) {
    return Math.round(S.parseNum(num)).toLocaleString("it-IT");
  }

  function formatSeconds(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function formatRestBadge(sec) {
    const s = parseInt(sec, 10) || 60;
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r === 0 ? `${m}m` : `${m}m ${r}s`;
  }

  function formatDateIT(isoStr) {
    try {
      return new Date(isoStr).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
    } catch {
      return isoStr || "";
    }
  }

  function formatShortDateIT(isoStr) {
    try {
      return new Date(isoStr).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" });
    } catch {
      return "";
    }
  }

  function formatTimeIT(isoStr) {
    try {
      return new Date(isoStr).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  }

  function toLocalDateKey(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function toDatetimeLocalValue(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
  }

  function parseDatetimeLocalToISO(val, fallbackISO) {
    if (val && typeof val === "string") {
      const parsed = new Date(val);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
    return fallbackISO || new Date().toISOString();
  }

  function splitDateAndTimeLocal(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    const safe = Number.isNaN(d.getTime()) ? new Date() : d;
    const yyyy = safe.getFullYear();
    const mm = String(safe.getMonth() + 1).padStart(2, "0");
    const dd = String(safe.getDate()).padStart(2, "0");
    const hh = String(safe.getHours()).padStart(2, "0");
    const min = String(safe.getMinutes()).padStart(2, "0");
    return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${min}` };
  }

  function combineDateAndTimeToISO(dateStr, timeStr, fallbackISO) {
    const dPart = String(dateStr || "").trim();
    const tPart = String(timeStr || "").trim() || "12:00";
    if (/^\d{4}-\d{2}-\d{2}$/.test(dPart)) {
      const normalizedTime = /^\d{2}:\d{2}/.test(tPart) ? tPart.slice(0, 5) : "12:00";
      const parsed = new Date(`${dPart}T${normalizedTime}`);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
    return fallbackISO || new Date().toISOString();
  }

  function getFocusBadgeClass(focus) {
    const f = String(focus || "").toLowerCase();
    if (f.includes("forza")) return "badge-forza";
    if (f.includes("core")) return "badge-core";
    return "badge-ipertrofia";
  }

  function parseMaxWeightInputValue(raw) {
    const text = String(raw == null ? "" : raw).trim();
    if (text === "") return { valid: true, value: null };
    const val = S.normalizeMaxWeight(text);
    if (val == null) return { valid: false, value: null };
    return { valid: true, value: val };
  }

  function renderMaxWeightBadge(ex, draftSets) {
    const maxW = S.getExerciseMaxWeight(ex);
    if (!(maxW > 0)) return "";
    const sets = Array.isArray(draftSets) ? draftSets : [];
    const over = sets.some(s => !s.warmup && S.parseNum(s.weight) > maxW + 0.001);
    if (over) {
      return `<span class="badge badge-max-weight badge-over-max" title="Peso inserito oltre il massimo della macchina">⚠️ Oltre max ${formatDec(maxW)} kg</span>`;
    }
    const reached = sets.some(s => !s.warmup && Math.abs(S.parseNum(s.weight) - maxW) < 0.001);
    return `<span class="badge badge-max-weight${reached ? " is-reached" : ""}" title="Peso massimo macchina${reached ? ": raggiunto, passa a Ipertrofia o scegli un'alternativa" : ""}">🏋️ Max ${formatDec(maxW)} kg${reached ? " · raggiunto" : ""}</span>`;
  }

  function renderCoachAlternativesHtml(ex, advice) {
    if (!advice || !advice.facts || !advice.facts.limitActive) return "";
    if (!state || !Array.isArray(state.catalog)) return "";
    const muscle = ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus);
    const currentName = S.normalizeName(ex.name);
    const alts = state.catalog
      .filter(c => c && c.muscleGroup === muscle && S.normalizeName(c.name) !== currentName)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), "it"))
      .slice(0, 6);
    if (!alts.length) return "";
    return `
      <div class="ex-advice-alts">
        <div class="ex-advice-alts-title">🔄 Alternative stesso muscolo (${esc(muscle)})</div>
        <div class="ex-advice-alts-list">
          ${alts.map(c => {
            const cMax = S.getExerciseMaxWeight(c);
            return `<button type="button" class="btn-coach-alt js-coach-alt" data-ex-id="${esc(ex.id)}" data-cat-id="${esc(c.id)}">${esc(c.name)}${cMax > 0 ? ` · max ${formatDec(cMax)} kg` : ""}</button>`;
          }).join("")}
        </div>
      </div>
    `;
  }

  function parseRirNumeric(rirStr) {
    const val = String(rirStr == null ? "" : rirStr).trim();
    if (val === "0") return 0;
    if (val === "1") return 1;
    if (val === "2") return 2;
    if (val === "3+" || val === "3") return 3;
    return null;
  }

  function getRoutineBadgeMeta(routineName) {
    const name = String(routineName || "Seduta").trim();
    const match = /\bscheda\s+([a-z0-9]+)/i.exec(name);
    const shortTag = match ? match[1].toUpperCase() : name.slice(0, 6);
    const lower = name.toLowerCase();
    let colorClass = "cal-c0";
    if (lower.includes("scheda b")) colorClass = "cal-c1";
    else if (lower.includes("scheda c")) colorClass = "cal-c2";
    else if (lower.includes("scheda a")) colorClass = "cal-c0";
    else {
      let hash = 0;
      for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
      colorClass = `cal-c${hash % 5}`;
    }
    return { shortTag, colorClass, fullName: name };
  }

  function persist(skipExternalSync) {
    if (!S.saveState(state)) {
      showToast("Impossibile salvare in memoria locale", "danger");
      return false;
    }
    if (!skipExternalSync) scheduleExternalAutoSync();
    return true;
  }

  function syncRirVisibility() {
    if (typeof document === "undefined" || !document.body || !document.body.classList || !state || !state.prefs) return;
    document.body.classList.toggle("hide-rir", state.prefs.useRirInAdvice === false);
  }

  function getEffectiveExercise(ex, draft) {
    if (!ex) return ex;
    const swap = draft && draft.tempSwaps && draft.tempSwaps[ex.id];
    if (!swap) return ex;
    return Object.assign({}, ex, {
      catalogId: "catalogId" in swap ? swap.catalogId : ex.catalogId,
      name: swap.name || ex.name,
      muscleGroup: swap.muscleGroup || ex.muscleGroup,
      restSec: swap.restSec != null ? swap.restSec : ex.restSec,
      progressionMethod: swap.progressionMethod || ex.progressionMethod,
      weightStep: swap.weightStep !== undefined ? swap.weightStep : ex.weightStep,
      maxWeight: swap.maxWeight !== undefined ? swap.maxWeight : ex.maxWeight,
      focus: swap.focus || ex.focus,
      stimulus: swap.stimulus || ex.stimulus,
      repsTarget: swap.repsTarget || ex.repsTarget,
      defaultWeight: swap.defaultWeight != null ? swap.defaultWeight : ex.defaultWeight,
      _isTempSwap: true,
      _originalName: ex.name
    });
  }

  function getRecentExerciseHistory(ex, limit) {
    const maxItems = limit || 5;
    const list = [];
    const exIsForza = ex && (ex.focus === "Forza" || ex.stimulus === "Forza");
    for (const sess of getSortedHistoryDesc()) {
      const found = (sess.exercises || []).find(e => {
        if (!matchesExercise(e, ex) || !e.sets || !e.sets.length) return false;
        if (e.focus && ex.focus) {
          const histIsForza = e.focus === "Forza" || e.stimulus === "Forza";
          if (histIsForza !== exIsForza) return false;
        }
        return true;
      });
      if (found) {
        const working = found.sets.filter(s => !s.warmup);
        if (working.length) {
          list.push({
            sessionId: sess.id,
            dateISO: sess.dateISO,
            sets: working
          });
          if (list.length >= maxItems) break;
        }
      }
    }
    return list;
  }

  function getSessionMusclePlannedSets(routine, draft, muscleGroup) {
    if (!routine || !muscleGroup) return 3;
    let tot = 0;
    (routine.exercises || []).forEach(rawEx => {
      if (isExerciseSkipped(draft, rawEx.id)) return;
      const eff = getEffectiveExercise(rawEx, draft);
      const mg = eff.muscleGroup || S.inferMuscleGroup(eff.name, eff.focus);
      if (mg === muscleGroup) {
        const arr = draft && draft.exercises && Array.isArray(draft.exercises[rawEx.id])
          ? draft.exercises[rawEx.id].filter(s => !s.warmup)
          : null;
        tot += arr && arr.length ? arr.length : (parseInt(rawEx.sets, 10) || 3);
      }
    });
    return tot;
  }

  function getPreferredRoundingStep() {
    return S.normalizeWeightStep(state && state.prefs ? state.prefs.weightStep : 2.5);
  }

  function formatBytes(bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1).replace(".", ",")} KB`;
    return `${(n / 1048576).toFixed(1).replace(".", ",")} MB`;
  }

  function fileDateStamp() {
    const d = new Date();
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function ensureValidRoutineIds() {
    if (!state.routines.some(r => r.id === state.activeRoutineId)) {
      state.activeRoutineId = state.routines[0] ? state.routines[0].id : null;
    }
    if (!state.routines.some(r => r.id === state.manageRoutineId)) {
      state.manageRoutineId = state.routines[0] ? state.routines[0].id : null;
    }
    if (state.prefs && Array.isArray(state.prefs.routineCycleIds)) {
      state.prefs.routineCycleIds = state.prefs.routineCycleIds.filter(
        (id, idx, arr) => state.routines.some(r => r.id === id) && arr.indexOf(id) === idx
      );
    }
  }

  function getValidCycleIds() {
    if (!state || !state.prefs || !Array.isArray(state.prefs.routineCycleIds)) return [];
    return state.prefs.routineCycleIds.filter(
      (id, idx, arr) => state.routines.some(r => r.id === id) && arr.indexOf(id) === idx
    );
  }

  function getNextRoutineIdInCycle(completedRoutineId) {
    if (!state || !state.prefs || !state.prefs.routineCycleEnabled) return null;
    const cycle = getValidCycleIds();
    if (cycle.length < 2) return null;
    const idx = cycle.indexOf(completedRoutineId);
    if (idx === -1) return null;
    return cycle[(idx + 1) % cycle.length];
  }

  function getCycleInfoForRoutine(routineId) {
    if (!state || !state.prefs || !state.prefs.routineCycleEnabled) return null;
    const cycle = getValidCycleIds();
    if (cycle.length < 2) return null;
    const idx = cycle.indexOf(routineId);
    if (idx === -1) return null;
    const nextId = cycle[(idx + 1) % cycle.length];
    const nextR = state.routines.find(r => r.id === nextId);
    return {
      pos: idx + 1,
      total: cycle.length,
      nextId,
      nextName: nextR ? nextR.name : ""
    };
  }

  function hideToast() {
    const el = document.getElementById("toast");
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (el) el.classList.remove("show");
  }

  function showToast(msg, type, durationMs, action) {
    const el = document.getElementById("toast");
    if (!el) return;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    el.innerHTML = "";
    const msgSpan = document.createElement("span");
    msgSpan.className = "toast-msg";
    msgSpan.textContent = msg;
    el.appendChild(msgSpan);
    const hasAction = Boolean(action && typeof action.onClick === "function");
    if (hasAction) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-action";
      btn.textContent = action.label || "Annulla";
      btn.addEventListener("click", e => {
        e.stopPropagation();
        hideToast();
        action.onClick();
      });
      el.appendChild(btn);
    }
    const role = type === "danger" ? "alert" : "status";
    el.setAttribute("role", role);
    el.setAttribute("aria-live", type === "danger" ? "assertive" : "polite");
    el.setAttribute("aria-atomic", "true");
    el.className = "toast show" + (type === "success" ? " toast-success" : type === "danger" ? " toast-danger" : "");
    const ms = Number(durationMs) > 0 ? Number(durationMs) : (hasAction ? 7000 : 2700);
    toastTimer = setTimeout(() => {
      el.classList.remove("show");
      toastTimer = null;
    }, ms);
  }

  function showRestCompletedToast() {
    showToast("✅ Recupero completato! Pronto per la prossima serie", "success", 3000);
  }

  function openModal(opts) {
    const backdrop = document.getElementById("modalBackdrop");
    document.getElementById("modalTitle").textContent = opts.title || "";
    document.getElementById("modalBody").innerHTML = opts.bodyHtml || "";
    const footer = document.getElementById("modalFooter");
    footer.innerHTML = "";
    (opts.buttons || []).forEach(cfg => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `btn ${cfg.className || "btn-secondary"}`;
      btn.textContent = cfg.label;
      btn.addEventListener("click", () => {
        if (cfg.onClick) {
          const keepOpen = cfg.onClick();
          if (keepOpen !== true) closeModal();
        } else {
          closeModal();
        }
      });
      footer.appendChild(btn);
    });
    backdrop.classList.add("open");
    backdrop.setAttribute("aria-hidden", "false");
  }

  function closeModal() {
    const backdrop = document.getElementById("modalBackdrop");
    backdrop.classList.remove("open");
    backdrop.setAttribute("aria-hidden", "true");
  }

  /* ========================================================================
     PICKER IN-APP UNIVERSALI (<select>, RIR, DATA E ORA — ZERO POPUP NATIVI)
     ======================================================================== */
  function openPickerSheet(title, bodyHtml) {
    const backdrop = document.getElementById("pickerBackdrop");
    if (!backdrop) return;
    document.getElementById("pickerTitle").textContent = title || "Seleziona";
    document.getElementById("pickerBody").innerHTML = bodyHtml || "";
    backdrop.classList.add("open");
    backdrop.setAttribute("aria-hidden", "false");
  }

  function closePickerSheet() {
    const backdrop = document.getElementById("pickerBackdrop");
    if (!backdrop) return;
    backdrop.classList.remove("open");
    backdrop.setAttribute("aria-hidden", "true");
  }

  function formatDateButtonLabel(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return "Scegli data";
    const [y, m, d] = dateStr.split("-").map(n => parseInt(n, 10));
    const dt = new Date(y, m - 1, d);
    if (Number.isNaN(dt.getTime())) return dateStr;
    try {
      const txt = dt.toLocaleDateString("it-IT", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
      return txt.charAt(0).toUpperCase() + txt.slice(1);
    } catch {
      return dateStr;
    }
  }

  function getSelectLabelText(selectEl) {
    if (!selectEl) return "Seleziona";
    if (selectEl.classList.contains("set-select")) return "Seleziona RIR (margine)";
    if (selectEl.id) {
      const lbl = document.querySelector(`label[for="${selectEl.id}"]`);
      if (lbl && lbl.textContent.trim()) return lbl.textContent.trim();
    }
    const row = selectEl.closest(".toggle-row");
    if (row) {
      const heading = row.querySelector("div > div");
      if (heading && heading.textContent.trim()) return heading.textContent.trim();
    }
    return selectEl.getAttribute("aria-label") || "Seleziona opzione";
  }

  function openCustomSelectSheet(selectEl) {
    if (!selectEl || selectEl.disabled) return;
    const opts = Array.from(selectEl.options || []);
    if (!opts.length) return;
    const title = getSelectLabelText(selectEl);

    if (selectEl.classList.contains("set-select")) {
      const rirHints = { "-": "Nessuno", "0": "Cedim.", "1": "1 marg.", "2": "2 marg.", "3+": "Facile" };
      const pillsHtml = opts.map(o => `
        <button type="button" class="rir-pill-choice ${o.value === selectEl.value ? "selected" : ""} js-cp-opt" data-val="${esc(o.value)}">
          <strong>${esc(o.textContent.trim())}</strong>
          <span>${esc(rirHints[o.value] || "")}</span>
        </button>
      `).join("");
      openPickerSheet(title, `<div class="rir-pills-grid">${pillsHtml}</div>`);
      const body = document.getElementById("pickerBody");
      body.querySelectorAll(".js-cp-opt").forEach(btn => {
        btn.addEventListener("click", () => {
          hapticTap(10);
          selectEl.value = btn.dataset.val;
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
          closePickerSheet();
        });
      });
      return;
    }

    const showSearch = opts.length > 8;
    const buildOptsHtml = q => {
      const nq = S.normalizeName(q || "");
      const filtered = nq
        ? opts.filter(o => S.normalizeName(o.textContent).includes(nq))
        : opts;
      if (!filtered.length) {
        return `<div class="empty-state" style="padding:16px 6px;">Nessuna opzione trovata.</div>`;
      }
      return filtered.map(o => {
        const isSel = o.value === selectEl.value;
        return `
          <button type="button" class="picker-option-btn ${isSel ? "selected" : ""} js-cp-opt" data-val="${esc(o.value)}">
            <div class="picker-option-main">
              <div class="picker-option-name" style="text-transform:none; letter-spacing:0;">${esc(o.textContent.trim())}</div>
            </div>
            ${isSel ? `<span class="picker-option-badge">✓ Attivo</span>` : ""}
          </button>
        `;
      }).join("");
    };

    openPickerSheet(title, `
      ${showSearch ? `<div class="form-group" style="margin-bottom:10px;"><input id="cpSearchIn" class="input-field" type="search" placeholder="🔍 Filtra..." /></div>` : ""}
      <div id="cpList" class="picker-list">${buildOptsHtml("")}</div>
    `);

    const listEl = document.getElementById("cpList");
    const bindOptClicks = () => {
      if (!listEl) return;
      listEl.querySelectorAll(".js-cp-opt").forEach(btn => {
        btn.addEventListener("click", () => {
          hapticTap(10);
          selectEl.value = btn.dataset.val;
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
          closePickerSheet();
        });
      });
    };
    bindOptClicks();

    const searchIn = document.getElementById("cpSearchIn");
    if (searchIn) {
      searchIn.addEventListener("input", () => {
        if (listEl) {
          listEl.innerHTML = buildOptsHtml(searchIn.value);
          bindOptClicks();
        }
      });
    }
  }

  function openCustomDatePickerSheet(currentDateStr, onPick) {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const yest = new Date(now.getTime() - 86400000);
    const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;

    let selKey = /^\d{4}-\d{2}-\d{2}$/.test(String(currentDateStr || "")) ? currentDateStr : todayKey;
    let [viewYear, viewMonth] = selKey.split("-").map(n => parseInt(n, 10));
    viewMonth -= 1; // 0-indexed
    const monthsIT = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

    function renderMiniCal() {
      const firstDay = new Date(viewYear, viewMonth, 1);
      const startOffset = (firstDay.getDay() + 6) % 7;
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
      let cells = "";
      for (let i = 0; i < startOffset; i++) cells += `<div class="mini-cal-cell is-empty"></div>`;
      for (let day = 1; day <= daysInMonth; day++) {
        const key = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const cls = ["mini-cal-cell"];
        if (key === todayKey) cls.push("is-today");
        if (key === selKey) cls.push("selected");
        cells += `<button type="button" class="${cls.join(" ")} js-mcal-day" data-date="${key}">${day}</button>`;
      }

      openPickerSheet("📅 Scegli Data", `
        <div style="display:flex; gap:6px; margin-bottom:10px;">
          <button type="button" class="btn btn-secondary btn-sm js-mcal-quick" data-date="${todayKey}" style="flex:1;">Oggi</button>
          <button type="button" class="btn btn-secondary btn-sm js-mcal-quick" data-date="${yestKey}" style="flex:1;">Ieri</button>
        </div>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px;">
          <button type="button" class="btn-icon js-mcal-prev" aria-label="Mese precedente">‹</button>
          <div style="font-weight:800; font-size:0.95rem;">${monthsIT[viewMonth]} ${viewYear}</div>
          <button type="button" class="btn-icon js-mcal-next" aria-label="Mese successivo">›</button>
        </div>
        <div class="cal-weekdays">
          <div class="cal-weekday">L</div><div class="cal-weekday">M</div><div class="cal-weekday">M</div>
          <div class="cal-weekday">G</div><div class="cal-weekday">V</div><div class="cal-weekday">S</div><div class="cal-weekday">D</div>
        </div>
        <div class="mini-cal-grid">${cells}</div>
      `);

      const body = document.getElementById("pickerBody");
      body.querySelector(".js-mcal-prev").addEventListener("click", () => {
        viewMonth--;
        if (viewMonth < 0) { viewMonth = 11; viewYear--; }
        renderMiniCal();
      });
      body.querySelector(".js-mcal-next").addEventListener("click", () => {
        viewMonth++;
        if (viewMonth > 11) { viewMonth = 0; viewYear++; }
        renderMiniCal();
      });
      body.querySelectorAll(".js-mcal-quick, .js-mcal-day").forEach(btn => {
        btn.addEventListener("click", () => {
          hapticTap(10);
          const picked = btn.dataset.date;
          if (picked && onPick) onPick(picked);
          closePickerSheet();
        });
      });
    }

    renderMiniCal();
  }

  function openCustomTimePickerSheet(currentTimeStr, onPick) {
    const parts = /^\d{2}:\d{2}/.test(String(currentTimeStr || ""))
      ? currentTimeStr.slice(0, 5).split(":").map(n => parseInt(n, 10))
      : [new Date().getHours(), new Date().getMinutes()];
    let hh = Number.isNaN(parts[0]) ? 12 : Math.max(0, Math.min(23, parts[0]));
    let mm = Number.isNaN(parts[1]) ? 0 : Math.max(0, Math.min(59, parts[1]));

    function renderTimeUI() {
      const hStr = String(hh).padStart(2, "0");
      const mStr = String(mm).padStart(2, "0");
      openPickerSheet("🕒 Scegli Orario", `
        <div class="time-picker-row">
          <div class="time-picker-col">
            <span style="font-size:0.7rem; color:var(--text-muted); font-weight:800; text-transform:uppercase;">Ore</span>
            <div class="time-picker-val">${hStr}</div>
            <div class="time-step-btns">
              <button type="button" class="js-tp-h" data-d="-1">−</button>
              <button type="button" class="js-tp-h" data-d="1">+</button>
            </div>
          </div>
          <div style="text-align:center; font-size:1.5rem; font-weight:900; color:var(--text-muted);">:</div>
          <div class="time-picker-col">
            <span style="font-size:0.7rem; color:var(--text-muted); font-weight:800; text-transform:uppercase;">Minuti</span>
            <div class="time-picker-val">${mStr}</div>
            <div class="time-step-btns">
              <button type="button" class="js-tp-m" data-d="-5">−5</button>
              <button type="button" class="js-tp-m" data-d="-1">−</button>
              <button type="button" class="js-tp-m" data-d="1">+</button>
              <button type="button" class="js-tp-m" data-d="5">+5</button>
            </div>
          </div>
        </div>
        <div class="duration-chips-row" style="margin-bottom:14px; justify-content:center;">
          <button type="button" class="duration-chip-btn js-tp-now">Adesso</button>
          <button type="button" class="duration-chip-btn js-tp-minset" data-m="0">:00</button>
          <button type="button" class="duration-chip-btn js-tp-minset" data-m="15">:15</button>
          <button type="button" class="duration-chip-btn js-tp-minset" data-m="30">:30</button>
          <button type="button" class="duration-chip-btn js-tp-minset" data-m="45">:45</button>
        </div>
        <button type="button" class="btn btn-primary btn-block js-tp-confirm">Conferma ${hStr}:${mStr}</button>
      `);

      const body = document.getElementById("pickerBody");
      body.querySelectorAll(".js-tp-h").forEach(b => {
        b.addEventListener("click", () => {
          hh = (hh + parseInt(b.dataset.d, 10) + 24) % 24;
          renderTimeUI();
        });
      });
      body.querySelectorAll(".js-tp-m").forEach(b => {
        b.addEventListener("click", () => {
          mm = (mm + parseInt(b.dataset.d, 10) + 60) % 60;
          renderTimeUI();
        });
      });
      body.querySelectorAll(".js-tp-minset").forEach(b => {
        b.addEventListener("click", () => {
          mm = parseInt(b.dataset.m, 10) || 0;
          renderTimeUI();
        });
      });
      body.querySelector(".js-tp-now").addEventListener("click", () => {
        const d = new Date();
        hh = d.getHours();
        mm = d.getMinutes();
        renderTimeUI();
      });
      body.querySelector(".js-tp-confirm").addEventListener("click", () => {
        hapticTap(10);
        if (onPick) onPick(`${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`);
        closePickerSheet();
      });
    }

    renderTimeUI();
  }

  function initCustomPickers() {
    const backdrop = document.getElementById("pickerBackdrop");
    const closeBtn = document.getElementById("pickerCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", closePickerSheet);
    if (backdrop) {
      backdrop.addEventListener("click", e => {
        if (e.target === backdrop) closePickerSheet();
      });
    }

    // Intercetta TUTTI i <select> visibili (sia touch Android WebView che mouse/tastiera)
    // per impedire 100% l'apertura dei popup nativi Android/HyperOS con righe allargate
    let lastTouchSelectOpenAt = 0;
    let touchSelectStart = null;

    document.addEventListener("touchstart", e => {
      const sel = e.target && typeof e.target.closest === "function" ? e.target.closest("select") : null;
      if (sel && !sel.disabled && e.touches && e.touches.length === 1) {
        touchSelectStart = { sel, x: e.touches[0].clientX, y: e.touches[0].clientY };
      } else {
        touchSelectStart = null;
      }
    }, { capture: true, passive: true });

    document.addEventListener("touchend", e => {
      if (!touchSelectStart) return;
      const st = touchSelectStart;
      touchSelectStart = null;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      if (Math.hypot(t.clientX - st.x, t.clientY - st.y) > 10) return; // Era uno scroll, non un tap
      e.preventDefault();
      e.stopPropagation();
      lastTouchSelectOpenAt = Date.now();
      try { st.sel.blur(); } catch { /* ignorato */ }
      openCustomSelectSheet(st.sel);
    }, { capture: true, passive: false });

    document.addEventListener("mousedown", e => {
      const sel = e.target && typeof e.target.closest === "function" ? e.target.closest("select") : null;
      if (sel && !sel.disabled) {
        e.preventDefault();
      }
    }, true);

    document.addEventListener("click", e => {
      const target = e.target;
      if (!target || typeof target.closest !== "function") return;

      const sel = target.closest("select");
      if (sel && !sel.disabled) {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - lastTouchSelectOpenAt < 450) return;
        try { sel.blur(); } catch { /* ignorato */ }
        openCustomSelectSheet(sel);
        return;
      }

      const dateBtn = target.closest(".js-pick-date-btn");
      if (dateBtn) {
        const inputId = dateBtn.dataset.targetInput;
        const hiddenIn = inputId ? document.getElementById(inputId) : null;
        openCustomDatePickerSheet(hiddenIn ? hiddenIn.value : "", picked => {
          if (hiddenIn) hiddenIn.value = picked;
          const lbl = dateBtn.querySelector(".picker-trigger-text");
          if (lbl) lbl.textContent = formatDateButtonLabel(picked);
        });
        return;
      }

      const timeBtn = target.closest(".js-pick-time-btn");
      if (timeBtn) {
        const inputId = timeBtn.dataset.targetInput;
        const hiddenIn = inputId ? document.getElementById(inputId) : null;
        openCustomTimePickerSheet(hiddenIn ? hiddenIn.value : "", picked => {
          if (hiddenIn) hiddenIn.value = picked;
          const lbl = timeBtn.querySelector(".picker-trigger-text");
          if (lbl) lbl.textContent = picked;
        });
      }
    }, true);

    document.addEventListener("keydown", e => {
      const sel = e.target && e.target.tagName === "SELECT" ? e.target : null;
      if (sel && !sel.disabled && (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        try { sel.blur(); } catch { /* ignorato */ }
        openCustomSelectSheet(sel);
      }
    }, true);
  }

  /* ========================================================================
     RICERCA STORICO & 1RM PER CATALOGID / NOME
     ======================================================================== */
  function matchesExercise(histEx, targetEx) {
    if (!histEx || !targetEx) return false;
    if (histEx.catalogId && targetEx.catalogId && histEx.catalogId === targetEx.catalogId) return true;
    return S.normalizeName(histEx.name) === S.normalizeName(targetEx.name);
  }

  function getSortedHistoryDesc() {
    if (!state || !Array.isArray(state.history)) return [];
    return state.history.slice().sort((a, b) => {
      const ta = new Date(a.dateISO || 0).getTime() || 0;
      const tb = new Date(b.dateISO || 0).getTime() || 0;
      return tb - ta;
    });
  }

  function getLastExerciseSummary(ex) {
    for (const sess of getSortedHistoryDesc()) {
      const found = (sess.exercises || []).find(e => matchesExercise(e, ex) && e.sets && e.sets.length > 0);
      if (found) {
        const workingSets = found.sets.filter(s => !s.warmup);
        const refSets = workingSets.length ? workingSets : found.sets;
        let best = null;
        for (const s of refSets) {
          const orm = s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(s.weight, s.reps);
          const candidate = { weight: S.parseNum(s.weight), reps: Math.round(S.parseNum(s.reps)), rir: s.rir || "-", orm };
          if (!best || candidate.orm > best.orm || (candidate.orm === best.orm && candidate.weight > best.weight)) {
            best = candidate;
          }
        }
        return { sessionId: sess.id, dateISO: sess.dateISO, sets: refSets, bestSet: best };
      }
    }
    return null;
  }

  function getBestHistoricalStats(ex) {
    let best1RM = 0;
    let maxWeight = 0;
    for (const sess of state.history) {
      const found = (sess.exercises || []).find(e => matchesExercise(e, ex) && e.sets && e.sets.length > 0);
      if (found) {
        for (const s of found.sets) {
          if (s.warmup) continue;
          const w = S.parseNum(s.weight);
          const orm = s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(w, s.reps);
          if (orm > best1RM) best1RM = orm;
          if (w > maxWeight) maxWeight = w;
        }
      }
    }
    return { best1RM, maxWeight };
  }

  function getBestHistorical1RM(ex) {
    return getBestHistoricalStats(ex).best1RM;
  }

  /* ========================================================================
     SELETTORE DINAMICO STIMOLO (FORZA vs IPERTROFIA)
     ======================================================================== */
  function computeStimulusPreset(ex, stimulus) {
    const isForza = stimulus === "Forza";
    const isCore = stimulus === "Core";
    const best1RM = getBestHistorical1RM(ex);
    const roundingStep = getPreferredRoundingStep();

    let suggestedWeight = S.parseNum(ex && ex.defaultWeight);
    if (best1RM > 0 && !isCore) {
      const pct = isForza ? 0.825 : 0.70;
      suggestedWeight = S.roundToGymStep(best1RM * pct, roundingStep);
    }

    if (isCore) {
      return {
        stimulus: "Ipertrofia",
        focus: "Core",
        sets: 3,
        repsTarget: "12–15",
        restSec: 60,
        suggestedWeight
      };
    }

    return {
      stimulus: isForza ? "Forza" : "Ipertrofia",
      focus: isForza ? "Forza" : "Ipertrofia",
      sets: isForza ? 4 : 3,
      repsTarget: isForza ? "4–6" : "8–12",
      restSec: S.estimateRecommendedRestSec(ex, stimulus, false),
      suggestedWeight
    };
  }

  /* ========================================================================
     BOZZE & CRASH RECOVERY
     ======================================================================== */
  function touchDraft(draft) {
    if (draft && typeof draft === "object") draft.updatedAt = Date.now();
  }

  function getOrCreateDraft(routine) {
    if (!routine) return null;
    let draft = state.drafts[routine.id];
    if (!draft) {
      draft = { exercises: {}, note: "", updatedAt: Date.now() };
      state.drafts[routine.id] = draft;
    }
    let changed = false;
    for (const ex of routine.exercises) {
      if (!Array.isArray(draft.exercises[ex.id]) || draft.exercises[ex.id].length === 0) {
        const lastInfo = getLastExerciseSummary(ex);
        const fallbackReps = S.extractTargetRepsDefault(ex.repsTarget);
        const arr = [];
        const numSets = Math.max(1, parseInt(ex.sets, 10) || 3);
        const autoAdvice = (state && state.prefs && state.prefs.autoApplyAdvice && lastInfo)
          ? computeProgressionAdvice(ex, lastInfo)
          : null;
        const useSuggested = Boolean(autoAdvice && (
          (autoAdvice.suggestedWeight && autoAdvice.suggestedWeight > 0) ||
          (Array.isArray(autoAdvice.suggestedSets) && autoAdvice.suggestedSets.length > 0) ||
          (autoAdvice.suggestedWeight == null && autoAdvice.suggestedReps > 0)
        ));
        for (let i = 0; i < numSets; i++) {
          const prevSet = lastInfo && lastInfo.sets[i]
            ? lastInfo.sets[i]
            : (lastInfo && lastInfo.sets[lastInfo.sets.length - 1]);
          const perSetSug = (useSuggested && Array.isArray(autoAdvice.suggestedSets) && autoAdvice.suggestedSets[i])
            ? autoAdvice.suggestedSets[i]
            : null;
          const w = perSetSug
            ? perSetSug.weight
            : (useSuggested
              ? autoAdvice.suggestedWeight
              : (prevSet ? prevSet.weight : (ex.defaultWeight > 0 ? ex.defaultWeight : "")));
          const r = perSetSug
            ? perSetSug.reps
            : ((useSuggested && autoAdvice.suggestedReps)
              ? autoAdvice.suggestedReps
              : (prevSet ? prevSet.reps : fallbackReps));
          const rir = useSuggested ? "-" : (prevSet && prevSet.rir ? prevSet.rir : "-");
          arr.push({
            weight: w === 0 || w === "" ? "" : weightInputValue(w),
            reps: String(r),
            rir: S.RIR_OPTIONS.includes(rir) ? rir : "-",
            done: false
          });
        }
        draft.exercises[ex.id] = arr;
        changed = true;
      }
    }
    if (changed) {
      touchDraft(draft);
      persist();
    }
    return draft;
  }

  function detectRecoverableSession() {
    const sess = state.activeSession || {};
    let targetRid = sess.routineId && state.routines.some(r => r.id === sess.routineId) ? sess.routineId : null;
    let doneCount = 0;
    let hasNotes = false;

    for (const r of state.routines) {
      const d = state.drafts[r.id];
      if (!d) continue;
      let rDone = 0;
      for (const ex of r.exercises) {
        const arr = (d.exercises && d.exercises[ex.id]) || [];
        rDone += arr.filter(s => s.done).length;
      }
      const rNote = Boolean((d.note || "").trim());
      if (rDone > 0 || rNote) {
        if (!targetRid || r.id === targetRid) {
          targetRid = r.id;
          doneCount = rDone;
          hasNotes = rNote;
        }
      }
    }

    const timerRunning = Boolean(sess.startedAtMs > 0) || Boolean(sess.restTimer && sess.restTimer.active);
    if (!targetRid && !timerRunning) return null;

    const routine = state.routines.find(r => r.id === (targetRid || state.activeRoutineId));
    if (!routine) return null;

    if (doneCount === 0 && !hasNotes && !timerRunning) return null;
    return { routine, doneCount, hasNotes, timerRunning };
  }

  function renderRecoveryBanner() {
    const bannerEl = document.getElementById("crashRecoveryBanner");
    if (!bannerEl) return;
    if (recoveryBannerDismissed) {
      bannerEl.style.display = "none";
      return;
    }
    const rec = detectRecoverableSession();
    if (!rec) {
      bannerEl.style.display = "none";
      return;
    }

    const elapsed = T.getSessionElapsedSec();
    const timePart = elapsed > 0 ? ` · ⏱️ ${formatDuration(elapsed)}` : "";
    const setsPart = rec.doneCount > 0 ? ` · ${rec.doneCount} serie fatte` : "";

    bannerEl.style.display = "block";
    bannerEl.innerHTML = `
      <div class="recovery-banner">
        <div class="recovery-info">
          <div class="recovery-title">⚡ Allenamento in corso ripristinato</div>
          <div class="recovery-sub">${esc(rec.routine.name)}${setsPart}${timePart}</div>
        </div>
        <div class="recovery-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btnRecoveryResume">Riprendi</button>
          <button type="button" class="btn btn-danger btn-sm" id="btnRecoveryDiscard">Scarta</button>
        </div>
      </div>
    `;

    document.getElementById("btnRecoveryResume").addEventListener("click", () => {
      state.activeRoutineId = rec.routine.id;
      T.setActiveRoutineContext(rec.routine.id);
      recoveryBannerDismissed = true;
      persist();
      renderRecoveryBanner();
      switchTab("train");
      updateTimersUI();
      jumpToNextPendingExercise();
    });

    document.getElementById("btnRecoveryDiscard").addEventListener("click", () => {
      openModal({
        title: "Scarta Sessione in Corso",
        bodyHtml: `<p style="margin:0; color:var(--text-muted); font-size:0.9rem;">Vuoi scartare l'allenamento non salvato di <strong>${esc(rec.routine.name)}</strong> e azzerare i timer?</p>`,
        buttons: [
          { label: "Annulla", className: "btn-secondary" },
          {
            label: "Scarta",
            className: "btn-danger",
            onClick: () => {
              const undoDraft = cloneJson(state.drafts[rec.routine.id] || null);
              const undoSession = cloneJson(state.activeSession || {});
              delete state.drafts[rec.routine.id];
              T.closeRestTimer();
              T.resetSessionTimer();
              state.activeSession.routineId = null;
              recoveryBannerDismissed = true;
              persist();
              renderRecoveryBanner();
              renderCurrentTab();
              showToast("Sessione in corso scartata", "success", 7000, {
                label: "Annulla",
                onClick: () => {
                  if (undoDraft) state.drafts[rec.routine.id] = undoDraft;
                  state.activeSession = undoSession;
                  state.activeSession.routineId = rec.routine.id;
                  recoveryBannerDismissed = false;
                  persist();
                  renderRecoveryBanner();
                  renderCurrentTab();
                  showToast("Sessione in corso ripristinata", "success");
                }
              });
            }
          }
        ]
      });
    });
  }

  /* ========================================================================
     SUPERSERIE ACCORPATE (GROUPING HELPER)
     ======================================================================== */
  function groupRoutineExercises(exercises) {
    const groups = [];
    let i = 0;
    while (i < exercises.length) {
      const curr = exercises[i];
      const next = exercises[i + 1];
      if (curr.supersetGroupId && next && next.supersetGroupId === curr.supersetGroupId) {
        groups.push({
          type: "superset",
          groupId: curr.supersetGroupId,
          items: [curr, next],
          indices: [i, i + 1]
        });
        i += 2;
      } else {
        groups.push({
          type: "single",
          item: curr,
          index: i
        });
        i += 1;
      }
    }
    return groups;
  }

  /* ========================================================================
     UPDATE LIVE TIMER GLOBALE & TIMER RECUPERO (CHIAMATO DAL TICKER)
     ======================================================================== */
  function clearRestAutoCloseTimer() {
    if (restAutoCloseTimerId) {
      clearTimeout(restAutoCloseTimerId);
      restAutoCloseTimerId = null;
    }
  }

  function updateTimersUI() {
    // 1. Timer globale di sessione
    const sessClockEl = document.getElementById("sessionClockDisplay");
    const sessToggleBtn = document.getElementById("btnSessionTimerToggle");
    const sessStatusDot = document.getElementById("sessionClockDot");

    if (sessClockEl) {
      const elapsed = T.getSessionElapsedSec();
      sessClockEl.textContent = formatDuration(elapsed);
      const sess = state.activeSession;
      const isRunning = Boolean(sess.startedAtMs > 0 && !sess.isPaused);
      const isPaused = Boolean(sess.startedAtMs > 0 && sess.isPaused);

      if (sessStatusDot) {
        sessStatusDot.className = "session-dot " + (isRunning ? "running" : isPaused ? "paused" : "");
      }
      if (sessToggleBtn) {
        if (!sess.startedAtMs) {
          sessToggleBtn.textContent = "Avvia";
        } else if (sess.isPaused) {
          sessToggleBtn.textContent = "Riprendi";
        } else {
          sessToggleBtn.textContent = "Pausa";
        }
      }
    }

    // 2. Timer di recupero flottante
    const bar = document.getElementById("restTimerBar");
    if (!bar) return;
    const snap = T.getRestSnapshot();
    if (!snap.active) {
      clearRestAutoCloseTimer();
      bar.classList.remove("visible", "finished", "alarming");
      if (document.body && document.body.classList && typeof document.body.classList.toggle === "function") document.body.classList.toggle("has-rest-bar", false);
      return;
    }

    document.getElementById("restExerciseLabel").textContent = snap.finished
      ? "✅ Recupero completato! Pronto per la prossima serie"
      : snap.label;
    document.getElementById("restCountdown").textContent = snap.finished
      ? (snap.isAlarming ? "VIA!" : "FATTO!")
      : formatSeconds(snap.remSec);
    document.getElementById("restProgressBar").style.width = `${snap.pct}%`;

    const minusBtn = document.getElementById("restMinus15");
    const plusBtn = document.getElementById("restPlus15");
    const plus30Btn = document.getElementById("restPlus30");
    const stopAlarmBtn = document.getElementById("restStopAlarmBtn");
    const finishBtn = document.getElementById("restFinishBtn");
    const closeBtn = document.getElementById("restCloseBtn");

    if (snap.isAlarming) {
      if (minusBtn) minusBtn.style.display = "none";
      if (plusBtn) plusBtn.style.display = "inline-flex";
      if (plus30Btn) plus30Btn.style.display = "inline-flex";
      if (stopAlarmBtn) stopAlarmBtn.style.display = "inline-flex";
      if (finishBtn) finishBtn.style.display = "none";
      if (closeBtn) closeBtn.textContent = "✕";
    } else if (snap.finished) {
      if (minusBtn) minusBtn.style.display = "none";
      if (plusBtn) plusBtn.style.display = "inline-flex";
      if (plus30Btn) plus30Btn.style.display = "inline-flex";
      if (stopAlarmBtn) stopAlarmBtn.style.display = "none";
      if (finishBtn) finishBtn.style.display = "none";
      if (closeBtn) closeBtn.textContent = "✕";
    } else {
      if (minusBtn) minusBtn.style.display = "inline-flex";
      if (plusBtn) plusBtn.style.display = "inline-flex";
      if (plus30Btn) plus30Btn.style.display = "none";
      if (stopAlarmBtn) stopAlarmBtn.style.display = "none";
      if (finishBtn) finishBtn.style.display = "inline-flex";
      if (closeBtn) closeBtn.textContent = "✕";
    }

    bar.classList.add("visible");
    bar.classList.toggle("finished", snap.finished);
    bar.classList.toggle("alarming", snap.isAlarming);
    if (document.body && document.body.classList && typeof document.body.classList.toggle === "function") document.body.classList.toggle("has-rest-bar", true);

    // Dopo la fine del recupero la barra resta visibile 3 secondi (come il toast), poi sparisce.
    // Durante l'allarme non si chiude; se l'utente aggiunge tempo (+15s/+30s) il timer viene annullato.
    if (snap.finished && !snap.isAlarming) {
      if (!restAutoCloseTimerId) {
        restAutoCloseTimerId = setTimeout(() => {
          restAutoCloseTimerId = null;
          T.closeRestTimer();
          updateTimersUI();
        }, 3000);
      }
    } else {
      clearRestAutoCloseTimer();
    }
  }

  /* ========================================================================
     SEZIONE 1: TAB "ALLENA"
     ======================================================================== */
  function computeLiveSessionMetrics(routine, draft) {
    let totalSets = 0;
    let doneSets = 0;
    let totalVolume = 0;
    let best1RM = 0;

    for (const ex of routine.exercises) {
      if (isExerciseSkipped(draft, ex.id)) continue;
      const sets = (draft && draft.exercises[ex.id]) || [];
      for (const s of sets) {
        if (s.warmup) continue;
        totalSets++;
        if (s.done) {
          doneSets++;
          const w = S.parseNum(s.weight);
          const r = Math.round(S.parseNum(s.reps));
          totalVolume += w * r;
          const orm = S.calcEpley1RM(w, r);
          if (orm > best1RM) best1RM = orm;
        }
      }
    }
    const extraList = (draft && Array.isArray(draft.extraCompletedExercises)) ? draft.extraCompletedExercises : [];
    for (const ex of extraList) {
      for (const s of (ex.sets || [])) {
        if (s.warmup) continue;
        totalSets++;
        doneSets++;
        const w = S.parseNum(s.weight);
        const r = Math.round(S.parseNum(s.reps));
        totalVolume += w * r;
        const orm = s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(w, r);
        if (orm > best1RM) best1RM = orm;
      }
    }
    const pct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
    return { totalSets, doneSets, pct, totalVolume: Math.round(totalVolume), best1RM };
  }

  function updateDashboardMetricsDOM(routine, draft) {
    const m = computeLiveSessionMetrics(routine, draft);
    const setsEl = document.getElementById("dashSetsVal");
    const volEl = document.getElementById("dashVolVal");
    const ormEl = document.getElementById("dashOrmVal");
    const barEl = document.getElementById("dashProgressFill");
    const pctEl = document.getElementById("dashPctPill");
    if (setsEl) setsEl.textContent = `${m.doneSets}/${m.totalSets}`;
    if (volEl) volEl.textContent = `${formatInt(m.totalVolume)} kg`;
    if (ormEl) ormEl.textContent = m.best1RM > 0 ? `${formatDec(m.best1RM)} kg` : "—";
    if (barEl) barEl.style.width = `${m.pct}%`;
    if (pctEl) {
      pctEl.textContent = `${m.pct}%`;
      pctEl.classList.toggle("done", m.pct >= 100);
    }
    updateJumpNextFab();
  }

  function findNextPendingTrainTarget(routine, draft) {
    if (!routine || !Array.isArray(routine.exercises) || !routine.exercises.length) {
      return null;
    }
    const grouped = groupRoutineExercises(routine.exercises);
    const pending = [];
    for (const grp of grouped) {
      if (grp.type === "single") {
        const rawEx = grp.item;
        const ex = getEffectiveExercise(rawEx, draft);
        const setsData = (draft && draft.exercises && draft.exercises[rawEx.id]) || [];
        const isSettled = isExerciseSettled(draft, rawEx.id);
        const allDone = setsData.length > 0 && setsData.every(s => s.done);
        if (!isSettled && !allDone) {
          const doneCount = setsData.filter(s => s.done && !s.warmup).length;
          pending.push({
            type: "single",
            selector: `[data-card-ex-id="${rawEx.id}"]`,
            collapseKey: rawEx.id,
            numLabel: String(grp.index + 1).padStart(2, "0"),
            title: ex.name,
            inProgress: doneCount > 0
          });
        }
      } else {
        const [rawEx1, rawEx2] = grp.items;
        const ex1 = getEffectiveExercise(rawEx1, draft);
        const ex2 = getEffectiveExercise(rawEx2, draft);
        const setsA = (draft && draft.exercises && draft.exercises[rawEx1.id]) || [];
        const setsB = (draft && draft.exercises && draft.exercises[rawEx2.id]) || [];
        const anySsSkipped = isExerciseSkipped(draft, rawEx1.id) || isExerciseSkipped(draft, rawEx2.id);
        const allSsLocked = isExerciseLocked(draft, rawEx1.id) && isExerciseLocked(draft, rawEx2.id);
        const allSsDone = setsA.length > 0 && setsB.length > 0 && setsA.every(s => s.done) && setsB.every(s => s.done);
        if (!anySsSkipped && !allSsLocked && !allSsDone) {
          const anyDone = setsA.some(s => s.done) || setsB.some(s => s.done);
          pending.push({
            type: "superset",
            selector: `[data-card-ss-id="${grp.groupId}"]`,
            collapseKey: grp.groupId,
            numLabel: `SS ${grp.indices[0] + 1}+${grp.indices[1] + 1}`,
            title: `${ex1.name} + ${ex2.name}`,
            inProgress: anyDone
          });
        }
      }
    }
    if (pending.length) {
      // Priorita' all'esercizio gia' iniziato (es. macchina occupata su quello precedente):
      // si riprende da li' e solo dopo si torna al primo esercizio non svolto della scaletta.
      const inProgress = pending.filter(t => t.inProgress);
      return inProgress.length ? inProgress[inProgress.length - 1] : pending[0];
    }
    return {
      type: "finish",
      selector: "#workoutFinishCard",
      collapseKey: null,
      numLabel: "✓",
      title: "Salva seduta",
      inProgress: false
    };
  }

  function syncJumpNextFabVisibility() {
    const fab = document.getElementById("btnJumpNextExercise");
    if (!fab) return;
    // Il pulsante resta sempre disponibile durante la seduta: non deve
    // sparire quando l'esercizio di destinazione è già visibile.
    fab.classList.toggle("visible", Boolean(jumpNextFabTarget));
  }

  function updateJumpNextFab() {
    const fab = document.getElementById("btnJumpNextExercise");
    if (!fab) return;
    if (!state || !state.routines || !state.routines.length) {
      jumpNextFabTarget = null;
      fab.classList.remove("visible", "is-finish");
      return;
    }
    const routine = state.routines.find(r => r.id === state.activeRoutineId) || state.routines[0];
    if (!routine || !routine.exercises || !routine.exercises.length) {
      jumpNextFabTarget = null;
      fab.classList.remove("visible", "is-finish");
      return;
    }
    const draft = getOrCreateDraft(routine);
    const target = findNextPendingTrainTarget(routine, draft);
    if (!target) {
      jumpNextFabTarget = null;
      fab.classList.remove("visible", "is-finish");
      return;
    }
    jumpNextFabTarget = target;
    const numEl = document.getElementById("jumpNextNum");
    const txtEl = document.getElementById("jumpNextText");
    if (numEl) numEl.textContent = target.numLabel;
    if (txtEl) {
      txtEl.textContent = target.type === "finish"
        ? "Salva seduta"
        : (target.inProgress ? `Riprendi · ${target.title}` : `Prossimo · ${target.title}`);
    }
    fab.classList.toggle("is-finish", target.type === "finish");
    syncJumpNextFabVisibility();
  }

  // Calcola lo scroll verticale per portare un elemento subito sotto l'header sticky,
  // rispettando il bordo del documento (primo esercizio in alto, ultimo in fondo).
  function computeJumpScrollTop(targetAbsTop, headerHeight, viewportHeight, docScrollHeight, gap) {
    const absTop = Number(targetAbsTop) || 0;
    const headerH = Math.max(0, Number(headerHeight) || 0);
    const viewH = Math.max(0, Number(viewportHeight) || 0);
    const docH = Math.max(viewH, Number(docScrollHeight) || 0);
    const gapNum = gap == null ? 14 : Number(gap);
    const margin = Number.isFinite(gapNum) ? Math.max(0, gapNum) : 14;
    const maxScroll = Math.max(0, docH - viewH);
    const desired = absTop - headerH - margin;
    return Math.max(0, Math.min(maxScroll, Math.round(desired)));
  }

  function getStickyHeaderHeight() {
    const header = document.querySelector ? document.querySelector(".app-header") : null;
    if (!header || typeof header.getBoundingClientRect !== "function") return 0;
    let position = "sticky";
    try {
      if (global.getComputedStyle) position = global.getComputedStyle(header).position || position;
    } catch {
      position = "static";
    }
    if (position !== "sticky" && position !== "fixed") return 0;
    return Math.max(0, header.getBoundingClientRect().height || 0);
  }

  function scrollElementBelowHeader(el, gap) {
    if (!el || typeof el.getBoundingClientRect !== "function") return 0;
    const rect = el.getBoundingClientRect();
    const scrollY = typeof global.scrollY === "number" ? global.scrollY : (global.pageYOffset || 0);
    const root = document.documentElement || document.body;
    const docH = root ? (root.scrollHeight || 0) : 0;
    const top = computeJumpScrollTop(
      rect.top + scrollY,
      getStickyHeaderHeight(),
      global.innerHeight || 0,
      docH,
      gap == null ? 14 : gap
    );
    if (typeof global.scrollTo === "function") {
      const left = typeof global.scrollX === "number" ? global.scrollX : (global.pageXOffset || 0);
      global.scrollTo({ top, left, behavior: "auto" });
    } else if (typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "start", behavior: "auto" });
    }
    return top;
  }

  function jumpToNextPendingExercise() {
    if (currentTab !== "train") {
      switchTab("train");
      if (global.requestAnimationFrame) {
        global.requestAnimationFrame(() => jumpToNextPendingExercise());
      } else {
        setTimeout(() => jumpToNextPendingExercise(), 0);
      }
      return;
    }
    if (!state || !state.routines || !state.routines.length) return;
    const routine = state.routines.find(r => r.id === state.activeRoutineId) || state.routines[0];
    if (!routine) return;
    const draft = getOrCreateDraft(routine);
    const target = findNextPendingTrainTarget(routine, draft);
    if (!target) return;

    if (target.collapseKey && collapsedExerciseIds.has(target.collapseKey)) {
      collapsedExerciseIds.delete(target.collapseKey);
      renderTrainView();
    }

    const el = document.querySelector(target.selector);
    if (!el) return;
    hapticTap(10);
    // Posizionamento immediato sotto l'header sticky: niente scroll animato lungo
    // tutta la pagina, così l'esercizio corretto è già in cima appena si tocca "Riprendi".
    scrollElementBelowHeader(el, 14);
    el.classList.remove("card-jump-highlight");
    void el.offsetWidth;
    el.classList.add("card-jump-highlight");
    setTimeout(() => el.classList.remove("card-jump-highlight"), 1450);
  }

  function parseRepsRange(repsTarget, focus) {
    const nums = String(repsTarget || "").match(/\d+/g);
    if (nums && nums.length >= 2) {
      const a = parseInt(nums[0], 10);
      const b = parseInt(nums[1], 10);
      return { min: Math.min(a, b), max: Math.max(a, b) };
    }
    if (nums && nums.length === 1) {
      const v = parseInt(nums[0], 10);
      return { min: v, max: v };
    }
    if (focus === "Forza") return { min: 4, max: 6 };
    if (focus === "Core") return { min: 12, max: 15 };
    return { min: 8, max: 12 };
  }

  /**
   * Delega al motore interno GymCoach (www/js/coach.js) il calcolo dei consigli di progressione,
   * consolidamento, tempi di recupero, aumento serie e azioni 1-Click.
   */
  function computeProgressionAdvice(ex, lastInfo, opts) {
    if (!lastInfo || !Array.isArray(lastInfo.sets) || lastInfo.sets.length === 0) {
      return null;
    }
    const o = opts || {};
    const recentHistory = Array.isArray(o.recentHistory)
      ? o.recentHistory
      : (o.isLiveEstimate
        ? [{ sets: lastInfo.sets, dateISO: new Date().toISOString() }].concat(getRecentExerciseHistory(ex, 4))
        : getRecentExerciseHistory(ex, 5));

    const includeIndirect = !state || !state.prefs || state.prefs.includeIndirectVolume !== false;
    let weeklyMuscleInfo = o.weeklyMuscleInfo || null;
    if (!weeklyMuscleInfo && C && typeof C.computeWeeklyMuscleVolume === "function" && state) {
      const volMap = C.computeWeeklyMuscleVolume(state.history || [], includeIndirect);
      const mg = ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus);
      weeklyMuscleInfo = volMap[mg] || null;
    }

    // Media scorrevole di 28 giorni normalizzata a settimana: serve come
    // secondo segnale per distinguere un picco/calo isolato dal trend reale.
    let monthlyMuscleInfo = o.monthlyMuscleInfo || null;
    if (!monthlyMuscleInfo && C && typeof C.computeRollingMuscleVolume === "function" && state) {
      const volMap = C.computeRollingMuscleVolume(state.history || [], includeIndirect, 28);
      const mg = ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus);
      monthlyMuscleInfo = volMap[mg] || null;
    }

    if (C && typeof C.evaluateExercise === "function") {
      return C.evaluateExercise({
        ex,
        lastInfo,
        recentHistory,
        pendingSets: Array.isArray(o.pendingSets) ? o.pendingSets : null,
        plannedSets: o.plannedSets || ex.sets,
        sessionMuscleSets: o.sessionMuscleSets || (parseInt(ex.sets, 10) || 3),
        weeklyMuscleInfo,
        monthlyMuscleInfo,
        isSuperset: Boolean(o.isSuperset || ex.supersetGroupId),
        isLiveEstimate: Boolean(o.isLiveEstimate),
        prefs: (state && state.prefs) || S.getDefaultPrefs()
      });
    }
    return null;
  }

  function detectDeloadNeed(ex) {
    const lastInfo = getLastExerciseSummary(ex);
    if (!lastInfo) return null;
    const evalRes = computeProgressionAdvice(ex, lastInfo);
    return evalRes && evalRes.deload ? evalRes.deload : null;
  }

  function executeCoachAction(routine, draft, rawEx, actionObj) {
    if (!routine || !draft || !rawEx || !actionObj || !actionObj.type) return false;
    const exId = rawEx.id;
    const effEx = getEffectiveExercise(rawEx, draft);
    const payload = actionObj.payload || {};
    const arr = draft.exercises[exId];

    if (actionObj.type === "pick_alternative") {
      openTempSwapExerciseModal(routine, draft, rawEx);
      return true;
    }

    if (actionObj.type === "switch_stimulus") {
      const nextFocus = payload.focus === "Forza" || payload.focus === "Core" ? payload.focus : "Ipertrofia";
      const nextStimulus = nextFocus === "Forza" ? "Forza" : "Ipertrofia";
      const nextReps = String(payload.repsTarget || (nextFocus === "Forza" ? "4–6" : nextFocus === "Core" ? "12–15" : "8–12"));
      const nextRest = Math.max(10, Math.round(S.parseNum(payload.restSec)) || (nextFocus === "Forza" ? 150 : nextFocus === "Core" ? 60 : 90));
      if (draft.tempSwaps && draft.tempSwaps[exId]) {
        Object.assign(draft.tempSwaps[exId], { focus: nextFocus, stimulus: nextStimulus, repsTarget: nextReps, restSec: nextRest });
      } else {
        Object.assign(rawEx, { focus: nextFocus, stimulus: nextStimulus, repsTarget: nextReps, restSec: nextRest });
      }
      const nextDefaultReps = String(S.extractTargetRepsDefault(nextReps));
      if (Array.isArray(arr)) {
        arr.forEach(s => {
          if (!s.done && !s.warmup) s.reps = nextDefaultReps;
        });
      }
      touchDraft(draft);
      persist();
      renderTrainView();
      showToast(`Stimolo aggiornato: ${nextFocus} · ${nextReps} rip. · recupero ${formatRestBadge(nextRest)}`, "success");
      return true;
    }

    if (actionObj.type === "apply_sets" && Array.isArray(payload.sets)) {
      if (!Array.isArray(arr)) return false;
      const workingIndices = [];
      arr.forEach((s, idx) => { if (!s.warmup) workingIndices.push(idx); });
      let updated = 0;
      workingIndices.forEach((rowIdx, wPos) => {
        const row = arr[rowIdx];
        if (!row.done) {
          const spec = payload.sets[wPos] || payload.sets[payload.sets.length - 1];
          if (spec) {
            if (spec.weight != null && spec.weight !== "") row.weight = weightInputValue(spec.weight);
            if (spec.reps != null && spec.reps !== "") row.reps = String(spec.reps);
            updated++;
          }
        }
      });
      if (updated === 0) {
        showToast("Tutte le serie allenanti sono già completate", "info");
        return false;
      }
      persist();
      renderTrainView();
      showToast(`Piano serie applicato (${updated} serie)!`, "success");
      return true;
    }

    if (actionObj.type === "apply_uniform" || actionObj.type === "apply_deload") {
      if (!Array.isArray(arr)) return false;
      let updated = 0;
      arr.forEach(s => {
        if (!s.done && !s.warmup) {
          if (payload.weight != null && payload.weight !== "") s.weight = weightInputValue(payload.weight);
          if (payload.reps != null && payload.reps !== "") s.reps = String(payload.reps);
          updated++;
        }
      });
      if (actionObj.type === "apply_deload" && payload.reduceSets && arr.filter(s => !s.done && !s.warmup).length >= 3) {
        const lastIdx = arr.length - 1;
        if (!arr[lastIdx].done && !arr[lastIdx].warmup) arr.pop();
      }
      if (updated === 0) {
        showToast("Tutte le serie allenanti sono già completate", "info");
        return false;
      }
      persist();
      renderTrainView();
      showToast(
        actionObj.type === "apply_deload"
          ? `Scarico applicato: ${formatDec(payload.weight)} kg × ${payload.reps}`
          : `Applicato: ${formatDec(payload.weight)} kg × ${payload.reps} rip.`,
        "success"
      );
      return true;
    }

    if (actionObj.type === "adjust_rest") {
      const nextSec = Math.max(15, Math.round(S.parseNum(payload.restSec)) || 90);
      if (draft.tempSwaps && draft.tempSwaps[exId]) {
        draft.tempSwaps[exId].restSec = nextSec;
      } else {
        rawEx.restSec = nextSec;
      }
      persist();
      renderTrainView();
      showToast(`Recupero aggiornato a ${formatRestBadge(nextSec)}!`, "success");
      return true;
    }

    if (actionObj.type === "add_set") {
      if (!Array.isArray(arr)) return false;
      const workingCount = arr.filter(s => !s.warmup).length;
      const targetCount = Math.min(8, Math.max(workingCount + 1, parseInt(payload.nextSets, 10) || (workingCount + 1)));
      const lastWorking = arr.slice().reverse().find(s => !s.warmup) || arr[arr.length - 1];
      const fallbackW = payload.weight != null ? weightInputValue(payload.weight) : (lastWorking ? lastWorking.weight : "");
      const fallbackR = payload.reps != null ? String(payload.reps) : (lastWorking ? lastWorking.reps : "10");
      while (arr.filter(s => !s.warmup).length < targetCount) {
        arr.push({ weight: fallbackW, reps: fallbackR, rir: "-", done: false });
      }
      if (!(draft.tempSwaps && draft.tempSwaps[exId])) {
        const baseSets = Math.max(1, parseInt(rawEx.sets, 10) || workingCount || 1);
        if (targetCount > baseSets && !(Number(rawEx.adviceBaseSets) > 0)) {
          rawEx.adviceBaseSets = baseSets;
        }
        rawEx.sets = targetCount;
      }
      persist();
      renderTrainView();
      showToast(`Volume aggiornato a ${targetCount} serie su ${effEx.name}!`, "success");
      return true;
    }

    if (actionObj.type === "switch_method" && payload.methodId && S.TRAINING_METHODS[payload.methodId]) {
      if (draft.tempSwaps && draft.tempSwaps[exId]) {
        draft.tempSwaps[exId].progressionMethod = payload.methodId;
        if (payload.methodId === "myo_reps") {
          draft.tempSwaps[exId].restSec = 20;
        }
      } else {
        rawEx.progressionMethod = payload.methodId;
        if (payload.methodId === "myo_reps") {
          rawEx.restSec = 20;
        }
      }
      persist();
      renderTrainView();
      showToast(`Metodo cambiato in ${S.TRAINING_METHODS[payload.methodId].label}!`, "success");
      return true;
    }

    return false;
  }

  function openEditWeightStepModal(routine, draft, rawEx) {
    if (!rawEx) return;
    const effEx = getEffectiveExercise(rawEx, draft);
    const currStep = S.getExerciseWeightStep(effEx);
    const presets = S.WEIGHT_STEP_PRESETS || [0.5, 1, 2, 2.5, 5, 10];
    const isSwap = Boolean(effEx._isTempSwap);

    openModal({
      title: `⚖️ Incremento + / − · ${effEx.name}`,
      bodyHtml: `
        <p style="margin-top:0; font-size:0.86rem; color:var(--text-muted);">
          Scegli di quanti kg salgono/scendono i pulsanti <strong>+ / −</strong> su ogni serie di questo esercizio (usato anche dal motore <strong>GymCoach</strong>).
        </p>
        <div class="step-presets-grid">
          ${presets.map(st => `
            <button type="button" class="rest-preset-btn ${Math.abs(st - currStep) < 0.001 ? "active" : ""} js-step-preset" data-step="${st}">
              ±${formatDec(st)} kg
            </button>
          `).join("")}
        </div>
        <div class="form-group">
          <label class="form-label" for="mCustomStepVal">Oppure valore personalizzato (kg)</label>
          <input id="mCustomStepVal" class="input-field" type="text" inputmode="decimal" value="${esc(weightInputValue(currStep))}" placeholder="Es. 2,5" />
        </div>
        ${!isSwap ? `
          <label class="checkbox-inline" style="margin-bottom:0;">
            <input id="mSyncStepAllRoutines" type="checkbox" checked />
            <span style="font-size:0.82rem;">Aggiorna questo incremento su tutte le schede e nel catalogo</span>
          </label>
        ` : `<div style="font-size:0.78rem; color:#fde68a;">Nota: esercizio sostituito solo per oggi — puoi comunque sincronizzarlo sul catalogo salvando.</div>`}
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Salva Incremento",
          className: "btn-primary",
          onClick: () => {
            const val = S.parseNum(document.getElementById("mCustomStepVal").value);
            if (val <= 0 || val > 50) {
              showToast("Inserisci un incremento valido tra 0,25 e 50 kg", "danger");
              return true;
            }
            const clean = Math.round(val * 100) / 100;
            const syncAll = !isSwap && document.getElementById("mSyncStepAllRoutines") && document.getElementById("mSyncStepAllRoutines").checked;
            if (isSwap && draft && draft.tempSwaps && draft.tempSwaps[rawEx.id]) {
              draft.tempSwaps[rawEx.id].weightStep = clean;
              S.syncExerciseWeightStep(state, effEx, clean);
            } else if (syncAll) {
              S.syncExerciseWeightStep(state, rawEx, clean);
            } else {
              rawEx.weightStep = clean;
            }
            persist();
            renderTrainView();
            showToast(`Incremento ±${formatDec(clean)} kg salvato${syncAll ? " su tutte le schede" : ""}!`, "success");
          }
        }
      ]
    });

    const inp = document.getElementById("mCustomStepVal");
    const syncActive = () => {
      const v = S.parseNum(inp.value);
      document.querySelectorAll(".js-step-preset").forEach(btn => {
        btn.classList.toggle("active", Math.abs(S.parseNum(btn.dataset.step) - v) < 0.001);
      });
    };
    document.querySelectorAll(".js-step-preset").forEach(btn => {
      btn.addEventListener("click", () => {
        inp.value = weightInputValue(btn.dataset.step);
        syncActive();
      });
    });
    inp.addEventListener("input", syncActive);
  }

  function openEditMaxWeightModal(routine, draft, rawEx) {
    if (!rawEx) return;
    const effEx = getEffectiveExercise(rawEx, draft);
    const currMax = S.getExerciseMaxWeight(effEx);
    const isSwap = Boolean(effEx._isTempSwap);

    openModal({
      title: `🏋️ Peso massimo macchina · ${effEx.name}`,
      bodyHtml: `
        <p style="margin-top:0; font-size:0.86rem; color:var(--text-muted);">
          Imposta il carico massimo della macchina per <strong>${esc(effEx.name)}</strong>. Raggiunto il limite, <strong>GymCoach</strong> non propone aumenti oltre il massimo ma consiglia di passare a <strong>Ipertrofia</strong> (più ripetizioni, recupero adeguato) oppure un esercizio alternativo.
        </p>
        <div class="form-group">
          <label class="form-label" for="mMaxWeightVal">Peso massimo macchina (kg)</label>
          <input id="mMaxWeightVal" class="input-field" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${currMax > 0 ? esc(weightInputValue(currMax)) : ""}" placeholder="Vuoto = nessun limite" />
          <div style="font-size:0.74rem; color:var(--text-muted); margin-top:5px;">Lascia vuoto per nessun limite. Es. Lat Machine: 100 kg.</div>
        </div>
        ${!isSwap ? `
          <label class="checkbox-inline" style="margin-bottom:0;">
            <input id="mSyncMaxAll" type="checkbox" checked />
            <span style="font-size:0.82rem;">Aggiorna questo peso massimo su tutte le schede e nel catalogo</span>
          </label>
        ` : `<div style="font-size:0.78rem; color:#fde68a;">Nota: esercizio sostituito solo per oggi — il limite vale solo per la seduta di oggi.</div>`}
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Salva Peso Massimo",
          className: "btn-primary",
          onClick: () => {
            const parsed = parseMaxWeightInputValue(document.getElementById("mMaxWeightVal").value);
            if (!parsed.valid) {
              showToast("Inserisci un peso massimo valido (kg) oppure lascia vuoto", "danger");
              return true;
            }
            const clean = parsed.value;
            if (isSwap && draft && draft.tempSwaps && draft.tempSwaps[rawEx.id]) {
              draft.tempSwaps[rawEx.id].maxWeight = clean;
            } else {
              const syncAll = !isSwap && document.getElementById("mSyncMaxAll") && document.getElementById("mSyncMaxAll").checked;
              if (syncAll) {
                S.syncExerciseMaxWeight(state, rawEx, clean);
                rawEx.maxWeight = clean;
              } else {
                rawEx.maxWeight = clean;
              }
            }
            touchDraft(draft);
            persist();
            renderTrainView();
            showToast(clean > 0 ? `Peso massimo impostato a ${formatDec(clean)} kg` : "Limite peso massimo rimosso", "success");
          }
        }
      ]
    });
  }

  function restoreTempSwapExercise(draft, rawEx) {
    if (!draft || !rawEx || !draft.tempSwaps || !draft.tempSwaps[rawEx.id]) return false;
    delete draft.tempSwaps[rawEx.id];
    const lastInfo = getLastExerciseSummary(rawEx);
    const fallbackReps = S.extractTargetRepsDefault(rawEx.repsTarget);
    const arr = Array.isArray(draft.exercises[rawEx.id]) ? draft.exercises[rawEx.id] : [];
    let workIdx = 0;
    arr.forEach(s => {
      if (s.warmup) return;
      if (!s.done) {
        const prev = lastInfo && (lastInfo.sets[workIdx] || lastInfo.sets[lastInfo.sets.length - 1]);
        if (prev && prev.weight > 0) {
          s.weight = weightInputValue(prev.weight);
          s.reps = String(prev.reps);
        } else {
          s.weight = rawEx.defaultWeight > 0 ? weightInputValue(rawEx.defaultWeight) : "";
          s.reps = String(fallbackReps);
        }
      }
      workIdx++;
    });
    return true;
  }

  function prefillDraftSetsForExercise(draft, rawEx) {
    const nextEff = getEffectiveExercise(rawEx, draft);
    const lastInfo = getLastExerciseSummary(nextEff);
    const arr = (draft && draft.exercises && draft.exercises[rawEx.id]) || [];
    arr.forEach((s, idx) => {
      if (!s.done && !s.warmup) {
        const prev = lastInfo && (lastInfo.sets[idx] || lastInfo.sets[lastInfo.sets.length - 1]);
        if (prev && prev.weight > 0) {
          s.weight = weightInputValue(prev.weight);
          s.reps = String(prev.reps);
        } else {
          s.weight = nextEff.defaultWeight > 0 ? weightInputValue(nextEff.defaultWeight) : "";
        }
      }
    });
  }

  function buildSwapPayloadFromCatalog(cat, fallbackEx) {
    if (!cat) return null;
    return {
      catalogId: cat.id,
      name: cat.name,
      muscleGroup: cat.muscleGroup,
      restSec: cat.defaultRestSec || (fallbackEx && fallbackEx.restSec) || 90,
      weightStep: cat.weightStep != null ? cat.weightStep : null,
      maxWeight: S.getExerciseMaxWeight(cat),
      defaultWeight: 0
    };
  }

  function applyTempSwapExercise(routine, draft, rawEx, swapPayload) {
    if (!draft || !rawEx || !swapPayload) return false;
    if (!draft.tempSwaps || typeof draft.tempSwaps !== "object") draft.tempSwaps = {};
    draft.tempSwaps[rawEx.id] = swapPayload;
    prefillDraftSetsForExercise(draft, rawEx);
    touchDraft(draft);
    persist();
    renderTrainView();
    showToast(`Sostituito solo per oggi con: ${swapPayload.name}`, "success");
    return true;
  }

  /**
   * Modifica permanente della scheda direttamente dall'esercizio:
   * sostituisce l'esercizio nella scheda con la voce di catalogo scelta,
   * aggiornando parametri e precompilando le serie non ancora svolte.
   */
  function applyPermanentSwapExercise(routine, draft, rawEx, cat) {
    if (!routine || !draft || !rawEx || !cat) return false;
    if (draft.tempSwaps && draft.tempSwaps[rawEx.id]) delete draft.tempSwaps[rawEx.id];
    const catStep = S.parseNum(cat.weightStep);
    Object.assign(rawEx, {
      catalogId: cat.id,
      name: cat.name,
      muscleGroup: cat.muscleGroup || rawEx.muscleGroup || "Altro",
      restSec: Math.max(10, parseInt(cat.defaultRestSec, 10) || rawEx.restSec || 90),
      weightStep: catStep > 0 ? Math.round(catStep * 100) / 100 : null,
      maxWeight: S.getExerciseMaxWeight(cat),
      note: cat.note || ""
    });
    prefillDraftSetsForExercise(draft, rawEx);
    touchDraft(draft);
    persist();
    renderTrainView();
    if (currentTab === "manage") renderManageView();
    showToast(`Scheda aggiornata: ${rawEx.name}`, "success");
    return true;
  }

  function openAlternativeChoiceModal(routine, draft, rawEx, cat) {
    if (!routine || !rawEx || !cat) return;
    const effEx = getEffectiveExercise(rawEx, draft);
    const catMax = S.getExerciseMaxWeight(cat);
    openModal({
      title: `🔄 Alternativa: ${cat.name}`,
      bodyHtml: `
        <p style="margin-top:0; font-size:0.86rem; color:var(--text-muted);">
          Sostituisci <strong>${esc(effEx.name)}</strong> con <strong>${esc(cat.name)}</strong> (${esc(cat.muscleGroup || "")})${catMax > 0 ? ` · max ${formatDec(catMax)} kg` : ""}.
        </p>
        <p style="margin-bottom:0; font-size:0.82rem; color:var(--text-muted);">
          Puoi provarlo <strong>solo per oggi</strong> (la scheda resta com'è) oppure <strong>modificare la scheda in modo permanente</strong>.
        </p>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Solo oggi",
          className: "btn-secondary",
          onClick: () => {
            applyTempSwapExercise(routine, draft, rawEx, buildSwapPayloadFromCatalog(cat, rawEx));
          }
        },
        {
          label: "In scheda (permanente)",
          className: "btn-primary",
          onClick: () => {
            applyPermanentSwapExercise(routine, draft, rawEx, cat);
          }
        }
      ]
    });
  }

  function openTempSwapExerciseModal(routine, draft, rawEx) {
    if (!routine || !draft || !rawEx) return;
    const effEx = getEffectiveExercise(rawEx, draft);
    const targetMuscle = rawEx.muscleGroup || S.inferMuscleGroup(rawEx.name, rawEx.focus);
    const sameMuscle = state.catalog
      .filter(c => c.muscleGroup === targetMuscle && S.normalizeName(c.name) !== S.normalizeName(effEx.name))
      .sort((a, b) => a.name.localeCompare(b.name, "it"));
    const others = state.catalog
      .filter(c => c.muscleGroup !== targetMuscle && S.normalizeName(c.name) !== S.normalizeName(effEx.name))
      .sort((a, b) => a.name.localeCompare(b.name, "it"));
    let swapMode = "temp";

    const modeHintHtml = mode => mode === "perm"
      ? "Modifica <strong>permanente</strong> della scheda: da oggi in poi questo esercizio sarà sostituito nella scheda corrente (catalogo e storico restano invariati)."
      : "Sostituzione <strong>temporanea</strong>: la scheda originale resta intatta per la prossima volta, mentre nello storico salverai l'esercizio fatto davvero oggi.";

    const buildListHtml = query => {
      const q = S.normalizeName(query);
      const filterFn = c => !q || S.normalizeName(c.name).includes(q) || S.normalizeName(c.muscleGroup).includes(q);
      const sList = sameMuscle.filter(filterFn);
      const oList = others.filter(filterFn);
      let html = "";
      const renderBtn = c => {
        const cMax = S.getExerciseMaxWeight(c);
        return `
          <button type="button" class="btn btn-secondary btn-sm btn-block js-pick-swap" data-cat-id="${esc(c.id)}" style="justify-content:space-between; margin-bottom:5px; text-align:left;">
            <span>${esc(c.name)}</span>
            <span style="font-size:0.72rem; color:var(--text-muted);">${esc(c.muscleGroup)}${cMax > 0 ? ` · max ${formatDec(cMax)} kg` : ""}</span>
          </button>
        `;
      };
      if (sList.length) {
        html += `<div style="font-size:0.74rem; font-weight:800; color:var(--accent); margin:6px 0 4px;">Stesso gruppo (${esc(targetMuscle)})</div>`;
        html += sList.map(renderBtn).join("");
      }
      if (oList.length) {
        html += `<div style="font-size:0.74rem; font-weight:800; color:var(--text-muted); margin:10px 0 4px;">Altri esercizi dal catalogo</div>`;
        html += oList.slice(0, 20).map(renderBtn).join("");
      }
      return html || `<div style="font-size:0.8rem; color:var(--text-muted); padding:8px 0;">Nessuna corrispondenza: usa il campo libero sotto.</div>`;
    };

    const chooseCatalog = cat => {
      if (!cat) return;
      if (swapMode === "perm") {
        applyPermanentSwapExercise(routine, draft, rawEx, cat);
      } else {
        applyTempSwapExercise(routine, draft, rawEx, buildSwapPayloadFromCatalog(cat, rawEx));
      }
      closeModal();
    };

    const chooseCustom = () => {
      const customName = (document.getElementById("mSwapCustomName").value || "").trim();
      if (!customName) {
        showToast("Scrivi il nome dell'esercizio sostitutivo", "danger");
        return;
      }
      const match = state.catalog.find(c => S.normalizeName(c.name) === S.normalizeName(customName));
      if (swapMode === "perm") {
        let cat = match;
        if (!cat) {
          cat = {
            id: S.uid("cat"),
            name: customName,
            muscleGroup: targetMuscle,
            defaultRestSec: Math.max(10, parseInt(rawEx.restSec, 10) || 90),
            defaultStimulus: rawEx.stimulus || rawEx.focus || "Ipertrofia",
            maxWeight: null,
            note: ""
          };
          state.catalog.push(cat);
        }
        applyPermanentSwapExercise(routine, draft, rawEx, cat);
      } else {
        const payload = match
          ? buildSwapPayloadFromCatalog(match, rawEx)
          : {
              catalogId: null,
              name: customName,
              muscleGroup: targetMuscle,
              restSec: Math.max(10, parseInt(rawEx.restSec, 10) || 90),
              weightStep: null,
              maxWeight: null,
              defaultWeight: 0
            };
        applyTempSwapExercise(routine, draft, rawEx, payload);
      }
      closeModal();
    };

    openModal({
      title: `🔄 Sostituisci esercizio · ${rawEx.name}`,
      bodyHtml: `
        <div class="swap-mode-row" role="group" aria-label="Tipo di sostituzione">
          <button type="button" class="swap-mode-btn active js-swap-mode" data-mode="temp">Solo oggi</button>
          <button type="button" class="swap-mode-btn js-swap-mode" data-mode="perm">In scheda (permanente)</button>
        </div>
        <p id="mSwapModeHint" style="margin-top:0; font-size:0.82rem; color:var(--text-muted);">${modeHintHtml("temp")}</p>
        <div class="form-group" style="margin-bottom:8px;">
          <input id="mSwapSearch" class="input-field" type="search" placeholder="Cerca esercizio (es. Hack Squat, Manubri...)" />
        </div>
        <div id="mSwapList" style="max-height:220px; overflow-y:auto; margin-bottom:10px;">
          ${buildListHtml("")}
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="mSwapCustomName">Oppure scrivi un sostituto rapido</label>
          <div style="display:flex; gap:6px;">
            <input id="mSwapCustomName" class="input-field" type="text" placeholder="Es. Hack Squat / Trazioni" />
            <button type="button" id="btnSwapCustomApply" class="btn btn-primary btn-sm" style="flex-shrink:0;">Usa</button>
          </div>
        </div>
      `,
      buttons: effEx._isTempSwap
        ? [
            { label: "Chiudi", className: "btn-secondary" },
            {
              label: `Ripristina ${rawEx.name}`,
              className: "btn-danger",
              onClick: () => {
                restoreTempSwapExercise(draft, rawEx);
                persist();
                renderTrainView();
                showToast(`Ripristinato ${rawEx.name}`);
              }
            }
          ]
        : [{ label: "Annulla", className: "btn-secondary" }]
    });

    const listBox = document.getElementById("mSwapList");
    const searchIn = document.getElementById("mSwapSearch");
    const modeHint = document.getElementById("mSwapModeHint");
    document.querySelectorAll(".js-swap-mode").forEach(btn => {
      btn.addEventListener("click", () => {
        swapMode = btn.dataset.mode === "perm" ? "perm" : "temp";
        document.querySelectorAll(".js-swap-mode").forEach(b => b.classList.toggle("active", b === btn));
        if (modeHint) modeHint.innerHTML = modeHintHtml(swapMode);
      });
    });
    const bindPicks = () => {
      listBox.querySelectorAll(".js-pick-swap").forEach(btn => {
        btn.addEventListener("click", () => {
          const cat = state.catalog.find(c => c.id === btn.dataset.catId);
          chooseCatalog(cat);
        });
      });
    };
    bindPicks();

    searchIn.addEventListener("input", () => {
      listBox.innerHTML = buildListHtml(searchIn.value);
      bindPicks();
    });

    const customBtn = document.getElementById("btnSwapCustomApply");
    if (customBtn) {
      customBtn.addEventListener("click", chooseCustom);
    }
  }

  function openTrainingMethodsGuideModal() {
    const methods = Object.values(S.TRAINING_METHODS || {});
    openModal({
      title: "📘 Guida Metodi, Consolidamento & Recuperi",
      bodyHtml: `
        <p style="margin-top:0; font-size:0.84rem; color:var(--text-muted);">
          Il motore interno <strong>GymCoach</strong> combina i principali metodi della letteratura scientifica (Schoenfeld, Helms, Zourdos, Singer 2024, Pelland 2025/2026) con i tuoi dati reali.
        </p>
        ${methods.map(m => `
          <div class="method-guide-card">
            <div style="font-weight:800; color:var(--accent);">${esc(m.label)}</div>
            <div style="font-size:0.74rem; color:#86efac; margin-bottom:3px;">Ideale per: ${esc(m.bestFor)}</div>
            <div style="color:var(--text-muted);">${esc(m.summary)}</div>
          </div>
        `).join("")}
        <div class="method-guide-card">
          <div style="font-weight:800; color:#e9d5ff;">🛡️ Consolidamento &amp; Aumento Serie (3 → 4)</div>
          <div style="color:var(--text-muted);">
            I muscoli si adattano in settimane, i tendini in mesi. In modalità <strong>Bilanciato</strong>, se chiudi al limite o prima di un salto &gt;10% (es. 30→35 kg), GymCoach consiglia 1 seduta di consolidamento oppure il salto graduale solo su Serie 1 (1 click).<br/>
            L'aggiunta di una 4ª serie viene proposta solo quando chiudi bene tutte le serie per ≥2 sedute con basso calo (&le;15–20%), restando sotto le 8 serie/seduta/muscolo e dentro il MAV settimanale.
          </div>
        </div>
        <div class="method-guide-card" style="margin-bottom:0;">
          <div style="font-weight:800; color:#fde68a;">⏱️ Tempi di Recupero Evidence-Based</div>
          <div style="color:var(--text-muted);">
            • <strong>Forza compound</strong>: 2m 30s – 4m (massimo recupero SNC e fosfocreatina)<br/>
            • <strong>Ipertrofia compound</strong>: 2m – 2m 30s (protegge il volume load)<br/>
            • <strong>Isolamenti</strong>: 60 – 90s (Singer 2024: oltre 90s nessun extra vantaggio)<br/>
            • <strong>Myo-Reps</strong>: 15 – 20s tra mini-serie · <strong>Core</strong>: 45 – 75s
          </div>
        </div>
      `,
      buttons: [{ label: "Chiudi", className: "btn-primary" }]
    });
  }

  function formatOrmBadgeContent(orm, historicalPr) {
    if (orm <= 0) return "🏆 1RM: —";
    const prTag = historicalPr > 0 && orm > historicalPr
      ? ` <span class="pr-live-badge">PR!</span>`
      : "";
    return `🏆 1RM: ${formatDec(orm)} kg${prTag}`;
  }

  function isExerciseLocked(draft, exId) {
    return Boolean(draft && draft.locked && draft.locked[exId]);
  }

  function isExerciseSkipped(draft, exId) {
    return Boolean(draft && draft.skipped && draft.skipped[exId]);
  }

  // Saltato o bloccato: per il "Riprendi" l'esercizio è chiuso e non va riaperto.
  function isExerciseSettled(draft, exId) {
    return isExerciseLocked(draft, exId) || isExerciseSkipped(draft, exId);
  }

  function areAllRoutineExercisesSettled(routine, draft) {
    if (!routine || !Array.isArray(routine.exercises) || routine.exercises.length === 0) return false;
    let lockedCount = 0;
    for (const ex of routine.exercises) {
      if (isExerciseLocked(draft, ex.id)) {
        lockedCount++;
      } else if (!isExerciseSkipped(draft, ex.id)) {
        return false;
      }
    }
    return lockedCount > 0;
  }

  function lockExercisesAndRecalculate(routine, draft, exIds, silentToast) {
    if (!draft.locked || typeof draft.locked !== "object") draft.locked = {};
    if (!draft.pendingDefaultWeight || typeof draft.pendingDefaultWeight !== "object") draft.pendingDefaultWeight = {};
    const messages = [];
    exIds.forEach(exId => {
      draft.locked[exId] = true;
      if (draft.skipped) delete draft.skipped[exId];
      const rawEx = routine.exercises.find(e => e.id === exId);
      if (!rawEx) return;
      const effEx = getEffectiveExercise(rawEx, draft);
      const arr = Array.isArray(draft.exercises[exId]) ? draft.exercises[exId] : [];
      const doneWorking = arr.filter(s => s.done && !s.warmup);
      if (doneWorking.length > 0) {
        const advice = computeProgressionAdvice(effEx, { sets: doneWorking });
        if (advice && advice.suggestedWeight && advice.suggestedWeight > 0) {
          if (!effEx._isTempSwap) {
            draft.pendingDefaultWeight[exId] = advice.suggestedWeight;
          }
          messages.push(`${effEx.name}: ${formatDec(advice.suggestedWeight)} kg × ${advice.suggestedReps || ""}`);
        }
      }
    });
    const allSettled = areAllRoutineExercisesSettled(routine, draft);
    const stoppedClock = allSettled ? T.pauseSessionTimer() : false;
    persist();
    renderTrainView();
    if (stoppedClock) {
      showToast(`🏁 Ultimo esercizio bloccato! Timer seduta fermato a ${formatDuration(T.getSessionElapsedSec())}`, "success", 4000);
    } else if (!silentToast) {
      if (messages.length) {
        showToast(`🔒 Bloccato · Prossima: ${messages.join(" · ")}`, "success", 3400);
      } else {
        showToast("🔒 Dati esercizio bloccati");
      }
    }
  }

  function unlockExercises(draft, exIds) {
    if (!draft.locked || typeof draft.locked !== "object") draft.locked = {};
    exIds.forEach(exId => {
      delete draft.locked[exId];
      if (draft.pendingDefaultWeight) delete draft.pendingDefaultWeight[exId];
    });
    persist();
    renderTrainView();
    showToast("🔓 Esercizio sbloccato: correggi i dati e riblocca quando pronto");
  }

  function skipExercises(routine, draft, exIds) {
    if (!draft.skipped || typeof draft.skipped !== "object") draft.skipped = {};
    exIds.forEach(exId => {
      draft.skipped[exId] = true;
      if (draft.locked) delete draft.locked[exId];
      if (draft.pendingDefaultWeight) delete draft.pendingDefaultWeight[exId];
    });
    const allSettled = areAllRoutineExercisesSettled(routine, draft);
    const stoppedClock = allSettled ? T.pauseSessionTimer() : false;
    persist();
    renderTrainView();
    if (stoppedClock) {
      showToast(`🏁 Esercizio saltato · seduta conclusa, timer fermato a ${formatDuration(T.getSessionElapsedSec())}`, "success", 4000);
    } else {
      showToast(exIds.length > 1 ? "⏭️ Superserie saltata per questa seduta" : "⏭️ Esercizio saltato per questa seduta");
    }
  }

  function unskipExercises(draft, exIds) {
    if (!draft.skipped || typeof draft.skipped !== "object") return;
    exIds.forEach(exId => {
      delete draft.skipped[exId];
    });
    persist();
    renderTrainView();
    showToast(exIds.length > 1 ? "↩ Superserie ripristinata" : "↩ Esercizio ripristinato");
  }

  /* ==========================================================================
     CHIEDI AL COACH — risposte offline dai dati reali + domanda libera all'AI
     ========================================================================== */
  let askChat = [];
  let askExerciseId = null;
  let askBusy = false;

  function getAskRoutine() {
    if (!state || !Array.isArray(state.routines) || !state.routines.length) return null;
    return state.routines.find(r => r.id === state.activeRoutineId) || state.routines[0];
  }

  function buildAskContext(exId) {
    const routine = getAskRoutine();
    if (!routine || !Array.isArray(routine.exercises) || !routine.exercises.length) return null;
    const draft = getOrCreateDraft(routine);
    const rawEx = routine.exercises.find(e => e.id === exId) || routine.exercises[0];
    const ex = getEffectiveExercise(rawEx, draft);
    const sets = (draft.exercises && draft.exercises[rawEx.id]) || [];
    const lastInfo = getLastExerciseSummary(ex);
    const recent = getRecentExerciseHistory(ex, 5);
    const muscleGroup = ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus);
    const workingCount = sets.filter(s => !s.warmup).length;
    const advice = computeProgressionAdvice(ex, lastInfo, {
      recentHistory: recent,
      plannedSets: workingCount || ex.sets,
      sessionMuscleSets: getSessionMusclePlannedSets(routine, draft, muscleGroup)
    });

    let weekly = null;
    if (C && typeof C.computeWeeklyMuscleVolume === "function") {
      const map = C.computeWeeklyMuscleVolume(state.history || [], state.prefs.includeIndirectVolume !== false);
      const info = map[muscleGroup];
      if (info) weekly = { sets: info.total, landmarks: info.landmarks };
    }

    let monthly = null;
    if (C && typeof C.computeRollingMuscleVolume === "function") {
      const map = C.computeRollingMuscleVolume(state.history || [], state.prefs.includeIndirectVolume !== false, 28);
      const info = map[muscleGroup];
      if (info) {
        monthly = {
          sets: info.weeklyAvg,
          total: info.total,
          sessions: info.sessions,
          weeks: info.weeks,
          reliable: info.reliable,
          zone: info.zone,
          windowDays: info.windowDays,
          coverageDays: info.coverageDays,
          landmarks: info.landmarks
        };
      }
    }

    let method = null;
    if (advice && advice.methodId && S.TRAINING_METHODS[advice.methodId]) {
      method = S.TRAINING_METHODS[advice.methodId];
    } else if (ex.progressionMethod && S.TRAINING_METHODS[ex.progressionMethod]) {
      method = S.TRAINING_METHODS[ex.progressionMethod];
    }

    let alternatives = [];
    if (PT && typeof PT.getAlternativesForExercise === "function") {
      try {
        alternatives = PT.getAlternativesForExercise(ex, state.prefs.trainerProfile || null) || [];
      } catch { alternatives = []; }
    }

    const lastSession = (state.history || []).slice().sort((a, b) =>
      String(b.dateISO || "").localeCompare(String(a.dateISO || ""))
    )[0];
    let daysSinceLast = null;
    if (lastSession && lastSession.dateISO) {
      const iso = String(lastSession.dateISO).slice(0, 10);
      const dt = new Date(iso.length === 10 ? iso + "T12:00:00" : lastSession.dateISO);
      if (!Number.isNaN(dt.getTime())) {
        daysSinceLast = Math.max(0, Math.round((Date.now() - dt.getTime()) / 86400000));
      }
    }

    return {
      level: getExplanationLevel(),
      routineName: routine.name,
      ex,
      sets,
      lastInfo,
      recent,
      advice,
      weekly,
      monthly,
      method,
      alternatives,
      prefs: state.prefs,
      daysSinceLast
    };
  }

  function askNl2br(text) {
    return esc(String(text || "")).replace(/\n/g, "<br>");
  }

  function askAiAvailable() {
    if (!PT || typeof PT.loadAiConfig !== "function" || typeof PT.askAi !== "function") return false;
    try {
      const cfg = PT.loadAiConfig();
      return Boolean(cfg && cfg.apiKey);
    } catch {
      return false;
    }
  }

  function renderAskChat() {
    const log = document.getElementById("askChatLog");
    if (!log) return;
    if (!askChat.length) {
      log.innerHTML = `<div class="ask-empty">Scegli una domanda qui sotto oppure scrivine una tua. Le risposte offline usano solo i tuoi dati salvati sul telefono.</div>`;
    } else {
      log.innerHTML = askChat.map(m => `
        <div class="ask-msg ask-${m.role === "user" ? "user" : "coach"}">
          <div class="ask-msg-bubble">${askNl2br(m.text)}</div>
        </div>
      `).join("");
    }
    log.scrollTop = log.scrollHeight;
  }

  function askBodyHtml() {
    const routine = getAskRoutine();
    const exercises = (routine && Array.isArray(routine.exercises)) ? routine.exercises : [];
    const selectedId = askExerciseId || (exercises[0] && exercises[0].id) || "";
    const exOptions = exercises.map(e =>
      `<option value="${esc(e.id)}" ${e.id === selectedId ? "selected" : ""}>${esc(e.name)}</option>`
    ).join("");
    const canAi = askAiAvailable();
    const chips = ASK ? ASK.GROUPS.map(g => {
      const topics = ASK.getTopics().filter(t => t.group === g.id);
      if (!topics.length) return "";
      return `
        <div class="ask-group">
          <div class="ask-group-label">${esc(g.label)}</div>
          <div class="ask-chips">
            ${topics.map(t => `<button type="button" class="ask-chip js-ask-topic" data-topic="${esc(t.id)}">${esc(t.label)}</button>`).join("")}
          </div>
        </div>
      `;
    }).join("") : "";

    return `
      <div class="ask-wrap">
        <div class="ask-top">
          <div class="form-group" style="margin:0; flex:1;">
            <label for="askExerciseSelect" class="form-label" style="font-size:0.72rem;">Esercizio di riferimento</label>
            <select id="askExerciseSelect" class="select-field" style="min-height:36px; padding:6px 8px; font-size:0.8rem;">
              ${exOptions}
            </select>
          </div>
          <span class="ask-mode-badge ${canAi ? "on" : ""}">${canAi ? "🤖 AI disponibile" : "📴 Solo offline"}</span>
        </div>

        <div id="askChatLog" class="ask-log" aria-live="polite"></div>

        <div class="ask-input-row">
          <input id="askInput" class="input-field" type="text" autocomplete="off" placeholder="Scrivi la tua domanda..." aria-label="Domanda per il coach" />
          <button type="button" id="askSend" class="btn btn-secondary btn-sm">Cerca</button>
          ${canAi ? `<button type="button" id="askAiSend" class="btn btn-primary btn-sm">🤖 AI</button>` : ""}
        </div>

        <div class="ask-groups">${chips}</div>

        <div class="ask-privacy">
          ${canAi
            ? "Le domande libere con 🤖 AI inviano testo e riepilogo di scheda/storico al provider configurato. Le risposte pronte restano sempre offline. La chat non viene salvata nei backup."
            : "Tutto offline: nessun dato lascia il telefono. Per le domande libere con AI serve una chiave configurata nel Personal Trainer."}
        </div>
      </div>
    `;
  }

  function renderAskTopic(topicId) {
    const ctx = buildAskContext(askExerciseId);
    if (!ctx) return;
    const topic = ASK.getTopics().find(t => t.id === topicId);
    if (!topic) return;
    askChat.push({ role: "user", text: topic.label });
    askChat.push({ role: "assistant", text: ASK.answer(topicId, ctx) || "" });
    renderAskChat();
  }

  async function sendAsk(useAi, forcedText) {
    if (askBusy) return;
    const input = document.getElementById("askInput");
    const raw = forcedText != null ? forcedText : (input ? input.value : "");
    const q = String(raw || "").trim();
    if (!q) return;
    if (input) input.value = "";
    const ctx = buildAskContext(askExerciseId);
    if (!ctx) {
      showToast("Aggiungi prima un esercizio alla scheda attiva", "info");
      return;
    }

    askChat.push({ role: "user", text: q });

    if (!useAi) {
      const found = ASK.search(q, ctx);
      if (found) {
        askChat.push({ role: "assistant", text: found.text });
      } else {
        const sugg = ASK.suggestions(q, 4).map(s => `• ${s.label}`).join("\n");
        askChat.push({
          role: "assistant",
          text: `Non ho una risposta pronta per questa domanda offline. Prova una di queste:\n${sugg}${askAiAvailable() ? "\nOppure tocca 🤖 AI per una risposta libera." : ""}`
        });
      }
      renderAskChat();
      return;
    }

    askBusy = true;
    const pendingIdx = askChat.length;
    askChat.push({ role: "assistant", text: "⏳ Sto pensando..." });
    renderAskChat();
    const history = askChat.slice(0, Math.max(0, pendingIdx - 1)).filter(m => !m.pending).slice(-6);
    try {
      const answerText = await PT.askAi(q, ASK.buildAiContext(ctx), history);
      askChat[pendingIdx].text = answerText;
    } catch (err) {
      const offline = ASK.search(q, ctx);
      const msg = (err && err.message) ? err.message : "Errore di connessione.";
      askChat[pendingIdx].text = `${msg}\n\n${offline ? "Nel frattempo, la risposta offline più vicina:\n" + offline.text : "Riprova o scegli una domanda pronta."}`;
    } finally {
      askBusy = false;
      renderAskChat();
    }
  }

  function openAskCoachModal(initialExId) {
    if (!ASK) {
      showToast("Modulo domande non disponibile", "danger");
      return;
    }
    const routine = getAskRoutine();
    if (!routine || !Array.isArray(routine.exercises) || !routine.exercises.length) {
      showToast("Aggiungi prima un esercizio alla scheda attiva", "info");
      return;
    }
    askChat = [];
    askBusy = false;
    let preferredId = initialExId;
    if (!preferredId) {
      try {
        const draft = getOrCreateDraft(routine);
        const target = findNextPendingTrainTarget(routine, draft);
        if (target && target.type === "single") {
          preferredId = target.collapseKey;
        } else if (target && target.type === "superset") {
          const first = routine.exercises.find(e => e.supersetGroupId === target.collapseKey);
          if (first) preferredId = first.id;
        }
      } catch { /* si parte dal primo esercizio */ }
    }
    askExerciseId = (preferredId && routine.exercises.some(e => e.id === preferredId))
      ? preferredId
      : routine.exercises[0].id;

    openModal({
      title: "❓ Chiedi al coach",
      bodyHtml: askBodyHtml(),
      buttons: [{ label: "Chiudi", className: "btn-secondary" }]
    });
    renderAskChat();

    const body = document.getElementById("modalBody");
    const sel = document.getElementById("askExerciseSelect");
    if (sel) {
      sel.addEventListener("change", e => {
        askExerciseId = e.target.value;
        askChat = [];
        renderAskChat();
      });
    }
    body.querySelectorAll(".js-ask-topic").forEach(btn => {
      btn.addEventListener("click", () => renderAskTopic(btn.dataset.topic));
    });
    const input = document.getElementById("askInput");
    const sendBtn = document.getElementById("askSend");
    if (sendBtn) sendBtn.addEventListener("click", () => sendAsk(false));
    const aiBtn = document.getElementById("askAiSend");
    if (aiBtn) aiBtn.addEventListener("click", () => sendAsk(true));
    if (input) {
      input.addEventListener("keydown", e => {
        if (e.key === "Enter") {
          e.preventDefault();
          sendAsk(false);
        }
      });
    }
  }

  function openQuickNoteModal(ex) {
    if (!ex) return;
    openModal({
      title: `📝 Nota · ${ex.name}`,
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="mQuickExNote">Nota fissa esercizio (es. altezza sedile, presa, focus tecnico)</label>
          <textarea id="mQuickExNote" class="textarea-field" placeholder="Es. Sedile posizione 4, fermo 1s in basso...">${esc(ex.note || "")}</textarea>
        </div>
        ${ex.catalogId ? `
          <label class="checkbox-inline" style="margin-bottom:0;">
            <input id="mQuickNoteCatalog" type="checkbox" checked />
            <span style="font-size:0.82rem;">Salva nota predefinita anche nel catalogo esercizi</span>
          </label>
        ` : ""}
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Salva Nota",
          className: "btn-primary",
          onClick: () => {
            const nextNote = document.getElementById("mQuickExNote").value.trim();
            ex.note = nextNote;
            const syncCat = document.getElementById("mQuickNoteCatalog");
            if (syncCat && syncCat.checked && ex.catalogId) {
              const cat = state.catalog.find(c => c.id === ex.catalogId);
              if (cat) cat.note = nextNote;
            }
            persist();
            renderTrainView();
            showToast(nextNote ? "Nota salvata!" : "Nota rimossa", "success");
          }
        }
      ]
    });
  }

  function openEditRestModal(routine, exList, displayName, draft) {
    const primaryRaw = exList[0];
    if (!primaryRaw) return;
    const primary = getEffectiveExercise(primaryRaw, draft);
    const currentSec = Math.max(10, parseInt(primary.restSec, 10) || 90);
    const recSec = S.estimateRecommendedRestSec(primary, primary.focus || primary.stimulus, exList.length > 1, primary.progressionMethod);
    const presets = [45, 60, 75, 90, 120, 150, 180, 240];
    const applyRestSec = sec => {
      exList.forEach(ex => {
        if (draft && draft.tempSwaps && draft.tempSwaps[ex.id]) {
          draft.tempSwaps[ex.id].restSec = sec;
        } else {
          ex.restSec = sec;
        }
      });
    };

    openModal({
      title: "⏱️ Regola Recupero",
      bodyHtml: `
        <p style="margin-top:0; font-size:0.86rem; color:var(--text-muted);">
          Imposta il tempo di recupero per <strong>${esc(displayName || primary.name)}</strong>:
        </p>
        <div class="rest-presets-grid">
          ${presets.map(sec => `
            <button type="button" class="rest-preset-btn ${sec === currentSec ? "active" : ""} js-rest-preset" data-sec="${sec}">
              ${formatRestBadge(sec)}
            </button>
          `).join("")}
        </div>
        <div style="margin-bottom:10px;">
          <button type="button" id="btnUseRecommendedRest" class="btn-rest-pill" style="width:100%; justify-content:center; min-height:36px;">
            ✨ Consigliato (${esc(exList.length > 1 ? "Superserie" : (primary.focus || "Ipertrofia"))} · ${esc(primary.muscleGroup || "Generico")}): <strong>${formatRestBadge(recSec)}</strong>
          </button>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="mQuickRestSec">Durata personalizzata (secondi)</label>
          ${renderWeightStepperHtml({
            inputId: "mQuickRestSec",
            inputClass: "",
            value: currentSec,
            placeholder: "90",
            stepDelta: 15,
            isInt: true,
            ariaLabel: "Secondi di recupero"
          })}
        </div>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Salva",
          className: "btn-secondary",
          onClick: () => {
            const sec = Math.max(10, Math.round(S.parseNum(document.getElementById("mQuickRestSec").value)) || 90);
            applyRestSec(sec);
            persist();
            renderTrainView();
            showToast(`Recupero impostato a ${formatRestBadge(sec)}`, "success");
          }
        },
        {
          label: "Salva e Avvia",
          className: "btn-primary",
          onClick: () => {
            const sec = Math.max(10, Math.round(S.parseNum(document.getElementById("mQuickRestSec").value)) || 90);
            applyRestSec(sec);
            persist();
            renderTrainView();
            T.startRestTimer(sec, displayName || primary.name);
            showToast(`Recupero ${formatRestBadge(sec)} avviato`, "success");
          }
        }
      ]
    });

    const secIn = document.getElementById("mQuickRestSec");
    const syncPresetActive = () => {
      const val = Math.round(S.parseNum(secIn.value));
      document.querySelectorAll(".js-rest-preset").forEach(btn => {
        btn.classList.toggle("active", parseInt(btn.dataset.sec, 10) === val);
      });
    };
    document.querySelectorAll(".js-rest-preset").forEach(btn => {
      btn.addEventListener("click", () => {
        secIn.value = btn.dataset.sec;
        syncPresetActive();
      });
    });
    const recBtn = document.getElementById("btnUseRecommendedRest");
    if (recBtn) {
      recBtn.addEventListener("click", () => {
        secIn.value = String(recSec);
        syncPresetActive();
      });
    }
    document.getElementById("modalBody").querySelectorAll(".js-w-step").forEach(btn => {
      btn.addEventListener("click", () => {
        const delta = parseInt(btn.dataset.delta, 10) || 15;
        const next = Math.max(10, Math.round(S.parseNum(secIn.value) + delta));
        secIn.value = String(next);
        syncPresetActive();
      });
    });
    secIn.addEventListener("input", syncPresetActive);
  }

  function openFixLastExerciseModal(routine, draft, ex) {
    const lastInfo = getLastExerciseSummary(ex);
    if (!lastInfo || !lastInfo.sessionId) {
      showToast("Nessuna seduta precedente trovata per questo esercizio", "danger");
      return;
    }
    const sess = state.history.find(s => s.id === lastInfo.sessionId);
    if (!sess) return;
    const histEx = (sess.exercises || []).find(e => matchesExercise(e, ex) && e.sets && e.sets.length > 0);
    if (!histEx) return;

    openModal({
      title: `✏️ Correggi Ultima · ${ex.name}`,
      bodyHtml: `
        <p style="margin-top:0; font-size:0.84rem; color:var(--text-muted);">
          Seduta del <strong>${formatDateIT(sess.dateISO)}</strong> (${esc(sess.routineName)}). Correggi eventuali errori: il consiglio e i pesi verranno rielaborati subito.
        </p>
        <div class="edit-sess-ex-box">
          <div style="display:grid; grid-template-columns:24px 1fr 1fr 64px; gap:6px; font-size:0.7rem; color:var(--text-dim); font-weight:800; text-align:center;">
            <div>#</div><div>Kg</div><div>Reps</div><div>RIR</div>
          </div>
          ${histEx.sets.map((s, sIdx) => `
            <div class="edit-sess-set-row">
              <span style="font-size:0.78rem; color:var(--text-muted); font-weight:800;">${s.warmup ? "W" : "#" + (sIdx + 1)}</span>
              <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
                class="set-input js-fl-w" data-set="${sIdx}" value="${esc(weightInputValue(s.weight))}" aria-label="Kg serie ${sIdx + 1}" />
              <input type="number" step="1" min="0" inputmode="numeric"
                class="set-input js-fl-r" data-set="${sIdx}" value="${esc(s.reps)}" aria-label="Reps serie ${sIdx + 1}" />
              <select class="set-select js-fl-rir" data-set="${sIdx}" aria-label="RIR serie ${sIdx + 1}">
                ${S.RIR_OPTIONS.map(opt => `<option value="${esc(opt)}" ${(s.rir || "-") === opt ? "selected" : ""}>${esc(opt)}</option>`).join("")}
              </select>
            </div>
          `).join("")}
        </div>
        <label class="checkbox-inline" style="margin-bottom:0;">
          <input id="mFixApplyToday" type="checkbox" checked />
          <span style="font-size:0.82rem;">Aggiorna anche le serie non ancora spuntate di oggi col nuovo carico rielaborato</span>
        </label>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Salva e Rielabora",
          className: "btn-success",
          onClick: () => {
            document.querySelectorAll(".js-fl-w").forEach(inp => {
              const i = parseInt(inp.dataset.set, 10);
              histEx.sets[i].weight = S.parseNum(inp.value);
            });
            document.querySelectorAll(".js-fl-r").forEach(inp => {
              const i = parseInt(inp.dataset.set, 10);
              histEx.sets[i].reps = Math.max(0, Math.round(S.parseNum(inp.value)));
            });
            document.querySelectorAll(".js-fl-rir").forEach(sel => {
              const i = parseInt(sel.dataset.set, 10);
              histEx.sets[i].rir = S.RIR_OPTIONS.includes(sel.value) ? sel.value : "-";
            });

            let totalVolume = 0;
            let best1RM = 0;
            let totalSets = 0;
            (sess.exercises || []).forEach(he => {
              (he.sets || []).forEach(stSet => {
                const orm = stSet.warmup ? 0 : S.calcEpley1RM(stSet.weight, stSet.reps);
                stSet.orm = orm;
                if (!stSet.warmup) {
                  totalVolume += stSet.weight * stSet.reps;
                  if (orm > best1RM) best1RM = orm;
                  totalSets++;
                }
              });
            });
            sess.totalVolume = Math.round(totalVolume);
            sess.best1RM = best1RM;
            sess.totalSets = totalSets;

            const refreshed = getLastExerciseSummary(ex);
            const newAdvice = computeProgressionAdvice(ex, refreshed);
            const applyToday = document.getElementById("mFixApplyToday") && document.getElementById("mFixApplyToday").checked;
            if (newAdvice && ((newAdvice.suggestedWeight && newAdvice.suggestedWeight > 0) || (Array.isArray(newAdvice.suggestedSets) && newAdvice.suggestedSets.length > 0))) {
              if (!ex._isTempSwap && newAdvice.suggestedWeight && newAdvice.suggestedWeight > 0) {
                ex.defaultWeight = newAdvice.suggestedWeight;
              }
              if (applyToday && draft && Array.isArray(draft.exercises[ex.id]) && !isExerciseLocked(draft, ex.id)) {
                let workIdx = 0;
                draft.exercises[ex.id].forEach(s => {
                  if (s.warmup) return;
                  if (!s.done) {
                    const spec = Array.isArray(newAdvice.suggestedSets) && newAdvice.suggestedSets.length > 0
                      ? (newAdvice.suggestedSets[workIdx] || newAdvice.suggestedSets[newAdvice.suggestedSets.length - 1])
                      : null;
                    if (spec) {
                      if (spec.weight != null && spec.weight !== "") s.weight = weightInputValue(spec.weight);
                      if (spec.reps != null && spec.reps !== "") s.reps = String(spec.reps);
                    } else if (newAdvice.suggestedWeight && newAdvice.suggestedWeight > 0) {
                      s.weight = weightInputValue(newAdvice.suggestedWeight);
                      if (newAdvice.suggestedReps) s.reps = String(newAdvice.suggestedReps);
                    }
                  }
                  workIdx++;
                });
              }
            }

            persist();
            renderTrainView();
            showToast(newAdvice ? `Rielaborato: ${newAdvice.title}` : "Ultima seduta aggiornata!", "success", 3200);
          }
        }
      ]
    });
  }

  function getExplanationLevel() {
    const raw = state && state.prefs ? state.prefs.explanationLevel : "intermediate";
    return raw === "simple" || raw === "advanced" ? raw : "intermediate";
  }

  function renderCoachActionsHtml(exId, actions, reasoning, isLocked) {
    const acts = Array.isArray(actions) ? actions : [];
    const trace = Array.isArray(reasoning) ? reasoning : [];
    if (!acts.length && !trace.length) return "";
    const btnsHtml = acts.map(act => {
      const encoded = esc(JSON.stringify(act));
      const rawLabel = String(act.label || "");
      const hasLeadingIcon = /^[⚡➕⏱️🔋🛡️📈📉🎯🔄🏁🏋️✏️⚠️]/.test(rawLabel);
      const displayLabel = hasLeadingIcon ? rawLabel : `⚡ ${rawLabel}`;
      return `
        <button type="button" class="btn-coach-act ${act.primary ? "primary" : ""} js-coach-action"
          data-ex-id="${esc(exId)}"
          data-action="${encoded}"
          ${isLocked ? "disabled" : ""}>
          ${esc(displayLabel)}
        </button>
      `;
    }).join("");
    const level = getExplanationLevel();
    const stepText = step => {
      if (!step) return "";
      if (level === "simple") return step.simple || step.detail || "";
      if (level === "advanced") return step.advanced || step.detail || "";
      return step.detail || "";
    };
    const traceToggleHtml = trace.length
      ? `<button type="button" class="ex-reasoning-toggle js-toggle-reasoning" aria-expanded="false"><span>🧠 Spiegazione</span><span class="ex-reasoning-chevron">▾</span></button>`
      : "";
    const tracePanelHtml = trace.length
      ? `<div class="ex-reasoning-panel" data-level="${esc(level)}">
          ${trace.map(step => `<div class="ex-reasoning-item">${esc(step.icon || "•")} <strong>${esc(step.label)}:</strong> ${esc(stepText(step))}</div>`).join("")}
        </div>`
      : "";
    return `
      <div class="ex-advice-actions-row">
        ${btnsHtml}
        ${traceToggleHtml}
      </div>
      ${tracePanelHtml}
    `;
  }

  function renderSetupAdviceHtml(ex, lastInfo, isLocked, ctxOpts, draftSets) {
    const advice = computeProgressionAdvice(ex, lastInfo, ctxOpts);
    const deload = advice ? advice.deload : detectDeloadNeed(ex);
    const arr = Array.isArray(draftSets) ? draftSets : [];
    const allActs = advice && Array.isArray(advice.actions) ? advice.actions : [];
    const applyTypes = ["apply_sets", "apply_uniform", "apply_deload"];
    const pendingActs = allActs.filter(a => coachActionChangesPendingSets(a, arr));
    const hasApply = allActs.some(a => applyTypes.includes(a.type));
    const showApplied = hasApply && !pendingActs.some(a => applyTypes.includes(a.type));
    let adviceHtml = "";
    if (advice) {
      const methodPill = advice.methodLabel
        ? `<button type="button" class="ex-advice-method-pill js-open-methods-guide" title="Apri Guida Metodi di Allenamento">📘 ${esc(advice.methodLabel)}</button>`
        : "";
      adviceHtml = `
        <div class="ex-advice-box advice-${esc(advice.action)}">
          <div class="ex-advice-top">
            <div class="ex-advice-main">
              <div class="ex-advice-head">
                <span class="ex-advice-cat">${esc(advice.categoryLabel)}</span>
                ${methodPill}
                <span>${esc(advice.title)}</span>
              </div>
              <div class="ex-advice-reason">${esc(advice.reason)}</div>
              ${advice.diagnosticTip ? `<div class="ex-advice-tip">${esc(advice.diagnosticTip)}</div>` : ""}
              ${showApplied ? `<div class="ex-advice-applied">✓ Piano applicato · modifica un valore per rivedere il pulsante</div>` : ""}
            </div>
          </div>
          ${renderCoachActionsHtml(ex.id, pendingActs, advice.reasoning, isLocked)}
          ${renderCoachAlternativesHtml(ex, advice)}
        </div>
      `;
    }
    let deloadHtml = "";
    if (deload && !(advice && advice.isDeload)) {
      const deloadPayload = { weight: deload.deloadWeight, reps: deload.targetReps, reduceSets: Boolean(deload.reduceSets) };
      const deloadPending = coachActionChangesPendingSets({ type: "apply_deload", payload: deloadPayload }, arr);
      if (deloadPending) {
        const deloadAct = esc(JSON.stringify({
          type: "apply_deload",
          label: "Scarica",
          payload: deloadPayload
        }));
        deloadHtml = `
          <div class="ex-deload-box">
            <div class="ex-advice-main">
              <div class="ex-advice-head">🔋 Consiglio Scarico (Deload) → ${formatDec(deload.deloadWeight)} kg</div>
              <div class="ex-advice-reason">${esc(deload.reason)}</div>
            </div>
            <button type="button" class="btn-apply-advice js-coach-action"
              data-ex-id="${esc(ex.id)}"
              data-action="${deloadAct}"
              ${isLocked ? "disabled" : ""}>
              Scarica
            </button>
          </div>
        `;
      }
    }
    return adviceHtml + deloadHtml;
  }

  /**
   * Unico spazio consigli della card: prima della prima serie mostra il setup
   * basato sull'ultima seduta, poi passa alla stima parziale live fino al
   * completamento. Evita due box sovrapposti o contraddittori.
   */
  function renderAdviceAreaHtml(ex, draftSets, prefixLabel, isLocked, lockTargets, ctxOpts) {
    const arr = Array.isArray(draftSets) ? draftSets : [];
    const done = arr.filter(s => s.done && !s.warmup);
    if (done.length) {
      return renderLiveExerciseAdviceHtml(ex, arr, prefixLabel, isLocked, lockTargets);
    }
    const lastInfo = getLastExerciseSummary(ex);
    if (!lastInfo || !lastInfo.bestSet) return "";
    return renderSetupAdviceHtml(ex, lastInfo, isLocked, ctxOpts, arr);
  }

  function renderLastSummaryHtml(ex, isLocked, ctxOpts) {
    const lastInfo = getLastExerciseSummary(ex);
    if (lastInfo && lastInfo.bestSet) {
      const b = lastInfo.bestSet;
      const showRirPill = state && state.prefs && state.prefs.useRirInAdvice !== false;
      const rirTag = (showRirPill && b.rir && b.rir !== "-") ? `<span class="ex-last-pill">RIR ${esc(b.rir)}</span>` : "";
      const ormTag = b.orm > 0 ? `<span class="ex-last-pill" style="color:#fbbf24;">1RM ${formatDec(b.orm)} kg</span>` : "";
      return `
        <div class="ex-last-row">
          <strong>Ultimo (${formatShortDateIT(lastInfo.dateISO)}):</strong>
          <span class="ex-last-pill">${b.weight > 0 ? `${formatDec(b.weight)} kg × ${b.reps}` : `${b.reps} rip.`}</span>
          ${rirTag}
          ${ormTag}
          <button type="button" class="btn-fix-last js-fix-last-ex" data-ex-id="${esc(ex.id)}" title="Correggi peso o ripetizioni della seduta precedente">✏️ Correggi</button>
        </div>
      `;
    }
    const defTxt = ex.defaultWeight > 0 ? `${formatDec(ex.defaultWeight)} kg` : "Da calibrare";
    return `
      <div class="ex-last-row">
        <strong>Ultimo:</strong> <span>Prima seduta (base: ${defTxt})</span>
      </div>
    `;
  }

  function coachActionChangesPendingSets(action, draftSets) {
    if (!action || !Array.isArray(draftSets)) return true;
    const working = draftSets.filter(s => !s.warmup);
    const pending = working.filter(s => !s.done);
    if (!pending.length) return false;
    const payload = action.payload || {};
    if (action.type === "apply_uniform" || action.type === "apply_deload") {
      const sameW = payload.weight == null || payload.weight === "" ||
        pending.every(s => Math.abs(S.parseNum(s.weight) - S.parseNum(payload.weight)) < 0.001);
      const sameR = payload.reps == null || payload.reps === "" ||
        pending.every(s => Math.round(S.parseNum(s.reps)) === Math.round(S.parseNum(payload.reps)));
      return !(sameW && sameR);
    }
    if (action.type === "apply_sets" && Array.isArray(payload.sets) && payload.sets.length) {
      let wPos = 0;
      let changed = false;
      working.forEach(s => {
        const spec = payload.sets[wPos] || payload.sets[payload.sets.length - 1];
        wPos++;
        if (s.done || !spec) return;
        const sameW = spec.weight == null || spec.weight === "" ||
          Math.abs(S.parseNum(s.weight) - S.parseNum(spec.weight)) < 0.001;
        const sameR = spec.reps == null || spec.reps === "" ||
          Math.round(S.parseNum(s.reps)) === Math.round(S.parseNum(spec.reps));
        if (!(sameW && sameR)) changed = true;
      });
      return changed;
    }
    return true;
  }

  function isLockTargetsAllDone(draft, lockIds) {
    const ids = String(lockIds || "").split(",").map(id => id.trim()).filter(Boolean);
    if (!ids.length) return false;
    return ids.every(id => {
      const arr = (draft && draft.exercises && draft.exercises[id]) || [];
      const working = arr.filter(s => !s.warmup);
      return working.length > 0 && working.every(s => s.done);
    });
  }

  function renderLockPromptHtml(lockIds) {
    return `
      <div class="ex-lock-prompt">
        <span>Hai finito le serie: vuoi bloccare i dati?</span>
        <button type="button" class="btn-apply-advice js-lock-and-sync" data-lock-ids="${esc(lockIds)}">🔒 Blocca dati</button>
      </div>
    `;
  }

  function renderLockPromptSlotHtml(draft, lockIds, isLocked) {
    const show = !isLocked && isLockTargetsAllDone(draft, lockIds);
    return `<div class="js-lock-prompt-slot" data-lock-ids="${esc(lockIds)}">${show ? renderLockPromptHtml(lockIds) : ""}</div>`;
  }

  function renderLiveExerciseAdviceHtml(ex, draftSets, prefixLabel, isLocked, lockTargets) {
    const arr = Array.isArray(draftSets) ? draftSets : [];
    const workingTotal = arr.filter(s => !s.warmup).length;
    const doneSets = arr.filter(s => s.done && !s.warmup);
    if (!doneSets.length) return "";
    const pendingSets = arr
      .filter(s => !s.warmup && !s.done)
      .map(s => ({ weight: S.parseNum(s.weight), reps: Math.round(S.parseNum(s.reps)) }));
    const advice = computeProgressionAdvice(ex, { sets: doneSets }, { isLiveEstimate: true, plannedSets: workingTotal, pendingSets });
    if (!advice) return "";
    const allDone = workingTotal > 0 && doneSets.length >= workingTotal;
    const prefix = prefixLabel ? `${esc(prefixLabel)} · ` : "";
    const tagText = allDone
      ? `✓ ${prefix}Esercizio completato · Prossima seduta (${esc(advice.methodLabel || "")})`
      : `${prefix}Stima parziale (${doneSets.length}/${workingTotal} serie)`;
    const remainingWorking = workingTotal - doneSets.length;
    const rawActs = Array.isArray(advice.actions) ? advice.actions : [];
    const liveQuickActs = [];
    if (remainingWorking > 0) {
      rawActs.forEach(a => {
        if (a.type === "apply_sets" || a.type === "apply_uniform") {
          if (!coachActionChangesPendingSets(a, arr)) return;
          liveQuickActs.push(Object.assign({}, a, {
            primary: true,
            label: remainingWorking === 1 ? "Applica alla serie rimasta" : `Applica alle ${remainingWorking} serie rimaste`
          }));
        } else if (a.type === "adjust_rest" || a.type === "add_set" || a.type === "switch_method" || a.type === "switch_stimulus" || a.type === "pick_alternative") {
          liveQuickActs.push(a);
        }
      });
    } else {
      rawActs.forEach(a => {
        if (a.type === "adjust_rest" || a.type === "add_set" || a.type === "switch_method" || a.type === "switch_stimulus" || a.type === "pick_alternative") {
          liveQuickActs.push(a);
        }
      });
    }
    const completedBannerHtml = allDone ? `
      <div class="ex-completed-banner">
        <span class="ex-completed-banner-ico">✓</span>
        <div style="min-width:0;">
          <div style="font-weight:900; font-size:0.86rem; line-height:1.15;">${prefix ? esc(prefixLabel) + " · " : ""}Esercizio completato!</div>
          <div style="font-size:0.73rem; color:#bbf7d0; opacity:0.92;">Prossima seduta (${esc(advice.methodLabel || "Auto")})</div>
        </div>
      </div>
    ` : "";
    return `
      ${completedBannerHtml}
      <div class="ex-live-advice advice-${esc(advice.action)}${allDone ? " completed" : ""}">
        ${!allDone ? `<div class="ex-live-advice-tag">${tagText}</div>` : ""}
        <div style="font-weight:800;">${esc(advice.title)}</div>
        <div class="ex-advice-reason">${esc(advice.reason)}</div>
        ${advice.diagnosticTip ? `<div class="ex-advice-tip">${esc(advice.diagnosticTip)}</div>` : ""}
        ${renderCoachActionsHtml(ex.id, liveQuickActs, advice.reasoning, isLocked)}
        ${renderCoachAlternativesHtml(ex, advice)}
      </div>
    `;
  }

  function renderExerciseDeltaBadge(ex, draftSets) {
    const lastInfo = getLastExerciseSummary(ex);
    if (!lastInfo || !lastInfo.bestSet || lastInfo.bestSet.weight <= 0) return "";
    const working = (draftSets || []).filter(s => !s.warmup && S.parseNum(s.weight) > 0);
    if (!working.length) return "";
    const currTopW = Math.max(...working.map(s => S.parseNum(s.weight)));
    const diff = Math.round((currTopW - lastInfo.bestSet.weight) * 100) / 100;
    if (Math.abs(diff) < 0.05) {
      return `<span class="badge badge-delta-eq">= ultimo</span>`;
    }
    if (diff > 0) {
      return `<span class="badge badge-delta-up">+${formatDec(diff)} kg vs ultimo</span>`;
    }
    return `<span class="badge badge-delta-down">−${formatDec(Math.abs(diff))} kg vs ultimo</span>`;
  }

  function updateLiveExerciseAdviceDOM(routine, draft, exId) {
    const listEl = document.getElementById("trainExercisesList");
    if (!listEl || !routine || !draft) return;
    const rawEx = routine.exercises.find(e => e.id === exId);
    if (!rawEx) return;
    const ex = getEffectiveExercise(rawEx, draft);
    const box = listEl.querySelector(`.js-live-ex-advice[data-ex-id="${exId}"]`);
    if (!box) return;
    const prefix = box.dataset.prefix || "";
    const lockTargets = box.dataset.lockTargets || ex.id;
    const isLocked = lockTargets.split(",").every(id => isExerciseLocked(draft, id));
    const setsArr = draft.exercises[exId] || [];
    const workingTotal = setsArr.filter(s => !s.warmup).length;
    const sessMuscleSets = getSessionMusclePlannedSets(
      routine,
      draft,
      ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus)
    );
    const ctxOpts = {
      sessionMuscleSets: sessMuscleSets,
      plannedSets: workingTotal || ex.sets,
      isSuperset: box.dataset.superset === "1"
    };
    box.innerHTML = renderAdviceAreaHtml(ex, setsArr, prefix, isLocked, lockTargets, ctxOpts);
    const card = typeof box.closest === "function" ? box.closest(".card") : null;
    const slot = card ? card.querySelector(".js-lock-prompt-slot") : null;
    if (slot) {
      const lockIds = slot.dataset.lockIds || lockTargets;
      const allLocked = String(lockIds || "").split(",").filter(Boolean)
        .every(id => isExerciseLocked(draft, id));
      slot.innerHTML = (!allLocked && isLockTargetsAllDone(draft, lockIds))
        ? renderLockPromptHtml(lockIds)
        : "";
    }
  }

  /* ==========================================================================
     MODIFICA PESO/REPETIZIONI CON PRESSIONE PROLUNGATA (1,5s)
     ========================================================================== */
  function bindHoldToEditInput(inp) {
    if (!inp || inp.dataset.holdBound === "1") return;
    if (inp.disabled) return;
    if (!isHoldToEditEnabled()) {
      inp.readOnly = false;
      inp.classList.remove("hold-locked", "hold-unlocked", "is-holding");
      return;
    }
    inp.dataset.holdBound = "1";

    const stepper = typeof inp.closest === "function" ? inp.closest(".weight-stepper") : null;
    inp.readOnly = true;
    inp.classList.add("hold-locked");
    inp.classList.remove("hold-unlocked", "is-holding");
    if (!inp.hasAttribute("title")) inp.title = "Tieni premuto 1,5 secondi per modificare";

    let pointerTimer = null;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let moved = false;
    let scrolling = false;
    let unlockedByHold = false;
    let keyTimer = null;

    const setHolding = on => {
      inp.classList.toggle("is-holding", on);
      if (stepper) stepper.classList.toggle("is-holding", on);
    };

    const clearPointerHold = () => {
      if (pointerTimer) {
        clearTimeout(pointerTimer);
        pointerTimer = null;
      }
      setHolding(false);
    };

    const showHoldHint = () => {
      const now = Date.now();
      if (now - lastHoldEditHintAt < 2200) return;
      lastHoldEditHintAt = now;
      showToast("Tieni premuto 1,5 secondi sul valore per modificarlo", "info", 2200);
    };

    const selectInputText = () => {
      if (typeof inp.select !== "function") return;
      try { inp.select(); } catch { /* selezione non supportata */ }
    };

    const focusAndSelect = () => {
      try {
        inp.focus({ preventScroll: true });
      } catch {
        try { inp.focus(); } catch { /* ignorato */ }
      }
      selectInputText();
    };

    const unlock = () => {
      if (inp.disabled) return;
      clearPointerHold();
      unlockedByHold = true;
      inp.readOnly = false;
      inp.classList.remove("hold-locked");
      inp.classList.add("hold-unlocked");
      hapticTap(20);
      focusAndSelect();
    };

    const relock = () => {
      if (inp.disabled) return;
      if (inp.readOnly && inp.classList.contains("hold-locked")) return;
      inp.readOnly = true;
      inp.classList.remove("hold-unlocked", "is-holding");
      inp.classList.add("hold-locked");
      if (stepper) stepper.classList.remove("is-holding");
    };

    const HOLD_MOVE_TOLERANCE_PX = 26;
    inp.addEventListener("pointerdown", e => {
      if (inp.disabled || !inp.readOnly) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      // Evita focus/selection nativi mentre il campo è bloccato: il tap breve non apre la tastiera.
      if (e.cancelable) e.preventDefault();
      pointerId = e.pointerId != null ? e.pointerId : null;
      startX = Number(e.clientX) || 0;
      startY = Number(e.clientY) || 0;
      lastY = startY;
      moved = false;
      scrolling = false;
      unlockedByHold = false;
      clearPointerHold();
      setHolding(true);
      pointerTimer = setTimeout(unlock, HOLD_TO_EDIT_MS);
    });

    inp.addEventListener("pointermove", e => {
      if (pointerId != null && e.pointerId != null && e.pointerId !== pointerId) return;
      const cx = Number(e.clientX) || 0;
      const cy = Number(e.clientY) || 0;
      if (pointerTimer) {
        if (Math.hypot(cx - startX, cy - startY) > HOLD_MOVE_TOLERANCE_PX) {
          moved = true;
          clearPointerHold();
          scrolling = e.pointerType !== "mouse" && inp.readOnly;
        } else {
          lastY = cy;
        }
        return;
      }
      // touch-action: none sul campo bloccato: se l'utente trascina per scorrere,
      // riproduciamo lo scroll verticale della pagina.
      if (scrolling) {
        const dy = lastY - cy;
        lastY = cy;
        if (dy !== 0 && typeof global.scrollBy === "function") global.scrollBy(0, dy);
      } else {
        lastY = cy;
      }
    });

    const finishPointer = e => {
      if (pointerId != null && e && e.pointerId != null && e.pointerId !== pointerId) return;
      const hadTimer = Boolean(pointerTimer);
      clearPointerHold();
      pointerId = null;
      scrolling = false;
      if (hadTimer && !moved && e && e.type === "pointerup") showHoldHint();
      if (!inp.readOnly && unlockedByHold && e && e.type === "pointerup") {
        // Su mobile il focus/select chiesto dentro un timer può non aprire la tastiera:
        // li richiediamo anche qui, dentro il gesto dell'utente.
        focusAndSelect();
      }
    };

    inp.addEventListener("pointerup", finishPointer);
    inp.addEventListener("pointercancel", finishPointer);
    inp.addEventListener("pointerleave", e => {
      if (e.pointerType === "mouse") finishPointer(e);
    });

    inp.addEventListener("click", e => {
      if (inp.disabled) return;
      if (inp.readOnly) {
        e.preventDefault();
        try { inp.blur(); } catch { /* ignorato */ }
        showHoldHint();
        return;
      }
      if (unlockedByHold) {
        // Mantiene il valore selezionato così la digitazione lo sostituisce subito.
        e.preventDefault();
        focusAndSelect();
      }
    });

    inp.addEventListener("beforeinput", e => {
      if (inp.readOnly) e.preventDefault();
    });
    inp.addEventListener("paste", e => {
      if (inp.readOnly) e.preventDefault();
    });
    inp.addEventListener("contextmenu", e => {
      if (inp.readOnly) e.preventDefault();
    });
    inp.addEventListener("blur", () => {
      if (keyTimer) {
        clearTimeout(keyTimer);
        keyTimer = null;
      }
      setHolding(false);
      unlockedByHold = false;
      relock();
    });

    inp.addEventListener("keydown", e => {
      if (!inp.readOnly) return;
      if (e.key === "Tab" || e.key === "Escape") return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!keyTimer && !e.repeat) {
          setHolding(true);
          keyTimer = setTimeout(() => {
            keyTimer = null;
            unlock();
          }, HOLD_TO_EDIT_MS);
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
    });

    inp.addEventListener("keyup", e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (keyTimer) {
        clearTimeout(keyTimer);
        keyTimer = null;
        setHolding(false);
        if (inp.readOnly) showHoldHint();
      }
    });
  }

  function renderWeightStepperHtml(opts) {
    const stepDelta = opts.stepDelta || 1;
    const isInt = Boolean(opts.isInt);
    const idAttr = opts.inputId ? `id="${esc(opts.inputId)}"` : "";
    const wrapClass = opts.compact ? "weight-stepper reps-stepper" : "weight-stepper";
    const typeAttrs = isInt
      ? 'type="number" step="1" min="0" inputmode="numeric"'
      : 'type="text" inputmode="decimal" autocomplete="off" spellcheck="false"';
    const subTag = opts.hideStepLabel ? "" : `<small>${stepDelta}</small>`;
    const unit = isInt ? "rip." : "kg";
    const disabledAttr = opts.disabled ? "disabled" : "";
    const holdEnabled = Boolean(opts.holdToEdit && !opts.disabled);
    const holdClass = holdEnabled ? " hold-locked" : "";
    const holdAttrs = holdEnabled
      ? 'readonly data-hold-edit="1" title="Tieni premuto 1,5 secondi per modificare"'
      : "";
    const maxWeightNum = opts.maxWeight != null ? S.parseNum(opts.maxWeight) : 0;
    const maxAttr = maxWeightNum > 0 ? ` data-max-weight="${esc(maxWeightNum)}"` : "";
    const overMaxClass = (!isInt && maxWeightNum > 0 && S.parseNum(opts.value) > maxWeightNum + 0.001) ? " over-max" : "";
    return `
      <div class="${wrapClass}" data-step="${stepDelta}" data-int="${isInt ? "1" : "0"}">
        <button type="button" class="weight-step-btn minus js-w-step" data-delta="-${stepDelta}" aria-label="Diminuisci di ${stepDelta} ${unit}" ${disabledAttr}>
          <span>−</span>${subTag}
        </button>
        <input ${idAttr} ${typeAttrs} ${disabledAttr} ${holdAttrs}${maxAttr}
          class="set-input weight-input ${esc(opts.inputClass || "")}${holdClass}${overMaxClass}"
          value="${esc(weightInputValue(opts.value))}"
          placeholder="${esc(weightInputValue(opts.placeholder))}"
          aria-label="${esc(opts.ariaLabel || "Valore")}" />
        <button type="button" class="weight-step-btn plus js-w-step" data-delta="${stepDelta}" aria-label="Aumenta di ${stepDelta} ${unit}" ${disabledAttr}>
          <span>+</span>${subTag}
        </button>
      </div>
    `;
  }

  function updateWeightOverMaxClass(inp) {
    if (!inp) return;
    const maxW = S.parseNum(inp.dataset.maxWeight);
    const over = !inp.classList.contains("js-r-in") && maxW > 0 && S.parseNum(inp.value) > maxW + 0.001;
    inp.classList.toggle("over-max", over);
  }

  function warnWeightOverMax(inp) {
    if (!inp) return;
    const maxW = S.parseNum(inp.dataset.maxWeight);
    if (!(maxW > 0)) return;
    const val = S.parseNum(inp.value);
    if (val > maxW + 0.001) {
      showToast(`Peso ${formatDec(val)} kg oltre il massimo della macchina (${formatDec(maxW)} kg)`, "danger");
    }
  }

  function renderSingleSetItemHtml(ex, s, sIdx, extraLabel, isLocked) {
    const isWarmup = Boolean(s.warmup);
    const orm = isWarmup ? 0 : S.calcEpley1RM(s.weight, s.reps);
    const historicalPr = getBestHistorical1RM(ex);
    const setVol = Math.round(S.parseNum(s.weight) * Math.round(S.parseNum(s.reps)));
    const stepDelta = S.getExerciseWeightStep(ex);
    const maxWeight = S.getExerciseMaxWeight(ex);
    const disAttr = isLocked ? "disabled" : "";
    return `
      <div class="set-item ${s.done ? "done" : ""} ${isWarmup ? "is-warmup" : ""}" data-mode="single" data-ex-id="${esc(ex.id)}" data-set-idx="${sIdx}" data-rest="${ex.restSec || 90}" data-ex-name="${esc(ex.name)}">
        ${extraLabel ? `<div class="ss-extra-tag">${esc(extraLabel)}</div>` : ""}
        <div class="set-main-grid">
          <button type="button" class="set-num-btn ${isWarmup ? "warmup" : ""} js-wup-btn" ${disAttr} title="Tocca per alternare Serie allenante / Riscaldamento (W)" aria-label="Tipo serie ${sIdx + 1}: ${isWarmup ? "Riscaldamento" : "Allenante"}">
            ${isWarmup ? "W" : sIdx + 1}
          </button>
          ${renderWeightStepperHtml({
            inputClass: "js-w-in",
            value: s.weight,
            placeholder: ex.defaultWeight > 0 ? ex.defaultWeight : "kg",
            stepDelta,
            maxWeight,
            holdToEdit: isHoldToEditEnabled(),
            disabled: isLocked,
            ariaLabel: `Kg serie ${sIdx + 1}`
          })}
          ${renderWeightStepperHtml({
            inputClass: "js-r-in",
            value: s.reps,
            placeholder: S.extractTargetRepsDefault(ex.repsTarget),
            stepDelta: 1,
            isInt: true,
            compact: true,
            hideStepLabel: true,
            holdToEdit: isHoldToEditEnabled(),
            disabled: isLocked,
            ariaLabel: `Reps serie ${sIdx + 1}`
          })}
          <select class="set-select rir-col js-rir-in" ${disAttr} aria-label="RIR serie ${sIdx + 1}">
            ${S.RIR_OPTIONS.map(opt => `<option value="${esc(opt)}" ${s.rir === opt ? "selected" : ""}>${esc(opt)}</option>`).join("")}
          </select>
          <button type="button" class="set-check-btn ${s.done ? "checked" : ""} js-chk-btn" ${disAttr} aria-label="Segna serie ${sIdx + 1} completata">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </button>
        </div>
        <div class="set-sub-row">
          <span class="orm-live-badge js-orm-badge">${formatOrmBadgeContent(orm, historicalPr)}</span>
          <span class="set-vol-mini js-vol-mini">${setVol > 0 ? "Vol: " + formatInt(setVol) + " kg" : ""}</span>
        </div>
      </div>
    `;
  }

  function renderTrainView() {
    const pillsEl = document.getElementById("trainRoutinePills");
    const dashEl = document.getElementById("workoutDashboardContainer");
    const listEl = document.getElementById("trainExercisesList");
    const finishCard = document.getElementById("workoutFinishCard");

    if (!state.routines.length) {
      pillsEl.innerHTML = "";
      dashEl.innerHTML = `<div class="card empty-state">Nessuna scheda presente. Vai nella scheda <strong>Gestisci</strong> per crearne una.</div>`;
      listEl.innerHTML = "";
      finishCard.style.display = "none";
      return;
    }

    finishCard.style.display = "block";
    ensureValidRoutineIds();

    pillsEl.innerHTML = state.routines.map(r => `
      <button class="routine-pill ${r.id === state.activeRoutineId ? "active" : ""}" data-rid="${esc(r.id)}" type="button">
        ${esc(r.name)}
      </button>
    `).join("");

    pillsEl.querySelectorAll(".routine-pill").forEach(btn => {
      btn.addEventListener("click", () => {
        state.activeRoutineId = btn.dataset.rid;
        persist();
        renderTrainView();
      });
    });

    const routine = state.routines.find(r => r.id === state.activeRoutineId) || state.routines[0];
    const draft = getOrCreateDraft(routine);
    syncNativeSessionPill();
    const m = computeLiveSessionMetrics(routine, draft);

    const resumedSess = draft.resumedFromSessionId
      ? state.history.find(s => s.id === draft.resumedFromSessionId)
      : null;
    const resumedBannerHtml = resumedSess ? `
      <div class="ex-lock-banner" style="margin-top:0; margin-bottom:10px;">
        <span>🔄 Seduta del <strong>${esc(formatDateIT(resumedSess.dateISO))}</strong> riaperta per continuare</span>
        <button type="button" id="btnDetachResumedSession" class="btn-fix-last" style="margin-left:8px;">Scollega</button>
      </div>
    ` : "";

    const cycleInfo = getCycleInfoForRoutine(routine.id);
    const cycleSubHtml = cycleInfo
      ? `<div style="font-size:0.73rem; color:#7dd3fc; font-weight:700; margin-top:3px;">🔁 Ciclo ${cycleInfo.pos}/${cycleInfo.total}${cycleInfo.nextName ? ` · prossima: ${esc(cycleInfo.nextName)}` : ""}</div>`
      : "";

    dashEl.innerHTML = `
      <div class="workout-dashboard">
        ${resumedBannerHtml}
        <div class="dash-top-row">
          <div style="min-width:0;">
            <div class="routine-meta-title">${esc(routine.name)}</div>
            <div class="routine-meta-sub">${esc(routine.subtitle || "Scheda personalizzata")}</div>
            ${cycleSubHtml}
          </div>
          <span id="dashPctPill" class="dash-pct-pill ${m.pct >= 100 ? "done" : ""}">${m.pct}%</span>
        </div>

        <div class="session-timer-bar">
          <div class="session-timer-left">
            <span id="sessionClockDot" class="session-dot"></span>
            <div>
              <div class="session-timer-label">Durata seduta</div>
              <div id="sessionClockDisplay" class="session-timer-value" style="cursor:pointer;" title="Tocca per modificare la durata">${formatDuration(T.getSessionElapsedSec())}</div>
            </div>
          </div>
          <div class="session-timer-actions">
            <button type="button" id="btnSessionTimerToggle" class="rest-btn">Avvia</button>
            <button type="button" id="btnSessionTimerEdit" class="rest-btn" title="Modifica durata seduta">✏️</button>
            <button type="button" id="btnSessionTimerReset" class="rest-btn">Reset</button>
          </div>
        </div>

        <div class="live-metrics-grid">
          <div class="live-metric-box">
            <div id="dashSetsVal" class="live-metric-val green">${m.doneSets}/${m.totalSets}</div>
            <div class="live-metric-label">Serie</div>
          </div>
          <div class="live-metric-box">
            <div id="dashVolVal" class="live-metric-val">${formatInt(m.totalVolume)} kg</div>
            <div class="live-metric-label">Volume</div>
          </div>
          <div class="live-metric-box">
            <div id="dashOrmVal" class="live-metric-val amber">${m.best1RM > 0 ? formatDec(m.best1RM) + " kg" : "—"}</div>
            <div class="live-metric-label">Top 1RM</div>
          </div>
        </div>

        <div class="progress-track">
          <div id="dashProgressFill" class="progress-fill" style="width:${m.pct}%;"></div>
        </div>
      </div>
    `;

    document.getElementById("btnSessionTimerToggle").addEventListener("click", () => {
      T.unlockAudio();
      if (!state.activeSession.startedAtMs) {
        T.startSessionIfIdle(routine.id);
      } else {
        T.toggleSessionPause();
      }
      updateTimersUI();
    });

    document.getElementById("btnSessionTimerReset").addEventListener("click", () => {
      T.resetSessionTimer();
      updateTimersUI();
    });

    const editClockBtn = document.getElementById("btnSessionTimerEdit");
    const clockDispEl = document.getElementById("sessionClockDisplay");
    if (editClockBtn) editClockBtn.addEventListener("click", () => openEditActiveSessionDurationModal(routine.id));
    if (clockDispEl) clockDispEl.addEventListener("click", () => openEditActiveSessionDurationModal(routine.id));

    const detachResumedBtn = document.getElementById("btnDetachResumedSession");
    if (detachResumedBtn) {
      detachResumedBtn.addEventListener("click", () => {
        delete draft.resumedFromSessionId;
        delete draft.resumedFromDateISO;
        persist();
        renderTrainView();
        showToast("Seduta scollegata: verrà salvata come nuova");
      });
    }

    const notesInput = document.getElementById("sessionNotesInput");
    notesInput.value = draft.note || "";
    notesInput.oninput = () => {
      draft.note = notesInput.value;
      touchDraft(draft);
      T.setActiveRoutineContext(routine.id);
      persist();
    };

    if (!routine.exercises.length) {
      listEl.innerHTML = `<div class="card empty-state">Nessun esercizio in questa scheda. Aggiungili da <strong>Gestisci</strong>.</div>`;
      updateTimersUI();
      updateJumpNextFab();
      return;
    }

    const grouped = groupRoutineExercises(routine.exercises);

    listEl.innerHTML = grouped.map(grp => {
      if (grp.type === "single") {
        const rawEx = grp.item;
        const ex = getEffectiveExercise(rawEx, draft);
        const setsData = draft.exercises[rawEx.id] || [];
        const isLocked = isExerciseLocked(draft, rawEx.id);
        const isSkipped = isExerciseSkipped(draft, rawEx.id);
        const setsHtml = setsData.map((s, sIdx) => renderSingleSetItemHtml(ex, s, sIdx, "", isLocked)).join("");
        const exStep = S.getExerciseWeightStep(ex);
        const allCardDone = !isSkipped && setsData.length > 0 && setsData.every(s => s.done);
        const isCollapsed = isSkipped || collapsedExerciseIds.has(rawEx.id);
        const sessMuscleSets = getSessionMusclePlannedSets(routine, draft, ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus));

        return `
          <article class="card ${allCardDone ? "card-completed" : ""} ${isLocked ? "card-locked" : ""} ${isSkipped ? "card-skipped" : ""}" data-card-ex-id="${esc(rawEx.id)}">
            <div class="ex-header">
              <div class="ex-header-main">
                <div class="ex-title-row">
                  <span class="ex-num-chip">${String(grp.index + 1).padStart(2, "0")}</span>
                  <h3 class="ex-title">${esc(ex.name)}</h3>
                </div>
                <div class="ex-badges">
                  ${isSkipped ? `<span class="badge badge-skipped">⏭️ Saltato</span>` : ""}
                  ${isLocked ? `<span class="badge badge-locked">🔒 Bloccato</span>` : ""}
                  ${allCardDone ? `<span class="badge badge-done-card">✓ Completato</span>` : ""}
                  <span class="badge ${getFocusBadgeClass(ex.focus)}">${esc(ex.focus || "Ipertrofia")}</span>
                  <span class="badge badge-muscle">${esc(ex.muscleGroup || "Altro")}</span>
                  ${renderMaxWeightBadge(ex, setsData)}
                  ${!isSkipped ? renderExerciseDeltaBadge(ex, setsData) : ""}
                  ${(!isSkipped && !isLocked) ? `<button type="button" class="btn-skip-pill js-skip-ex" data-skip-ids="${esc(rawEx.id)}" title="Salta questo esercizio oggi">⏭️ Salta</button>` : ""}
                </div>
              </div>
              <div class="ex-header-actions">
                ${isSkipped
                  ? `<button type="button" class="btn-rest-pill js-unskip-ex" data-skip-ids="${esc(rawEx.id)}">↩ Ripristina</button>`
                  : `
                    ${allCardDone ? `<button type="button" class="btn-collapse-toggle js-toggle-collapse" data-ex-id="${esc(rawEx.id)}">${isCollapsed ? "Espandi" : "Comprimi"}</button>` : ""}
                    <button type="button" class="btn-icon js-edit-ex-perm" data-ex-id="${esc(rawEx.id)}" ${isLocked ? "disabled" : ""} title="Modifica esercizio nella scheda (permanente)" aria-label="Modifica esercizio nella scheda">✏️</button>
                    <button type="button" class="btn-icon js-temp-swap-ex" data-ex-id="${esc(rawEx.id)}" ${isLocked ? "disabled" : ""} title="Sostituisci esercizio solo per oggi (macchinario occupato)" aria-label="Sostituisci solo oggi">🔄</button>
                    <button type="button" class="btn-icon ${isLocked ? "locked" : ""} js-toggle-lock" data-lock-ids="${esc(rawEx.id)}" data-locked="${isLocked ? "1" : "0"}" title="${isLocked ? "Sblocca esercizio per correggere" : "Blocca dati esercizio"}" aria-label="${isLocked ? "Sblocca" : "Blocca"}">${isLocked ? "🔒" : "🔓"}</button>
                    <button type="button" class="btn-icon js-manual-rest" data-ex-ids="${esc(rawEx.id)}" data-rest="${ex.restSec || 90}" data-name="${esc(ex.name)}" title="Tap: avvia timer · Tieni premuto: regola recupero">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/><line x1="10" y1="2" x2="14" y2="2"/></svg>
                    </button>
                  `}
              </div>
            </div>

            ${isSkipped ? `
              <div class="ex-skip-banner">
                <span>⏭️ Saltato per oggi · escluso da serie e storico</span>
              </div>
            ` : ""}

            ${ex._isTempSwap ? `
              <div class="ex-temp-swap-banner">
                <span>🔄 <strong>Solo oggi</strong> (al posto di ${esc(ex._originalName)}) · scheda originale intatta</span>
                <button type="button" class="btn-rest-pill js-restore-swap-ex" data-ex-id="${esc(rawEx.id)}">Ripristina</button>
              </div>
            ` : ""}

            ${isLocked ? `
              <div class="ex-lock-banner">
                <span>🔒 Dati protetti · Il timer recupero resta attivo</span>
                <button type="button" class="btn-rest-pill js-manual-rest" data-ex-ids="${esc(rawEx.id)}" data-rest="60" data-name="${esc(ex.name)}">+1m rec.</button>
              </div>
            ` : ""}

            <div class="${isCollapsed ? "card-collapsed-body" : ""}">
              <!-- ZONA 1: CONTESTO (SOLA LETTURA / STORICO / CONSIGLIO) -->
              <div class="ex-context-zone">
                <div class="ex-section-label">
                  <span>Contesto &amp; Riferimento</span>
                  <span class="ex-target-chip">🎯 ${setsData.length} × ${esc(ex.repsTarget)}</span>
                </div>
                ${ex.note ? `<div class="ex-note-box"><span>💡 ${esc(ex.note)}</span></div>` : ""}
                ${renderLastSummaryHtml(ex, isLocked, { sessionMuscleSets: sessMuscleSets, plannedSets: setsData.filter(s => !s.warmup).length || ex.sets, isSuperset: false })}
                <div class="js-live-ex-advice" data-ex-id="${esc(rawEx.id)}" data-lock-targets="${esc(rawEx.id)}" data-prefix="" data-superset="0">${renderAdviceAreaHtml(ex, setsData, "", isLocked, rawEx.id, { sessionMuscleSets: sessMuscleSets, plannedSets: setsData.filter(s => !s.warmup).length || ex.sets, isSuperset: false })}</div>
              </div>

              <!-- ZONA 2: CAMPI COMPILABILI & PARAMETRI MODIFICABILI -->
              <div class="ex-editable-zone">
                <div class="ex-section-label">
                  <span>Compila Serie &amp; Parametri</span>
                </div>
                ${isHoldToEditEnabled() && !isLocked ? `<div class="hold-hint-line">Tieni premuto 1,5s su Kg/Reps per modificarli</div>` : ""}
                <div class="ex-params-bar">
                  <button type="button" class="ex-param-slot js-edit-rest" data-ex-ids="${esc(rawEx.id)}" data-name="${esc(ex.name)}" title="Tocca per cambiare la durata del recupero">
                    <span class="ex-param-ico">⏱️</span>
                    <span class="ex-param-txt">
                      <span class="ex-param-lbl">Recupero</span>
                      <span class="ex-param-val">${formatRestBadge(ex.restSec)} ✎</span>
                    </span>
                  </button>
                  <button type="button" class="ex-param-slot js-edit-weight-step" data-ex-id="${esc(rawEx.id)}" title="Tocca per cambiare di quanti kg salgono + / − su questo esercizio">
                    <span class="ex-param-ico">⚖️</span>
                    <span class="ex-param-txt">
                      <span class="ex-param-lbl">Passo</span>
                      <span class="ex-param-val">±${formatDec(exStep)} kg</span>
                    </span>
                  </button>
                  <button type="button" class="ex-param-slot js-edit-note" data-ex-id="${esc(rawEx.id)}" title="Aggiungi o modifica nota esercizio">
                    <span class="ex-param-ico">📝</span>
                    <span class="ex-param-txt">
                      <span class="ex-param-lbl">Nota</span>
                      <span class="ex-param-val">${ex.note ? "Modifica" : "+ Aggiungi"}</span>
                    </span>
                  </button>
                  <button type="button" class="ex-param-slot js-edit-max-weight${renderMaxWeightBadge(ex, setsData).includes("badge-over-max") ? " is-warn" : ""}" data-ex-id="${esc(rawEx.id)}" title="Imposta il peso massimo della macchina">
                    <span class="ex-param-ico">🏋️</span>
                    <span class="ex-param-txt">
                      <span class="ex-param-lbl">Max</span>
                      <span class="ex-param-val">${S.getExerciseMaxWeight(ex) > 0 ? `${formatDec(S.getExerciseMaxWeight(ex))} kg ✎` : "—"}</span>
                    </span>
                  </button>
                </div>

                <div class="${isLocked ? "locked-inputs-area" : ""}">
                  <div class="sets-col-header">
                    <div title="Tocca il numero per segnare W (riscaldamento)">#</div>
                    <div>Kg</div>
                    <div>Reps</div>
                    <div class="rir-col">RIR</div>
                    <div>OK</div>
                  </div>

                  <div class="sets-list">${setsHtml}</div>
                </div>

                <div class="ex-footer-actions">
                  <div class="set-adjust-group">
                    <button type="button" class="btn btn-secondary btn-sm js-add-set" data-ex-id="${esc(rawEx.id)}" ${isLocked ? "disabled" : ""}>+ Serie</button>
                    <button type="button" class="btn btn-secondary btn-sm js-rem-set" data-ex-id="${esc(rawEx.id)}" ${(setsData.length <= 1 || isLocked) ? "disabled" : ""}>− Serie</button>
                    ${setsData.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm js-copy-w1" data-ex-id="${esc(rawEx.id)}" ${isLocked ? "disabled" : ""} title="Copia il peso della 1ª serie allenante sulle serie successive">= Peso</button>` : ""}
                  </div>
                  <button type="button" class="btn-rest-pill is-primary-rest js-manual-rest" data-ex-ids="${esc(rawEx.id)}" data-rest="${ex.restSec || 90}" data-name="${esc(ex.name)}" title="Tap: avvia recupero · Tieni premuto: modifica">⏱️ ${ex.restSec || 90}s</button>
                </div>
                ${renderLockPromptSlotHtml(draft, rawEx.id, isLocked)}
              </div>
            </div>
          </article>
        `;
      }

      // CARD SUPERSERIE ACCORPATA (2 esercizi in 1 card visiva + timer condiviso in fondo)
      const [rawEx1, rawEx2] = grp.items;
      const ex1 = getEffectiveExercise(rawEx1, draft);
      const ex2 = getEffectiveExercise(rawEx2, draft);
      const [idx1, idx2] = grp.indices;
      const setsA = draft.exercises[rawEx1.id] || [];
      const setsB = draft.exercises[rawEx2.id] || [];
      const pairCount = Math.min(setsA.length, setsB.length);
      const sharedRestSec = ex2.restSec || ex1.restSec || 90;
      const sharedLabel = `${ex1.name} + ${ex2.name}`;
      const stepA = S.getExerciseWeightStep(ex1);
      const stepB = S.getExerciseWeightStep(ex2);
      const prA = getBestHistorical1RM(ex1);
      const prB = getBestHistorical1RM(ex2);
      const isSsLocked = isExerciseLocked(draft, rawEx1.id) && isExerciseLocked(draft, rawEx2.id);
      const isSsSkipped = isExerciseSkipped(draft, rawEx1.id) && isExerciseSkipped(draft, rawEx2.id);
      const ssLockIds = `${rawEx1.id},${rawEx2.id}`;
      const ssDisAttr = isSsLocked ? "disabled" : "";
      const allSsDone = !isSsSkipped && setsA.length > 0 && setsB.length > 0 && setsA.every(s => s.done) && setsB.every(s => s.done);
      const isSsCollapsed = isSsSkipped || collapsedExerciseIds.has(grp.groupId);
      const sessMuscleSetsA = getSessionMusclePlannedSets(routine, draft, ex1.muscleGroup || S.inferMuscleGroup(ex1.name, ex1.focus));
      const sessMuscleSetsB = getSessionMusclePlannedSets(routine, draft, ex2.muscleGroup || S.inferMuscleGroup(ex2.name, ex2.focus));

      let roundsHtml = "";
      for (let rIdx = 0; rIdx < pairCount; rIdx++) {
        const sA = setsA[rIdx];
        const sB = setsB[rIdx];
        const bothDone = Boolean(sA.done && sB.done);
        const ormA = S.calcEpley1RM(sA.weight, sA.reps);
        const ormB = S.calcEpley1RM(sB.weight, sB.reps);

        roundsHtml += `
          <div class="ss-round-block ${bothDone ? "done" : ""}" data-ex-a="${esc(ex1.id)}" data-ex-b="${esc(ex2.id)}" data-round-idx="${rIdx}" data-rest="${sharedRestSec}" data-ss-label="${esc(sharedLabel)}">
            <div class="ss-round-head">
              <span class="badge badge-ss">Giro ${rIdx + 1}</span>
              <span style="font-size:0.72rem; color:var(--text-muted);">Compila A e B · 1 spunta finale</span>
            </div>

            <!-- Esercizio A (nessun timer, nessuna spunta singola) -->
            <div class="ss-sub-ex">
              <div class="ss-sub-title">
                <span class="ss-ex-name"><strong>A.</strong> ${esc(ex1.name)}</span>
                <span class="orm-live-badge js-ss-orm-a">${formatOrmBadgeContent(ormA, prA)}</span>
              </div>
              <div class="ss-grid-nochk">
                ${renderWeightStepperHtml({
                  inputClass: "js-ss-wa",
                  value: sA.weight,
                  placeholder: ex1.defaultWeight > 0 ? ex1.defaultWeight : "kg",
                  stepDelta: stepA,
                  maxWeight: S.getExerciseMaxWeight(ex1),
                  holdToEdit: isHoldToEditEnabled(),
                  disabled: isSsLocked,
                  ariaLabel: `Kg ${ex1.name} giro ${rIdx + 1}`
                })}
                ${renderWeightStepperHtml({
                  inputClass: "js-ss-ra",
                  value: sA.reps,
                  placeholder: S.extractTargetRepsDefault(ex1.repsTarget),
                  stepDelta: 1,
                  isInt: true,
                  compact: true,
                  hideStepLabel: true,
                  holdToEdit: isHoldToEditEnabled(),
                  disabled: isSsLocked,
                  ariaLabel: `Reps ${ex1.name} giro ${rIdx + 1}`
                })}
                <select class="set-select rir-col js-ss-rira" ${ssDisAttr} aria-label="RIR ${esc(ex1.name)} giro ${rIdx + 1}">
                  ${S.RIR_OPTIONS.map(opt => `<option value="${esc(opt)}" ${sA.rir === opt ? "selected" : ""}>${esc(opt)}</option>`).join("")}
                </select>
              </div>
            </div>

            <!-- Esercizio B + UNICA SPUNTA DI CONFERMA DEL GIRO -->
            <div class="ss-sub-ex">
              <div class="ss-sub-title">
                <span class="ss-ex-name"><strong>B.</strong> ${esc(ex2.name)}</span>
                <span class="orm-live-badge js-ss-orm-b">${formatOrmBadgeContent(ormB, prB)}</span>
              </div>
              <div class="ss-grid-chk">
                ${renderWeightStepperHtml({
                  inputClass: "js-ss-wb",
                  value: sB.weight,
                  placeholder: ex2.defaultWeight > 0 ? ex2.defaultWeight : "kg",
                  stepDelta: stepB,
                  maxWeight: S.getExerciseMaxWeight(ex2),
                  holdToEdit: isHoldToEditEnabled(),
                  disabled: isSsLocked,
                  ariaLabel: `Kg ${ex2.name} giro ${rIdx + 1}`
                })}
                ${renderWeightStepperHtml({
                  inputClass: "js-ss-rb",
                  value: sB.reps,
                  placeholder: S.extractTargetRepsDefault(ex2.repsTarget),
                  stepDelta: 1,
                  isInt: true,
                  compact: true,
                  hideStepLabel: true,
                  holdToEdit: isHoldToEditEnabled(),
                  disabled: isSsLocked,
                  ariaLabel: `Reps ${ex2.name} giro ${rIdx + 1}`
                })}
                <select class="set-select rir-col js-ss-rirb" ${ssDisAttr} aria-label="RIR ${esc(ex2.name)} giro ${rIdx + 1}">
                  ${S.RIR_OPTIONS.map(opt => `<option value="${esc(opt)}" ${sB.rir === opt ? "selected" : ""}>${esc(opt)}</option>`).join("")}
                </select>
                <button type="button" class="set-check-btn ${bothDone ? "checked" : ""} js-ss-chk-btn" ${ssDisAttr} aria-label="Completa giro ${rIdx + 1} superserie">
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                </button>
              </div>
            </div>
          </div>
        `;
      }

      // Edge case: serie in eccesso quando A e B hanno numero di serie diverso
      let extraHtml = "";
      if (setsA.length > pairCount) {
        for (let i = pairCount; i < setsA.length; i++) {
          extraHtml += renderSingleSetItemHtml(ex1, setsA[i], i, `Serie extra · ${ex1.name}`, isSsLocked);
        }
      } else if (setsB.length > pairCount) {
        for (let i = pairCount; i < setsB.length; i++) {
          extraHtml += renderSingleSetItemHtml(ex2, setsB[i], i, `Serie extra · ${ex2.name}`, isSsLocked);
        }
      }

      return `
        <article class="card card-superset ${allSsDone ? "card-completed" : ""} ${isSsLocked ? "card-locked" : ""} ${isSsSkipped ? "card-skipped" : ""}" data-card-ss-id="${esc(grp.groupId)}">
          <div class="ex-header">
            <div class="ex-header-main">
              <div class="ex-badges" style="margin-bottom:8px;">
                ${isSsSkipped ? `<span class="badge badge-skipped">⏭️ Saltata</span>` : ""}
                ${isSsLocked ? `<span class="badge badge-locked">🔒 Bloccato</span>` : ""}
                ${allSsDone ? `<span class="badge badge-done-card">✓ Completato</span>` : ""}
                <span class="badge badge-ss">🔗 SUPERSERIE · ${String(idx1 + 1).padStart(2, "0")} + ${String(idx2 + 1).padStart(2, "0")}</span>
                <span class="badge badge-muscle">${esc(ex1.muscleGroup)} + ${esc(ex2.muscleGroup)}</span>
                ${renderMaxWeightBadge(ex1, setsA)}
                ${renderMaxWeightBadge(ex2, setsB)}
                ${(!isSsSkipped && !isSsLocked) ? `<button type="button" class="btn-skip-pill js-skip-ex" data-skip-ids="${esc(ssLockIds)}" title="Salta questa superserie oggi">⏭️ Salta</button>` : ""}
              </div>
              <div class="ex-title-row" style="margin-bottom:5px;">
                <span class="ss-letter-chip">A</span>
                <h3 class="ex-title">${esc(ex1.name)}</h3>
              </div>
              <div class="ex-title-row" style="margin-bottom:0;">
                <span class="ss-letter-chip is-b">B</span>
                <h3 class="ex-title" style="color:#e9d5ff;">${esc(ex2.name)}</h3>
              </div>
            </div>
            <div class="ex-header-actions">
              ${isSsSkipped
                ? `<button type="button" class="btn-rest-pill js-unskip-ex" data-skip-ids="${esc(ssLockIds)}">↩ Ripristina</button>`
                : `
                  ${allSsDone ? `<button type="button" class="btn-collapse-toggle js-toggle-collapse" data-ex-id="${esc(grp.groupId)}">${isSsCollapsed ? "Espandi" : "Comprimi"}</button>` : ""}
                  <button type="button" class="btn-icon ${isSsLocked ? "locked" : ""} js-toggle-lock" data-lock-ids="${esc(ssLockIds)}" data-locked="${isSsLocked ? "1" : "0"}" title="${isSsLocked ? "Sblocca superserie per correggere" : "Blocca dati superserie"}" aria-label="${isSsLocked ? "Sblocca" : "Blocca"}">${isSsLocked ? "🔒" : "🔓"}</button>
                  <button type="button" class="btn-icon js-manual-rest" data-ex-ids="${esc(ssLockIds)}" data-rest="${sharedRestSec}" data-name="${esc(sharedLabel)}" title="Tap: avvia timer · Tieni premuto: regola recupero">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/><line x1="10" y1="2" x2="14" y2="2"/></svg>
                  </button>
                `}
            </div>
          </div>

          ${isSsSkipped ? `
            <div class="ex-skip-banner">
              <span>⏭️ Superserie saltata per oggi · esclusa da serie e storico</span>
            </div>
          ` : ""}

          ${isSsLocked ? `
            <div class="ex-lock-banner">
              <span>🔒 Superserie protetta · Il timer recupero resta attivo</span>
              <button type="button" class="btn-rest-pill js-manual-rest" data-ex-ids="${esc(ssLockIds)}" data-rest="60" data-name="${esc(sharedLabel)}">+1m rec.</button>
            </div>
          ` : ""}

          <div class="${isSsCollapsed ? "card-collapsed-body" : ""}">

          <!-- ZONA 1: CONTESTO SUPERSERIE (SOLA LETTURA / STORICO / CONSIGLI) -->
          <div class="ex-context-zone">
            <div class="ex-section-label">
              <span>Contesto &amp; Riferimento</span>
              <span class="ex-target-chip">🎯 A: ${setsA.length}×${esc(ex1.repsTarget)} · B: ${setsB.length}×${esc(ex2.repsTarget)}</span>
            </div>
            ${ex1._isTempSwap ? `<div class="ex-temp-swap-banner"><span>🔄 A solo oggi (al posto di ${esc(ex1._originalName)})</span><button type="button" class="btn-rest-pill js-restore-swap-ex" data-ex-id="${esc(rawEx1.id)}">Ripristina</button></div>` : ""}
            ${ex1.note ? `<div class="ex-note-box"><span>💡 A: ${esc(ex1.note)}</span></div>` : ""}
            ${renderLastSummaryHtml(ex1, isSsLocked, { sessionMuscleSets: sessMuscleSetsA, plannedSets: setsA.filter(s => !s.warmup).length || ex1.sets, isSuperset: true })}
            <div class="js-live-ex-advice" data-ex-id="${esc(ex1.id)}" data-lock-targets="${esc(ssLockIds)}" data-prefix="A. ${esc(ex1.name)}" data-superset="1">${renderAdviceAreaHtml(ex1, setsA, `A. ${ex1.name}`, isSsLocked, ssLockIds, { sessionMuscleSets: sessMuscleSetsA, plannedSets: setsA.filter(s => !s.warmup).length || ex1.sets, isSuperset: true })}</div>

            <div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--border);">
              ${ex2._isTempSwap ? `<div class="ex-temp-swap-banner"><span>🔄 B solo oggi (al posto di ${esc(ex2._originalName)})</span><button type="button" class="btn-rest-pill js-restore-swap-ex" data-ex-id="${esc(rawEx2.id)}">Ripristina</button></div>` : ""}
              ${ex2.note ? `<div class="ex-note-box"><span>💡 B: ${esc(ex2.note)}</span></div>` : ""}
              ${renderLastSummaryHtml(ex2, isSsLocked, { sessionMuscleSets: sessMuscleSetsB, plannedSets: setsB.filter(s => !s.warmup).length || ex2.sets, isSuperset: true })}
              <div class="js-live-ex-advice" data-ex-id="${esc(ex2.id)}" data-lock-targets="${esc(ssLockIds)}" data-prefix="B. ${esc(ex2.name)}" data-superset="1">${renderAdviceAreaHtml(ex2, setsB, `B. ${ex2.name}`, isSsLocked, ssLockIds, { sessionMuscleSets: sessMuscleSetsB, plannedSets: setsB.filter(s => !s.warmup).length || ex2.sets, isSuperset: true })}</div>
            </div>
          </div>

          <!-- ZONA 2: PARAMETRI MODIFICABILI & GIRI COMPILABILI -->
          <div class="ex-editable-zone">
            <div class="ex-section-label">
              <span>Compila Giri &amp; Parametri</span>
            </div>
            ${isHoldToEditEnabled() && !isSsLocked ? `<div class="hold-hint-line">Tieni premuto 1,5s su Kg/Reps per modificarli</div>` : ""}
            <div class="ex-params-bar is-ss">
              <button type="button" class="btn-rest-pill js-edit-rest" data-ex-ids="${esc(ssLockIds)}" data-name="${esc(sharedLabel)}" title="Tocca per regolare la durata del recupero">
                ⏱️ Rec <strong>${formatRestBadge(sharedRestSec)}</strong> ✎
              </button>
              <button type="button" class="badge badge-step editable js-edit-weight-step" data-ex-id="${esc(rawEx1.id)}" title="Modifica incremento kg per A">⚖️ A ±${formatDec(stepA)} kg ✎</button>
              <button type="button" class="badge badge-step editable js-edit-weight-step" data-ex-id="${esc(rawEx2.id)}" title="Modifica incremento kg per B">⚖️ B ±${formatDec(stepB)} kg ✎</button>
              <button type="button" class="btn-rest-pill js-temp-swap-ex" data-ex-id="${esc(rawEx1.id)}" ${ssDisAttr} title="Sostituisci A solo per oggi">🔄 A</button>
              <button type="button" class="btn-rest-pill js-temp-swap-ex" data-ex-id="${esc(rawEx2.id)}" ${ssDisAttr} title="Sostituisci B solo per oggi">🔄 B</button>
              <button type="button" class="btn-rest-pill js-edit-note" data-ex-id="${esc(rawEx1.id)}">📝 Nota A</button>
              <button type="button" class="btn-rest-pill js-edit-note" data-ex-id="${esc(rawEx2.id)}">📝 Nota B</button>
              <button type="button" class="btn-rest-pill js-edit-max-weight" data-ex-id="${esc(rawEx1.id)}" title="Peso massimo macchina A">🏋️ Max A ${S.getExerciseMaxWeight(ex1) > 0 ? `${formatDec(S.getExerciseMaxWeight(ex1))} kg` : "—"} ✎</button>
              <button type="button" class="btn-rest-pill js-edit-max-weight" data-ex-id="${esc(rawEx2.id)}" title="Peso massimo macchina B">🏋️ Max B ${S.getExerciseMaxWeight(ex2) > 0 ? `${formatDec(S.getExerciseMaxWeight(ex2))} kg` : "—"} ✎</button>
              <button type="button" class="btn-rest-pill js-edit-ex-perm" data-ex-id="${esc(rawEx1.id)}" ${isSsLocked ? "disabled" : ""} title="Modifica esercizio A nella scheda (permanente)">✏️ A</button>
              <button type="button" class="btn-rest-pill js-edit-ex-perm" data-ex-id="${esc(rawEx2.id)}" ${isSsLocked ? "disabled" : ""} title="Modifica esercizio B nella scheda (permanente)">✏️ B</button>
            </div>

            <div class="sets-list ${isSsLocked ? "locked-inputs-area" : ""}">${roundsHtml}${extraHtml}</div>

            <!-- UNICO BLOCCO TIMER & SERIE CONDIVISO IN FONDO -->
            <div class="ss-shared-footer" style="margin-top:10px;">
              <div class="ss-shared-timer-row">
                <button type="button" class="btn-rest-pill is-primary-rest js-manual-rest" data-ex-ids="${esc(ssLockIds)}" data-rest="${sharedRestSec}" data-name="${esc(sharedLabel)}">⏱️ Avvia recupero ${sharedRestSec}s</button>
              </div>
              <div class="ss-footer-btns">
                <button type="button" class="btn btn-secondary btn-sm js-add-ss-round" data-ex-a="${esc(ex1.id)}" data-ex-b="${esc(ex2.id)}" ${ssDisAttr}>+ Giro</button>
                <button type="button" class="btn btn-secondary btn-sm js-add-set" data-ex-id="${esc(ex1.id)}" ${ssDisAttr}>+1 A</button>
                <button type="button" class="btn btn-secondary btn-sm js-rem-set" data-ex-id="${esc(ex1.id)}" ${(setsA.length <= 1 || isSsLocked) ? "disabled" : ""}>−1 A</button>
                <button type="button" class="btn btn-secondary btn-sm js-add-set" data-ex-id="${esc(ex2.id)}" ${ssDisAttr}>+1 B</button>
                <button type="button" class="btn btn-secondary btn-sm js-rem-set" data-ex-id="${esc(ex2.id)}" ${(setsB.length <= 1 || isSsLocked) ? "disabled" : ""}>−1 B</button>
              </div>
            </div>
            ${renderLockPromptSlotHtml(draft, ssLockIds, isSsLocked)}
          </div>
        </article>
      `;
    }).join("");

    // Bind eventi serie singole (incluse eventuali serie extra della superserie)
    listEl.querySelectorAll('.set-item[data-mode="single"]').forEach(itemEl => {
      const exId = itemEl.dataset.exId;
      const setIdx = parseInt(itemEl.dataset.setIdx, 10);
      const rawEx = routine.exercises.find(e => e.id === exId);
      const ex = getEffectiveExercise(rawEx, draft);

      const wIn = itemEl.querySelector(".js-w-in");
      const rIn = itemEl.querySelector(".js-r-in");
      const rirIn = itemEl.querySelector(".js-rir-in");
      const wupBtn = itemEl.querySelector(".js-wup-btn");
      const chkBtn = itemEl.querySelector(".js-chk-btn");
      const ormBadge = itemEl.querySelector(".js-orm-badge");
      const volMini = itemEl.querySelector(".js-vol-mini");
      bindHoldToEditInput(wIn);
      bindHoldToEditInput(rIn);

      function refreshSingleRow() {
        touchDraft(draft);
        const s = draft.exercises[exId][setIdx];
        const orm = s.warmup ? 0 : S.calcEpley1RM(s.weight, s.reps);
        const vol = Math.round(S.parseNum(s.weight) * Math.round(S.parseNum(s.reps)));
        ormBadge.innerHTML = formatOrmBadgeContent(orm, ex ? getBestHistorical1RM(ex) : 0);
        volMini.textContent = vol > 0 ? `Vol: ${formatInt(vol)} kg` : "";
        T.setActiveRoutineContext(routine.id);
        persist();
        updateDashboardMetricsDOM(routine, draft);
        updateLiveExerciseAdviceDOM(routine, draft, exId);
      }

      if (wupBtn) {
        wupBtn.addEventListener("click", () => {
          hapticTap(10);
          const s = draft.exercises[exId][setIdx];
          s.warmup = !s.warmup;
          touchDraft(draft);
          persist();
          renderTrainView();
        });
      }

      wIn.addEventListener("input", () => {
        draft.exercises[exId][setIdx].weight = wIn.value;
        updateWeightOverMaxClass(wIn);
        refreshSingleRow();
      });
      wIn.addEventListener("change", () => warnWeightOverMax(wIn));
      rIn.addEventListener("input", () => {
        draft.exercises[exId][setIdx].reps = rIn.value;
        refreshSingleRow();
      });
      rirIn.addEventListener("change", () => {
        draft.exercises[exId][setIdx].rir = rirIn.value;
        touchDraft(draft);
        persist();
        if (draft.exercises[exId][setIdx].done) {
          updateLiveExerciseAdviceDOM(routine, draft, exId);
        }
      });
      chkBtn.addEventListener("click", () => {
        hapticTap(14);
        T.unlockAudio();
        const s = draft.exercises[exId][setIdx];
        s.done = !s.done;

        if (s.done && String(s.weight).trim() === "" && ex && ex.defaultWeight > 0) {
          s.weight = weightInputValue(ex.defaultWeight);
          wIn.value = s.weight;
        }
        if (s.done && String(s.reps).trim() === "" && ex) {
          s.reps = String(S.extractTargetRepsDefault(ex.repsTarget));
          rIn.value = s.reps;
        }

        if (s.done) {
          T.startSessionIfIdle(routine.id);
        }

        const arr = draft.exercises[exId] || [];
        const wasDoneCard = itemEl.closest(".card") && itemEl.closest(".card").classList.contains("card-completed");
        const nowDoneCard = arr.length > 0 && arr.every(x => x.done);

        itemEl.classList.toggle("done", s.done);
        chkBtn.classList.toggle("checked", s.done);
        refreshSingleRow();
        updateDashboardMetricsDOM(routine, draft);
        updateLiveExerciseAdviceDOM(routine, draft, exId);

        if (s.done && state.prefs.autoRest && ex && !s.warmup) {
          T.startRestTimer(ex.restSec || 90, ex.name);
        }
        if (nowDoneCard && !wasDoneCard && state.prefs.autoLockCompleted && !isExerciseLocked(draft, exId)) {
          lockExercisesAndRecalculate(routine, draft, [exId], true);
        } else if (wasDoneCard !== nowDoneCard) {
          renderTrainView();
        }
      });
    });

    // Bind eventi giri accoppiati Superserie
    listEl.querySelectorAll(".ss-round-block").forEach(blockEl => {
      const exAId = blockEl.dataset.exA;
      const exBId = blockEl.dataset.exB;
      const rIdx = parseInt(blockEl.dataset.roundIdx, 10);
      const restSec = parseInt(blockEl.dataset.rest, 10) || 90;
      const ssLabel = blockEl.dataset.ssLabel || "Superserie";

      const exA = getEffectiveExercise(routine.exercises.find(e => e.id === exAId), draft);
      const exB = getEffectiveExercise(routine.exercises.find(e => e.id === exBId), draft);

      const wA = blockEl.querySelector(".js-ss-wa");
      const rA = blockEl.querySelector(".js-ss-ra");
      const rirA = blockEl.querySelector(".js-ss-rira");
      const ormAEl = blockEl.querySelector(".js-ss-orm-a");

      const wB = blockEl.querySelector(".js-ss-wb");
      const rB = blockEl.querySelector(".js-ss-rb");
      const rirB = blockEl.querySelector(".js-ss-rirb");
      const ormBEl = blockEl.querySelector(".js-ss-orm-b");

      const chkBtn = blockEl.querySelector(".js-ss-chk-btn");
      bindHoldToEditInput(wA);
      bindHoldToEditInput(rA);
      bindHoldToEditInput(wB);
      bindHoldToEditInput(rB);

      function refreshPairRows() {
        touchDraft(draft);
        const sA = draft.exercises[exAId][rIdx];
        const sB = draft.exercises[exBId][rIdx];
        const oA = S.calcEpley1RM(sA.weight, sA.reps);
        const oB = S.calcEpley1RM(sB.weight, sB.reps);
        ormAEl.innerHTML = formatOrmBadgeContent(oA, exA ? getBestHistorical1RM(exA) : 0);
        ormBEl.innerHTML = formatOrmBadgeContent(oB, exB ? getBestHistorical1RM(exB) : 0);
        T.setActiveRoutineContext(routine.id);
        persist();
        updateDashboardMetricsDOM(routine, draft);
        updateLiveExerciseAdviceDOM(routine, draft, exAId);
        updateLiveExerciseAdviceDOM(routine, draft, exBId);
      }

      wA.addEventListener("input", () => { draft.exercises[exAId][rIdx].weight = wA.value; updateWeightOverMaxClass(wA); refreshPairRows(); });
      wA.addEventListener("change", () => warnWeightOverMax(wA));
      rA.addEventListener("input", () => { draft.exercises[exAId][rIdx].reps = rA.value; refreshPairRows(); });
      rirA.addEventListener("change", () => {
        draft.exercises[exAId][rIdx].rir = rirA.value;
        touchDraft(draft);
        persist();
        updateLiveExerciseAdviceDOM(routine, draft, exAId);
      });

      wB.addEventListener("input", () => { draft.exercises[exBId][rIdx].weight = wB.value; updateWeightOverMaxClass(wB); refreshPairRows(); });
      wB.addEventListener("change", () => warnWeightOverMax(wB));
      rB.addEventListener("input", () => { draft.exercises[exBId][rIdx].reps = rB.value; refreshPairRows(); });
      rirB.addEventListener("change", () => {
        draft.exercises[exBId][rIdx].rir = rirB.value;
        touchDraft(draft);
        persist();
        updateLiveExerciseAdviceDOM(routine, draft, exBId);
      });

      chkBtn.addEventListener("click", () => {
        hapticTap(14);
        T.unlockAudio();
        const sA = draft.exercises[exAId][rIdx];
        const sB = draft.exercises[exBId][rIdx];
        const nextDone = !(sA.done && sB.done);

        sA.done = nextDone;
        sB.done = nextDone;

        if (nextDone) {
          if (String(sA.weight).trim() === "" && exA && exA.defaultWeight > 0) {
            sA.weight = weightInputValue(exA.defaultWeight);
            wA.value = sA.weight;
          }
          if (String(sA.reps).trim() === "" && exA) {
            sA.reps = String(S.extractTargetRepsDefault(exA.repsTarget));
            rA.value = sA.reps;
          }
          if (String(sB.weight).trim() === "" && exB && exB.defaultWeight > 0) {
            sB.weight = weightInputValue(exB.defaultWeight);
            wB.value = sB.weight;
          }
          if (String(sB.reps).trim() === "" && exB) {
            sB.reps = String(S.extractTargetRepsDefault(exB.repsTarget));
            rB.value = sB.reps;
          }
          T.startSessionIfIdle(routine.id);
        }

        const arrA = draft.exercises[exAId] || [];
        const arrB = draft.exercises[exBId] || [];
        const wasDoneCard = blockEl.closest(".card") && blockEl.closest(".card").classList.contains("card-completed");
        const nowDoneCard = arrA.length > 0 && arrB.length > 0 && arrA.every(x => x.done) && arrB.every(x => x.done);

        blockEl.classList.toggle("done", nextDone);
        chkBtn.classList.toggle("checked", nextDone);
        refreshPairRows();

        if (nextDone && state.prefs.autoRest) {
          T.startRestTimer(restSec, ssLabel);
        }
        if (nowDoneCard && !wasDoneCard && state.prefs.autoLockCompleted && !(isExerciseLocked(draft, exAId) && isExerciseLocked(draft, exBId))) {
          lockExercisesAndRecalculate(routine, draft, [exAId, exBId], true);
        } else if (wasDoneCard !== nowDoneCard) {
          renderTrainView();
        }
      });
    });

    // Stepper peso (±5 kg gambe / ±1 kg altri) e ripetizioni (±1) con aggiornamento live
    listEl.querySelectorAll(".js-w-step").forEach(btn => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        hapticTap(10);
        const stepper = btn.closest(".weight-stepper");
        const inp = stepper ? stepper.querySelector("input") : null;
        if (!inp || inp.disabled) return;
        const delta = parseFloat(btn.dataset.delta) || 1;
        const isInt = stepper.dataset.int === "1";
        const rawCurr = String(inp.value).trim();
        let base = 0;
        if (rawCurr !== "") {
          base = S.parseNum(rawCurr);
        } else if (inp.placeholder && !isNaN(parseFloat(inp.placeholder))) {
          base = S.parseNum(inp.placeholder);
        }
        let next = isInt
          ? Math.max(0, Math.round(base + delta))
          : Math.max(0, Math.round((base + delta) * 100) / 100);
        const maxW = !isInt ? S.parseNum(inp.dataset.maxWeight) : 0;
        if (maxW > 0 && next > maxW + 0.001) {
          next = maxW;
          showToast(`Peso massimo macchina: ${formatDec(maxW)} kg`, "info");
        }
        inp.value = weightInputValue(next);
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      });
    });

    listEl.querySelectorAll(".js-toggle-collapse").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.exId;
        if (collapsedExerciseIds.has(key)) collapsedExerciseIds.delete(key);
        else collapsedExerciseIds.add(key);
        renderTrainView();
      });
    });

    listEl.querySelectorAll(".js-copy-w1").forEach(btn => {
      btn.addEventListener("click", () => {
        const exId = btn.dataset.exId;
        const arr = draft.exercises[exId];
        if (!Array.isArray(arr) || arr.length < 2) return;
        const src = arr.find(s => !s.warmup && String(s.weight).trim() !== "") || arr.find(s => String(s.weight).trim() !== "");
        if (!src) {
          showToast("Inserisci prima un peso sulla 1ª serie", "danger");
          return;
        }
        let count = 0;
        arr.forEach(s => {
          if (!s.done && !s.warmup) {
            s.weight = src.weight;
            count++;
          }
        });
        touchDraft(draft);
        persist();
        renderTrainView();
        showToast(count > 0 ? `Peso ${src.weight} kg applicato alle serie non completate` : "Nessuna serie da aggiornare");
      });
    });

    // Avvio manuale timer (tap breve) & Regolazione recupero (pressione prolungata >= 450ms)
    listEl.querySelectorAll(".js-manual-rest").forEach(btn => {
      let pressTimer = null;
      let suppressClick = false;
      const exIdsStr = btn.dataset.exIds || "";

      const clearPress = () => {
        if (pressTimer) {
          clearTimeout(pressTimer);
          pressTimer = null;
        }
      };

      if (exIdsStr) {
        let startX = 0;
        let startY = 0;
        btn.addEventListener("pointerdown", e => {
          suppressClick = false;
          startX = e.clientX || 0;
          startY = e.clientY || 0;
          clearPress();
          pressTimer = setTimeout(() => {
            pressTimer = null;
            suppressClick = true;
            hapticTap(20);
            const exList = exIdsStr.split(",").map(id => routine.exercises.find(e => e.id === id)).filter(Boolean);
            if (exList.length) openEditRestModal(routine, exList, btn.dataset.name, draft);
          }, 450);
        });
        btn.addEventListener("pointermove", e => {
          if (!pressTimer) return;
          if (Math.hypot((e.clientX || 0) - startX, (e.clientY || 0) - startY) > 10) {
            clearPress();
          }
        });
        btn.addEventListener("pointerup", clearPress);
        btn.addEventListener("pointerleave", clearPress);
        btn.addEventListener("pointercancel", clearPress);
        btn.addEventListener("contextmenu", e => e.preventDefault());
      }

      btn.addEventListener("click", () => {
        if (suppressClick) {
          suppressClick = false;
          return;
        }
        T.unlockAudio();
        T.startRestTimer(parseInt(btn.dataset.rest, 10) || 90, btn.dataset.name);
      });
    });

    listEl.querySelectorAll(".js-edit-rest").forEach(btn => {
      btn.addEventListener("click", () => {
        const ids = (btn.dataset.exIds || "").split(",").filter(Boolean);
        const exList = ids.map(id => routine.exercises.find(e => e.id === id)).filter(Boolean);
        if (exList.length) openEditRestModal(routine, exList, btn.dataset.name, draft);
      });
    });

    listEl.querySelectorAll(".js-toggle-lock").forEach(btn => {
      btn.addEventListener("click", () => {
        hapticTap(15);
        const ids = (btn.dataset.lockIds || "").split(",").filter(Boolean);
        if (!ids.length) return;
        const currentlyLocked = btn.dataset.locked === "1";
        if (currentlyLocked) unlockExercises(draft, ids);
        else lockExercisesAndRecalculate(routine, draft, ids);
      });
    });

    listEl.querySelectorAll(".js-fix-last-ex").forEach(btn => {
      btn.addEventListener("click", () => {
        const rawEx = routine.exercises.find(e => e.id === btn.dataset.exId);
        if (rawEx) openFixLastExerciseModal(routine, draft, getEffectiveExercise(rawEx, draft));
      });
    });

    listEl.querySelectorAll(".js-edit-note").forEach(btn => {
      btn.addEventListener("click", () => {
        const ex = routine.exercises.find(e => e.id === btn.dataset.exId);
        if (ex) openQuickNoteModal(ex);
      });
    });

    // Event delegation per azioni 1-Click del Coach, Ragionamento, Step kg, Sostituzione rapida e Blocco
    listEl.onclick = e => {
      const target = e.target;
      if (!target || typeof target.closest !== "function") return;

      const lockBtn = target.closest(".js-lock-and-sync");
      if (lockBtn) {
        hapticTap(15);
        const ids = (lockBtn.dataset.lockIds || "").split(",").filter(Boolean);
        if (ids.length) lockExercisesAndRecalculate(routine, draft, ids);
        return;
      }

      const skipBtn = target.closest(".js-skip-ex");
      if (skipBtn) {
        hapticTap(12);
        const ids = (skipBtn.dataset.skipIds || "").split(",").filter(Boolean);
        if (ids.length) skipExercises(routine, draft, ids);
        return;
      }

      const unskipBtn = target.closest(".js-unskip-ex");
      if (unskipBtn) {
        hapticTap(12);
        const ids = (unskipBtn.dataset.skipIds || "").split(",").filter(Boolean);
        if (ids.length) unskipExercises(draft, ids);
        return;
      }

      const coachBtn = target.closest(".js-coach-action");
      if (coachBtn) {
        hapticTap(12);
        const rawEx = routine.exercises.find(x => x.id === coachBtn.dataset.exId);
        if (rawEx && coachBtn.dataset.action) {
          try {
            const actObj = JSON.parse(coachBtn.dataset.action);
            executeCoachAction(routine, draft, rawEx, actObj);
          } catch { /* ignorato */ }
        }
        return;
      }

      const reasonBtn = target.closest(".js-toggle-reasoning");
      if (reasonBtn) {
        const container = reasonBtn.closest(".ex-advice-box, .ex-live-advice");
        const panel = container ? container.querySelector(".ex-reasoning-panel") : null;
        if (panel) {
          const opened = panel.classList.toggle("open");
          reasonBtn.classList.toggle("open", opened);
          reasonBtn.setAttribute("aria-expanded", opened ? "true" : "false");
          const labelSpan = reasonBtn.querySelector("span");
          if (labelSpan) {
            labelSpan.textContent = opened ? "🧠 Chiudi" : "🧠 Spiegazione";
          } else {
            reasonBtn.textContent = opened ? "🧠 Chiudi ▴" : "🧠 Spiegazione ▾";
          }
        }
        return;
      }

      const guideBtn = target.closest(".js-open-methods-guide");
      if (guideBtn) {
        openTrainingMethodsGuideModal();
        return;
      }

      const altBtn = target.closest(".js-coach-alt");
      if (altBtn) {
        const rawEx = routine.exercises.find(x => x.id === altBtn.dataset.exId);
        const cat = state.catalog.find(c => c.id === altBtn.dataset.catId);
        if (rawEx && cat) openAlternativeChoiceModal(routine, draft, rawEx, cat);
        return;
      }

      const maxBtn = target.closest(".js-edit-max-weight");
      if (maxBtn) {
        const rawEx = routine.exercises.find(x => x.id === maxBtn.dataset.exId);
        if (rawEx) openEditMaxWeightModal(routine, draft, rawEx);
        return;
      }

      const permEditBtn = target.closest(".js-edit-ex-perm");
      if (permEditBtn) {
        const rawEx = routine.exercises.find(x => x.id === permEditBtn.dataset.exId);
        if (rawEx) openExerciseModal(routine, rawEx);
        return;
      }

      const stepBtn = target.closest(".js-edit-weight-step");
      if (stepBtn) {
        const rawEx = routine.exercises.find(x => x.id === stepBtn.dataset.exId);
        if (rawEx) openEditWeightStepModal(routine, draft, rawEx);
        return;
      }

      const swapBtn = target.closest(".js-temp-swap-ex");
      if (swapBtn) {
        const rawEx = routine.exercises.find(x => x.id === swapBtn.dataset.exId);
        if (rawEx) openTempSwapExerciseModal(routine, draft, rawEx);
        return;
      }

      const restoreSwapBtn = target.closest(".js-restore-swap-ex");
      if (restoreSwapBtn) {
        const exId = restoreSwapBtn.dataset.exId;
        const rawEx = routine.exercises.find(e => e.id === exId);
        if (rawEx && restoreTempSwapExercise(draft, rawEx)) {
          persist();
          renderTrainView();
          showToast(`Ripristinato ${rawEx.name}`);
        }
      }
    };

    // Aggiungi / rimuovi serie o giro
    listEl.querySelectorAll(".js-add-ss-round").forEach(btn => {
      btn.addEventListener("click", () => {
        [btn.dataset.exA, btn.dataset.exB].forEach(exId => {
          const arr = draft.exercises[exId] || [];
          const prev = arr[arr.length - 1] || { weight: "", reps: "10", rir: "-" };
          arr.push({ weight: prev.weight, reps: prev.reps, rir: prev.rir || "-", done: false });
          draft.exercises[exId] = arr;
        });
        touchDraft(draft);
        persist();
        renderTrainView();
      });
    });

    listEl.querySelectorAll(".js-add-set").forEach(btn => {
      btn.addEventListener("click", () => {
        const exId = btn.dataset.exId;
        const arr = draft.exercises[exId] || [];
        const prev = arr[arr.length - 1] || { weight: "", reps: "10", rir: "-" };
        arr.push({ weight: prev.weight, reps: prev.reps, rir: prev.rir || "-", done: false });
        draft.exercises[exId] = arr;
        touchDraft(draft);
        persist();
        renderTrainView();
      });
    });

    listEl.querySelectorAll(".js-rem-set").forEach(btn => {
      btn.addEventListener("click", () => {
        const exId = btn.dataset.exId;
        const arr = draft.exercises[exId] || [];
        if (arr.length > 1) {
          arr.pop();
          draft.exercises[exId] = arr;
          touchDraft(draft);
          persist();
          renderTrainView();
        }
      });
    });

    renderTrainViewEnd();
  }

  function renderTrainViewEnd() {
    updateTimersUI();
    updateJumpNextFab();
  }

  function handleResetDraft() {
    const routine = state.routines.find(r => r.id === state.activeRoutineId);
    if (!routine) return;
    openModal({
      title: "Azzera Bozza Seduta",
      bodyHtml: `<p style="margin:0; color:var(--text-muted); font-size:0.9rem;">Vuoi ripulire tutte le spunte, i carichi modificati, le note e i timer per <strong>${esc(routine.name)}</strong>?</p>`,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Azzera Bozza",
          className: "btn-danger",
          onClick: () => {
            const undoDraft = cloneJson(state.drafts[routine.id] || null);
            const undoSession = cloneJson(state.activeSession || {});
            delete state.drafts[routine.id];
            T.closeRestTimer();
            T.resetSessionTimer();
            state.activeSession.routineId = null;
            recoveryBannerDismissed = true;
            persist();
            renderRecoveryBanner();
            renderTrainView();
            showToast("Bozza seduta azzerata", "success", 7000, {
              label: "Annulla",
              onClick: () => {
                if (undoDraft) state.drafts[routine.id] = undoDraft;
                state.activeSession = undoSession;
                state.activeSession.routineId = routine.id;
                recoveryBannerDismissed = false;
                persist();
                renderRecoveryBanner();
                renderTrainView();
                showToast("Bozza ripristinata", "success");
              }
            });
          }
        }
      ]
    });
  }

  function handleSaveWorkout() {
    const routine = state.routines.find(r => r.id === state.activeRoutineId);
    if (!routine) return;
    const draft = getOrCreateDraft(routine);

    const completedExercises = [];
    const newPrItems = [];
    let totalSets = 0;
    let totalVolume = 0;
    let best1RM = 0;

    for (const rawEx of routine.exercises) {
      if (isExerciseSkipped(draft, rawEx.id)) continue;
      const ex = getEffectiveExercise(rawEx, draft);
      const doneList = (draft.exercises[rawEx.id] || []).filter(s => s.done);
      if (doneList.length > 0) {
        const histStats = getBestHistoricalStats(ex);
        let exBestOrm = 0;
        let exMaxWeight = 0;

        const setsSaved = doneList.map(s => {
          const w = S.parseNum(s.weight);
          const r = Math.max(0, Math.round(S.parseNum(s.reps)));
          const rir = S.RIR_OPTIONS.includes(s.rir) ? s.rir : "-";
          const warmup = Boolean(s.warmup);
          const orm = warmup ? 0 : S.calcEpley1RM(w, r);
          if (!warmup) {
            totalVolume += w * r;
            totalSets++;
            if (orm > best1RM) best1RM = orm;
            if (orm > exBestOrm) exBestOrm = orm;
            if (w > exMaxWeight) exMaxWeight = w;
          }
          return { weight: w, reps: r, rir, orm, warmup };
        });

        if (histStats.best1RM > 0 && exBestOrm > histStats.best1RM) {
          newPrItems.push(`${ex.name}: 1RM ${formatDec(exBestOrm)} kg (ex ${formatDec(histStats.best1RM)} kg)`);
        } else if (histStats.maxWeight > 0 && exMaxWeight > histStats.maxWeight) {
          newPrItems.push(`${ex.name}: Carico ${formatDec(exMaxWeight)} kg (ex ${formatDec(histStats.maxWeight)} kg)`);
        }

        // Le serie extra aggiunte dal consiglio erano un ponte: quando il carico
        // sale rispetto alla seduta precedente, dalla prossima si torna alle serie base.
        const adviceBaseSets = parseInt(rawEx.adviceBaseSets, 10);
        if (!ex._isTempSwap && adviceBaseSets > 0 && rawEx.sets > adviceBaseSets &&
            histStats.maxWeight > 0 && exMaxWeight > histStats.maxWeight + 0.001) {
          rawEx.sets = adviceBaseSets;
          delete rawEx.adviceBaseSets;
        }

        completedExercises.push({
          catalogId: ex.catalogId,
          name: ex.name,
          muscleGroup: ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus),
          focus: ex.focus,
          sets: setsSaved
        });
      }
    }

    if (Array.isArray(draft.extraCompletedExercises)) {
      draft.extraCompletedExercises.forEach(extraEx => {
        const setsSaved = (extraEx.sets || []).map(s => {
          const w = S.parseNum(s.weight);
          const r = Math.max(0, Math.round(S.parseNum(s.reps)));
          const rir = S.RIR_OPTIONS.includes(s.rir) ? s.rir : "-";
          const warmup = Boolean(s.warmup);
          const orm = warmup ? 0 : (s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(w, r));
          if (!warmup) {
            totalVolume += w * r;
            totalSets++;
            if (orm > best1RM) best1RM = orm;
          }
          return { weight: w, reps: r, rir, orm, warmup };
        });
        if (setsSaved.length > 0) {
          completedExercises.push({
            catalogId: extraEx.catalogId,
            name: extraEx.name,
            muscleGroup: extraEx.muscleGroup || S.inferMuscleGroup(extraEx.name, extraEx.focus),
            focus: extraEx.focus || "Ipertrofia",
            sets: setsSaved
          });
        }
      });
    }

    if (completedExercises.length === 0) {
      showToast("Spunta almeno una serie prima di salvare!", "danger");
      return;
    }

    const resumedTarget = draft.resumedFromSessionId
      ? state.history.find(s => s.id === draft.resumedFromSessionId)
      : null;

    const noteText = (draft.note || "").trim();
    const initialDurationSec = T.getSessionElapsedSec();
    const initH = Math.floor(initialDurationSec / 3600);
    const initM = Math.floor((initialDurationSec % 3600) / 60);
    const defaultDt = splitDateAndTimeLocal(
      resumedTarget ? (draft.resumedFromDateISO || resumedTarget.dateISO) : new Date().toISOString()
    );
    const prHtml = newPrItems.length > 0 ? `
      <div class="pr-summary-box">
        <div style="font-weight:800; margin-bottom:4px;">🏆 Nuovi Record Personali battuti!</div>
        <ul style="margin:0; padding-left:16px;">
          ${newPrItems.map(line => `<li>${esc(line)}</li>`).join("")}
        </ul>
      </div>
    ` : "";

    const commitWorkoutSave = saveMode => {
      const undoSnapshot = {
        history: cloneJson(state.history),
        drafts: cloneJson(state.drafts),
        activeRoutineId: state.activeRoutineId,
        activeSession: cloneJson(state.activeSession || {}),
        selectedCalendarDateKey,
        recoveryBannerDismissed
      };
      const hVal = Math.max(0, Math.round(S.parseNum(document.getElementById("mSaveDurH").value)));
      const mVal = Math.max(0, Math.round(S.parseNum(document.getElementById("mSaveDurM").value)));
      const editedDurationSec = hVal * 3600 + mVal * 60;
      const fallbackISO = (saveMode === "update" && resumedTarget)
        ? resumedTarget.dateISO
        : new Date().toISOString();
      const dateISO = combineDateAndTimeToISO(
        document.getElementById("mSaveDate").value,
        document.getElementById("mSaveTime").value,
        fallbackISO
      );
      if (draft.pendingDefaultWeight) {
        routine.exercises.forEach(ex => {
          if (draft.tempSwaps && draft.tempSwaps[ex.id]) return;
          const pw = draft.pendingDefaultWeight[ex.id];
          if (pw && pw > 0) ex.defaultWeight = pw;
        });
      }
      if (saveMode === "update" && resumedTarget) {
        resumedTarget.dateISO = dateISO;
        resumedTarget.routineId = routine.id;
        resumedTarget.routineName = routine.name;
        resumedTarget.durationSec = editedDurationSec;
        resumedTarget.totalSets = totalSets;
        resumedTarget.totalVolume = Math.round(totalVolume);
        resumedTarget.best1RM = best1RM;
        resumedTarget.note = noteText;
        resumedTarget.exercises = completedExercises;
      } else {
        state.history.unshift({
          id: S.uid("sess"),
          dateISO,
          routineId: routine.id,
          routineName: routine.name,
          durationSec: editedDurationSec,
          totalSets,
          totalVolume: Math.round(totalVolume),
          best1RM,
          note: noteText,
          exercises: completedExercises
        });
      }
      selectedCalendarDateKey = toLocalDateKey(dateISO) || selectedCalendarDateKey;
      delete state.drafts[routine.id];
      T.closeRestTimer();
      T.resetSessionTimer();
      state.activeSession.routineId = null;
      recoveryBannerDismissed = true;

      let nextCycleRoutine = null;
      if (!(saveMode === "update" && resumedTarget)) {
        const nextId = getNextRoutineIdInCycle(routine.id);
        if (nextId) {
          state.activeRoutineId = nextId;
          nextCycleRoutine = state.routines.find(r => r.id === nextId) || null;
        }
      }

      persist();
      flushExternalAutoSync();
      renderRecoveryBanner();
      renderTrainView();
      const saveMsg = saveMode === "update" && resumedTarget
        ? "Seduta aggiornata nello storico!"
        : (nextCycleRoutine
          ? `Allenamento salvato! Prossima nel ciclo: ${nextCycleRoutine.name}`
          : "Allenamento salvato nello storico!");
      showToast(saveMsg, "success", 7000, {
        label: "Annulla",
        onClick: () => {
          state.history = undoSnapshot.history;
          state.drafts = undoSnapshot.drafts;
          state.activeRoutineId = undoSnapshot.activeRoutineId;
          state.activeSession = undoSnapshot.activeSession;
          selectedCalendarDateKey = undoSnapshot.selectedCalendarDateKey;
          recoveryBannerDismissed = undoSnapshot.recoveryBannerDismissed;
          T.closeRestTimer();
          persist();
          renderRecoveryBanner();
          renderCurrentTab();
          showToast("Salvataggio annullato: bozza seduta ripristinata", "success");
        }
      });
    };

    const modalButtons = resumedTarget
      ? [
          { label: "Annulla", className: "btn-secondary" },
          { label: "Salva come Nuova", className: "btn-secondary", onClick: () => commitWorkoutSave("new") },
          { label: "Aggiorna Seduta", className: "btn-success", onClick: () => commitWorkoutSave("update") }
        ]
      : [
          { label: "Annulla", className: "btn-secondary" },
          { label: "Salva Seduta", className: "btn-success", onClick: () => commitWorkoutSave("new") }
        ];

    openModal({
      title: resumedTarget ? `Salva / Aggiorna · ${formatDateIT(resumedTarget.dateISO)}` : "Salva Allenamento",
      bodyHtml: `
        <p style="margin-top:0; color:var(--text-muted); font-size:0.9rem;">
          ${resumedTarget
            ? "Stai continuando una seduta riaperta: puoi aggiornarla oppure salvarla come nuova seduta separata."
            : "Confermi il salvataggio della seduta? Puoi anche correggere durata e orario prima di salvare."}
        </p>
        <div class="card" style="background:var(--bg); margin-bottom:12px;">
          <div style="font-weight:800; margin-bottom:8px;">${esc(routine.name)}</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:0.85rem;">
            <div>Esercizi: <strong>${completedExercises.length}</strong></div>
            <div>Serie allenanti: <strong>${totalSets}</strong></div>
            <div>Volume: <strong>${formatInt(totalVolume)} kg</strong></div>
            <div>Miglior 1RM: <strong>${best1RM > 0 ? formatDec(best1RM) + " kg" : "—"}</strong></div>
          </div>
          ${prHtml}
          ${noteText ? `<div class="session-note-highlight" style="margin:10px 0 0;">📝 ${esc(noteText)}</div>` : ""}
        </div>

        <div class="form-row-2" style="margin-bottom:10px;">
          <div>
            <label class="form-label" for="mSaveDurH">Durata — Ore</label>
            <input id="mSaveDurH" class="input-field" type="number" min="0" max="12" step="1" inputmode="numeric" value="${initH}" />
          </div>
          <div>
            <label class="form-label" for="mSaveDurM">Minuti</label>
            <input id="mSaveDurM" class="input-field" type="number" min="0" max="59" step="1" inputmode="numeric" value="${initM}" />
          </div>
        </div>
        <div class="duration-chips-row" style="margin-bottom:12px;">
          <button type="button" class="duration-chip-btn js-save-dur-chip" data-min="45">45m</button>
          <button type="button" class="duration-chip-btn js-save-dur-chip" data-min="60">1h</button>
          <button type="button" class="duration-chip-btn js-save-dur-chip" data-min="75">1h 15m</button>
          <button type="button" class="duration-chip-btn js-save-dur-chip" data-min="90">1h 30m</button>
          <button type="button" class="duration-chip-btn js-save-dur-chip" data-min="120">2h</button>
        </div>
        <div class="form-row-2" style="margin-bottom:0;">
          <div>
            <span class="form-label">📅 Data seduta</span>
            <input id="mSaveDate" type="hidden" value="${esc(defaultDt.date)}" />
            <button type="button" class="picker-trigger-btn js-pick-date-btn" data-target-input="mSaveDate" style="min-height:44px; padding:8px 11px; font-size:0.84rem;">
              <span class="picker-trigger-text">${esc(formatDateButtonLabel(defaultDt.date))}</span>
              <span class="picker-trigger-chevron">▾</span>
            </button>
          </div>
          <div>
            <span class="form-label">🕒 Ora fine seduta</span>
            <input id="mSaveTime" type="hidden" value="${esc(defaultDt.time)}" />
            <button type="button" class="picker-trigger-btn js-pick-time-btn" data-target-input="mSaveTime" style="min-height:44px; padding:8px 11px; font-size:0.88rem;">
              <span class="picker-trigger-text">${esc(defaultDt.time)}</span>
              <span class="picker-trigger-chevron">▾</span>
            </button>
          </div>
        </div>
      `,
      buttons: modalButtons
    });

    document.querySelectorAll(".js-save-dur-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        const totMin = parseInt(btn.dataset.min, 10) || 60;
        const hEl = document.getElementById("mSaveDurH");
        const mEl = document.getElementById("mSaveDurM");
        if (hEl) hEl.value = String(Math.floor(totMin / 60));
        if (mEl) mEl.value = String(totMin % 60);
      });
    });
  }

  function openEditActiveSessionDurationModal(routineId) {
    const currSec = T.getSessionElapsedSec();
    const currH = Math.floor(currSec / 3600);
    const currM = Math.floor((currSec % 3600) / 60);

    openModal({
      title: "Modifica Durata Seduta",
      bodyHtml: `
        <p style="margin-top:0; color:var(--text-muted); font-size:0.88rem;">
          Imposta manualmente il tempo trascorso (utile se hai dimenticato di fermare o avviare il timer).
        </p>
        <div class="form-row-2" style="margin-bottom:10px;">
          <div>
            <label class="form-label" for="mActDurH">Ore</label>
            <input id="mActDurH" class="input-field" type="number" min="0" max="12" step="1" inputmode="numeric" value="${currH}" />
          </div>
          <div>
            <label class="form-label" for="mActDurM">Minuti</label>
            <input id="mActDurM" class="input-field" type="number" min="0" max="59" step="1" inputmode="numeric" value="${currM}" />
          </div>
        </div>
        <div class="duration-chips-row">
          <button type="button" class="duration-chip-btn js-act-dur-chip" data-min="45">45m</button>
          <button type="button" class="duration-chip-btn js-act-dur-chip" data-min="60">1h</button>
          <button type="button" class="duration-chip-btn js-act-dur-chip" data-min="75">1h 15m</button>
          <button type="button" class="duration-chip-btn js-act-dur-chip" data-min="90">1h 30m</button>
          <button type="button" class="duration-chip-btn js-act-dur-chip" data-min="120">2h</button>
        </div>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Applica durata",
          className: "btn-success",
          onClick: () => {
            const h = Math.max(0, Math.round(S.parseNum(document.getElementById("mActDurH").value)));
            const m = Math.max(0, Math.round(S.parseNum(document.getElementById("mActDurM").value)));
            const nextSec = h * 3600 + m * 60;
            T.setSessionElapsedSec(nextSec, routineId);
            updateTimersUI();
            showToast(`Durata seduta impostata a ${formatDuration(nextSec)}`, "success");
          }
        }
      ]
    });

    document.querySelectorAll(".js-act-dur-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        const totMin = parseInt(btn.dataset.min, 10) || 60;
        const hEl = document.getElementById("mActDurH");
        const mEl = document.getElementById("mActDurM");
        if (hEl) hEl.value = String(Math.floor(totMin / 60));
        if (mEl) mEl.value = String(totMin % 60);
      });
    });
  }

  /* ========================================================================
     SEZIONE 2: TAB "GESTISCI" (SUPERSERIE CATENA, RIORDINO ATOMICO, CATALOGO)
     ======================================================================== */
  function renderManageView() {
    const selectEl = document.getElementById("manageRoutineSelect");
    const subEl = document.getElementById("manageRoutineSubtitle");
    const countEl = document.getElementById("manageExCount");
    const listEl = document.getElementById("manageExercisesList");

    ensureValidRoutineIds();

    selectEl.innerHTML = state.routines.map(r =>
      `<option value="${esc(r.id)}" ${r.id === state.manageRoutineId ? "selected" : ""}>${esc(r.name)}</option>`
    ).join("");

    const routine = state.routines.find(r => r.id === state.manageRoutineId);
    if (!routine) {
      subEl.textContent = "";
      countEl.textContent = "0 esercizi";
      listEl.innerHTML = `<div class="card empty-state">Nessuna scheda disponibile.</div>`;
      return;
    }

    subEl.textContent = routine.subtitle || "Nessun sottotitolo impostato";
    countEl.textContent = `${routine.exercises.length} esercizi`;

    const cycleStatusEl = document.getElementById("manageCycleStatus");
    if (cycleStatusEl) {
      const validIds = getValidCycleIds();
      if (state.prefs.routineCycleEnabled && validIds.length >= 2) {
        const chain = validIds.map(id => {
          const rr = state.routines.find(x => x.id === id);
          return rr ? rr.name : "";
        }).filter(Boolean).join(" → ");
        cycleStatusEl.innerHTML = `<span style="color:#7dd3fc; font-weight:700;">🔁 Ciclo attivo:</span> ${esc(chain)}`;
      } else {
        cycleStatusEl.textContent = "Ciclo automatico disattivato (opzionale)";
      }
    }

    if (!routine.exercises.length) {
      listEl.innerHTML = `<div class="card empty-state">Scheda vuota. Tocca <strong>+ Esercizio</strong> per iniziare.</div>`;
      return;
    }

    const groups = groupRoutineExercises(routine.exercises);

    let html = "";
    groups.forEach((grp, gIdx) => {
      const isFirstBlock = gIdx === 0;
      const isLastBlock = gIdx === groups.length - 1;

      if (grp.type === "superset") {
        const [exA, exB] = grp.items;
        const [iA, iB] = grp.indices;
        html += `
          <div class="manage-ss-wrapper">
            <div class="manage-ss-header">
              <span class="badge badge-ss">🔗 SUPERSERIE ACCORPATA · ${iA + 1} + ${iB + 1}</span>
              <div class="manage-ex-order">
                <button type="button" class="btn-icon js-blk-up" data-gidx="${gIdx}" ${isFirstBlock ? "disabled" : ""} aria-label="Sposta superserie su">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>
                </button>
                <button type="button" class="btn-icon js-blk-down" data-gidx="${gIdx}" ${isLastBlock ? "disabled" : ""} aria-label="Sposta superserie giù">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </button>
              </div>
            </div>
            ${renderManageExCardInner(routine, exA, iA, false, true)}
            <div class="chain-connector-row">
              <button type="button" class="btn-chain linked js-unlink-ss" data-gid="${esc(grp.groupId)}">
                🔗 Scollega Superserie
              </button>
            </div>
            ${renderManageExCardInner(routine, exB, iB, false, true)}
          </div>
        `;
      } else {
        const ex = grp.item;
        const nextGrp = groups[gIdx + 1];
        html += renderManageExCardInner(routine, ex, grp.index, true, false, gIdx, isFirstBlock, isLastBlock);

        // Bottone rapido catena tra due esercizi singoli adiacenti
        if (nextGrp && nextGrp.type === "single") {
          html += `
            <div class="chain-connector-row">
              <button type="button" class="btn-chain js-link-ss" data-idx-a="${grp.index}" data-idx-b="${nextGrp.index}">
                🔗 Collega in Superserie
              </button>
            </div>
          `;
        }
      }
    });

    listEl.innerHTML = html;

    // Riordino a blocchi atomici (così una superserie si sposta sempre insieme)
    listEl.querySelectorAll(".js-blk-up").forEach(btn => {
      btn.addEventListener("click", () => {
        const gIdx = parseInt(btn.dataset.gidx, 10);
        if (gIdx > 0) {
          const moved = groups.splice(gIdx, 1)[0];
          groups.splice(gIdx - 1, 0, moved);
          routine.exercises = groups.flatMap(g => (g.type === "superset" ? g.items : [g.item]));
          persist();
          renderManageView();
        }
      });
    });

    listEl.querySelectorAll(".js-blk-down").forEach(btn => {
      btn.addEventListener("click", () => {
        const gIdx = parseInt(btn.dataset.gidx, 10);
        if (gIdx < groups.length - 1) {
          const moved = groups.splice(gIdx, 1)[0];
          groups.splice(gIdx + 1, 0, moved);
          routine.exercises = groups.flatMap(g => (g.type === "superset" ? g.items : [g.item]));
          persist();
          renderManageView();
        }
      });
    });

    // Collega / Scollega superserie
    listEl.querySelectorAll(".js-link-ss").forEach(btn => {
      btn.addEventListener("click", () => {
        const iA = parseInt(btn.dataset.idxA, 10);
        const iB = parseInt(btn.dataset.idxB, 10);
        const exA = routine.exercises[iA];
        const exB = routine.exercises[iB];
        if (!exA || !exB) return;
        const gid = S.uid("ss");
        exA.supersetGroupId = gid;
        exB.supersetGroupId = gid;
        if ((parseInt(exA.restSec, 10) || 0) <= 30 && (parseInt(exB.restSec, 10) || 0) > 30) {
          exA.restSec = exB.restSec;
        }
        persist();
        renderManageView();
        showToast("Superserie collegata!", "success");
      });
    });

    listEl.querySelectorAll(".js-unlink-ss").forEach(btn => {
      btn.addEventListener("click", () => {
        const gid = btn.dataset.gid;
        routine.exercises.forEach(e => {
          if (e.supersetGroupId === gid) e.supersetGroupId = null;
        });
        persist();
        renderManageView();
        showToast("Superserie scollegata");
      });
    });

    // Azioni singolo esercizio
    listEl.querySelectorAll(".js-edit-ex").forEach(btn => {
      btn.addEventListener("click", () => {
        const ex = routine.exercises.find(e => e.id === btn.dataset.id);
        if (ex) openExerciseModal(routine, ex);
      });
    });

    listEl.querySelectorAll(".js-dup-ex").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = routine.exercises.findIndex(e => e.id === btn.dataset.id);
        if (idx === -1) return;
        const orig = routine.exercises[idx];

        // Crea una nuova variante anche nel catalogo così è tracciabile separatamente se desiderato
        const newCat = {
          id: S.uid("cat"),
          name: `${orig.name} (Variante)`,
          muscleGroup: orig.muscleGroup || "Altro",
          defaultRestSec: orig.restSec || 90,
          defaultStimulus: orig.stimulus || "Ipertrofia",
          note: orig.note || ""
        };
        state.catalog.push(newCat);

        const copy = Object.assign({}, orig, {
          id: S.uid("ex"),
          catalogId: newCat.id,
          name: newCat.name,
          supersetGroupId: null
        });

        // Inserisce subito dopo l'eventuale blocco superserie per non spezzare una coppia esistente
        let insertAt = idx + 1;
        if (orig.supersetGroupId && routine.exercises[idx + 1] && routine.exercises[idx + 1].supersetGroupId === orig.supersetGroupId) {
          insertAt = idx + 2;
        }
        routine.exercises.splice(insertAt, 0, copy);
        persist();
        renderManageView();
        showToast("Variante duplicata in scheda e catalogo!", "success");
      });
    });

    listEl.querySelectorAll(".js-move-ex").forEach(btn => {
      btn.addEventListener("click", () => {
        const ex = routine.exercises.find(e => e.id === btn.dataset.id);
        if (ex) openTransferModal(routine, ex);
      });
    });

    listEl.querySelectorAll(".js-del-ex").forEach(btn => {
      btn.addEventListener("click", () => {
        const ex = routine.exercises.find(e => e.id === btn.dataset.id);
        if (!ex) return;
        openModal({
          title: "Elimina Esercizio",
          bodyHtml: `<p style="margin:0; color:var(--text-muted);">Eliminare <strong>${esc(ex.name)}</strong> dalla scheda <strong>${esc(routine.name)}</strong>?</p>`,
          buttons: [
            { label: "Annulla", className: "btn-secondary" },
            {
              label: "Elimina",
              className: "btn-danger",
              onClick: () => {
                if (ex.supersetGroupId) {
                  routine.exercises.forEach(e => {
                    if (e.supersetGroupId === ex.supersetGroupId) e.supersetGroupId = null;
                  });
                }
                routine.exercises = routine.exercises.filter(e => e.id !== ex.id);
                if (state.drafts[routine.id] && state.drafts[routine.id].exercises) {
                  delete state.drafts[routine.id].exercises[ex.id];
                }
                persist();
                renderManageView();
                showToast("Esercizio eliminato");
              }
            }
          ]
        });
      });
    });
  }

  function renderManageExCardInner(routine, ex, idx, showOrderBtns, inSuperset, gIdx, isFirstBlock, isLastBlock) {
    return `
      <div class="manage-ex-card ${inSuperset ? "manage-ex-inner" : ""}">
        <div class="manage-ex-top">
          <div>
            <div style="font-weight:800; font-size:0.96rem; margin-bottom:4px;">${idx + 1}. ${esc(ex.name)}</div>
            <div class="ex-badges" style="margin-bottom:5px;">
              <span class="badge ${getFocusBadgeClass(ex.focus)}">${esc(ex.focus)}</span>
              <span class="badge badge-muscle">${esc(ex.muscleGroup || "Altro")}</span>
              ${S.getExerciseMaxWeight(ex) > 0 ? `<span class="badge badge-max-weight">🏋️ Max ${formatDec(S.getExerciseMaxWeight(ex))} kg</span>` : ""}
            </div>
            <div style="font-size:0.78rem; color:var(--text-muted);">
              ${ex.sets} × ${esc(ex.repsTarget)} · Base: ${ex.defaultWeight > 0 ? formatDec(ex.defaultWeight) + " kg" : "Da calibrare"} · Rec: ${ex.restSec}s
            </div>
            ${ex.note ? `<div style="font-size:0.75rem; color:#fde68a; margin-top:4px;">Nota: ${esc(ex.note)}</div>` : ""}
          </div>
          ${showOrderBtns ? `
            <div class="manage-ex-order">
              <button type="button" class="btn-icon js-blk-up" data-gidx="${gIdx}" ${isFirstBlock ? "disabled" : ""} aria-label="Sposta su">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>
              </button>
              <button type="button" class="btn-icon js-blk-down" data-gidx="${gIdx}" ${isLastBlock ? "disabled" : ""} aria-label="Sposta giù">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
            </div>
          ` : ""}
        </div>
        <div class="manage-ex-bottom">
          <button type="button" class="btn btn-secondary btn-sm js-edit-ex" data-id="${esc(ex.id)}">Modifica</button>
          <button type="button" class="btn btn-secondary btn-sm js-dup-ex" data-id="${esc(ex.id)}">Duplica</button>
          <button type="button" class="btn btn-secondary btn-sm js-move-ex" data-id="${esc(ex.id)}" ${state.routines.length < 2 ? "disabled" : ""}>Sposta in...</button>
          <button type="button" class="btn btn-danger btn-sm js-del-ex" data-id="${esc(ex.id)}">Elimina</button>
        </div>
      </div>
    `;
  }

  /* ========================================================================
     MODALI ESERCIZIO & CATALOGO PERSISTENTE
     ======================================================================== */
  function openExerciseModal(routine, existingEx) {
    const isEdit = Boolean(existingEx);
    const currentFocus = existingEx ? (existingEx.focus || "Ipertrofia") : "Ipertrofia";
    const sortedCat = state.catalog.slice().sort((a, b) => a.name.localeCompare(b.name, "it"));
    const initMuscle = existingEx ? existingEx.muscleGroup : "Altro";
    const initName = existingEx ? existingEx.name : "";
    const initStep = existingEx ? S.getExerciseWeightStep(existingEx) : S.getExerciseWeightStep(initMuscle, initName);
    const initMaxWeight = existingEx ? S.getExerciseMaxWeight(existingEx) : null;

    openModal({
      title: isEdit ? "Modifica Esercizio" : "Aggiungi Esercizio",
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="mCatSearch">Cerca nel catalogo esercizi</label>
          <input id="mCatSearch" class="input-field" type="search" placeholder="Es. Chest, Lat, Curl..." style="margin-bottom:8px;" />
          <label class="form-label" for="mCatSelect">${isEdit ? "Cambia o collega esercizio dal catalogo" : "Seleziona dal catalogo"}</label>
          <select id="mCatSelect" class="select-field">
            <option value="__custom__">${isEdit ? "✍️ Mantieni / Personalizza esercizio" : "+ Crea nuovo esercizio nel catalogo"}</option>
            ${sortedCat.map(c => `<option value="${esc(c.id)}" ${existingEx && existingEx.catalogId === c.id ? "selected" : ""}>${esc(c.name)} (${esc(c.muscleGroup)})</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="mExName">Nome esercizio *</label>
          <input id="mExName" class="input-field" type="text" value="${esc(initName)}" placeholder="Es. Chest Press Orizzontale" />
        </div>
        <div class="form-group">
          <label class="form-label" for="mExMuscle">Gruppo muscolare</label>
          <select id="mExMuscle" class="select-field">
            ${S.MUSCLE_GROUPS.map(mg => `<option value="${esc(mg)}" ${initMuscle === mg ? "selected" : ""}>${esc(mg)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Stimolo (adatta automaticamente serie, reps, carico e recupero)</label>
          <input id="mExFocus" type="hidden" value="${esc(currentFocus)}" />
          <div class="modal-stim-grid" role="group" aria-label="Selettore stimolo esercizio">
            <button type="button" class="modal-stim-pill ${currentFocus === "Forza" ? "active-forza" : ""} js-m-stim" data-stim="Forza">
              <strong>Forza</strong>
              <span>4 serie · 4–6</span>
            </button>
            <button type="button" class="modal-stim-pill ${currentFocus === "Ipertrofia" ? "active-iper" : ""} js-m-stim" data-stim="Ipertrofia">
              <strong>Ipertrofia</strong>
              <span>3 serie · 8–12</span>
            </button>
            <button type="button" class="modal-stim-pill ${currentFocus === "Core" ? "active-core" : ""} js-m-stim" data-stim="Core">
              <strong>Core</strong>
              <span>3 serie · 12–15</span>
            </button>
          </div>
        </div>
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="mExSets">Serie</label>
            <input id="mExSets" class="input-field" type="number" min="1" max="12" inputmode="numeric" value="${existingEx ? existingEx.sets : 3}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="mExReps">Target Reps</label>
            <input id="mExReps" class="input-field" type="text" value="${esc(existingEx ? existingEx.repsTarget : "8–12")}" placeholder="Es. 8–12" />
          </div>
        </div>
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="mExWeight">Carico partenza (<span id="mExStepHint">±${initStep} kg</span>)</label>
            ${renderWeightStepperHtml({
              inputId: "mExWeight",
              inputClass: "",
              value: existingEx ? existingEx.defaultWeight : 0,
              placeholder: "0",
              stepDelta: initStep,
              ariaLabel: "Carico partenza in kg"
            })}
          </div>
          <div class="form-group">
            <label class="form-label" for="mExRest">Recupero (secondi)</label>
            <input id="mExRest" class="input-field" type="number" min="10" step="5" inputmode="numeric" value="${existingEx ? existingEx.restSec : 90}" />
          </div>
        </div>
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="mExMethod">Metodo progressione</label>
            <select id="mExMethod" class="select-field">
              ${Object.values(S.TRAINING_METHODS).map(m => `<option value="${esc(m.id)}" ${(existingEx && existingEx.progressionMethod ? existingEx.progressionMethod : "auto") === m.id ? "selected" : ""}>${esc(m.shortLabel)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="mExWeightStep">Incremento + / − (kg)</label>
            <input id="mExWeightStep" class="input-field" type="text" inputmode="decimal" value="${existingEx && existingEx.weightStep > 0 ? esc(weightInputValue(existingEx.weightStep)) : ""}" placeholder="Auto (${initStep} kg)" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="mExMaxWeight">Peso massimo macchina (kg)</label>
          <input id="mExMaxWeight" class="input-field" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${initMaxWeight > 0 ? esc(weightInputValue(initMaxWeight)) : ""}" placeholder="Vuoto = nessun limite" />
          <div style="font-size:0.72rem; color:var(--text-muted); margin-top:4px;">Raggiunto il massimo, GymCoach non propone aumenti oltre il limite e consiglia Ipertrofia o un esercizio alternativo stesso muscolo. Vuoto = nessun limite.</div>
        </div>
        <div class="form-group">
          <label class="form-label" for="mExNote">Nota fissa (opzionale)</label>
          <input id="mExNote" class="input-field" type="text" value="${esc(existingEx ? existingEx.note : "")}" placeholder="Es. Testa i 90 kg, presa neutra..." />
        </div>
        ${isEdit ? `
          <label class="checkbox-inline" style="margin-bottom:0;">
            <input id="mExSyncCat" type="checkbox" checked />
            <span style="font-size:0.84rem;">Se modifichi questo esercizio, aggiorna anche catalogo e storico</span>
          </label>
        ` : ""}
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: isEdit ? "Salva Modifiche" : "Aggiungi",
          className: "btn-primary",
          onClick: () => {
            const name = document.getElementById("mExName").value.trim();
            if (!name) {
              showToast("Inserisci il nome dell'esercizio", "danger");
              return true;
            }
            const muscleGroup = document.getElementById("mExMuscle").value;
            const focus = document.getElementById("mExFocus").value || "Ipertrofia";
            const stimulus = focus === "Forza" ? "Forza" : "Ipertrofia";
            const sets = Math.max(1, Math.min(12, Math.round(S.parseNum(document.getElementById("mExSets").value)) || 3));
            const repsTarget = document.getElementById("mExReps").value.trim() || "8–12";
            const defaultWeight = S.parseNum(document.getElementById("mExWeight").value);
            const restSec = Math.max(10, Math.round(S.parseNum(document.getElementById("mExRest").value)) || 90);
            const progressionMethod = (document.getElementById("mExMethod") && S.TRAINING_METHODS[document.getElementById("mExMethod").value])
              ? document.getElementById("mExMethod").value
              : "auto";
            const customStepRaw = document.getElementById("mExWeightStep") ? S.parseNum(document.getElementById("mExWeightStep").value) : 0;
            const customWeightStep = customStepRaw > 0 ? Math.round(customStepRaw * 100) / 100 : null;
            const maxWeightInput = document.getElementById("mExMaxWeight");
            const parsedMax = parseMaxWeightInputValue(maxWeightInput ? maxWeightInput.value : "");
            if (!parsedMax.valid) {
              showToast("Inserisci un peso massimo valido (kg) oppure lascia vuoto", "danger");
              return true;
            }
            const maxWeight = parsedMax.value;
            const note = document.getElementById("mExNote").value.trim();
            const catSelVal = document.getElementById("mCatSelect").value;

            if (isEdit) {
              const prevCatalogId = existingEx.catalogId;
              const switchedCatalog = catSelVal !== "__custom__" && catSelVal !== prevCatalogId;
              const syncCat = Boolean(document.getElementById("mExSyncCat") && document.getElementById("mExSyncCat").checked);
              let nextCatalogId = prevCatalogId;

              if (catSelVal !== "__custom__") {
                nextCatalogId = catSelVal;
              } else if (prevCatalogId && syncCat) {
                nextCatalogId = prevCatalogId;
              } else if (!nextCatalogId || S.normalizeName(name) !== S.normalizeName(existingEx.name)) {
                const matchByName = state.catalog.find(c => S.normalizeName(c.name) === S.normalizeName(name));
                if (matchByName) {
                  nextCatalogId = matchByName.id;
                } else {
                  const createdCat = {
                    id: S.uid("cat"),
                    name,
                    muscleGroup,
                    defaultRestSec: restSec,
                    defaultStimulus: stimulus,
                    note
                  };
                  if (maxWeight != null) createdCat.maxWeight = maxWeight;
                  state.catalog.push(createdCat);
                  nextCatalogId = createdCat.id;
                }
              }

              const prevCustomStep = existingEx.weightStep != null ? existingEx.weightStep : null;
              const prevSets = parseInt(existingEx.sets, 10) || 0;
              Object.assign(existingEx, {
                catalogId: nextCatalogId,
                name,
                muscleGroup,
                focus,
                stimulus,
                progressionMethod,
                weightStep: customWeightStep,
                maxWeight,
                sets,
                repsTarget,
                defaultWeight,
                restSec,
                note
              });
              if (sets !== prevSets) delete existingEx.adviceBaseSets;
              if (customWeightStep !== null || prevCustomStep !== null) {
                S.syncExerciseWeightStep(state, existingEx, customWeightStep);
              }
              if (syncCat) {
                S.syncExerciseMaxWeight(state, existingEx, maxWeight);
              }

              if (!switchedCatalog && syncCat && existingEx.catalogId) {
                const catEntry = state.catalog.find(c => c.id === existingEx.catalogId);
                if (catEntry) {
                  catEntry.name = name;
                  catEntry.muscleGroup = muscleGroup;
                  catEntry.defaultRestSec = restSec;
                  catEntry.defaultStimulus = stimulus;
                  catEntry.maxWeight = maxWeight;
                  catEntry.note = note;
                  S.syncCatalogItemReferences(state, catEntry);
                }
              }

              const draft = state.drafts[routine.id];
              if (draft && draft.tempSwaps && draft.tempSwaps[existingEx.id]) {
                delete draft.tempSwaps[existingEx.id];
              }
              if (draft && Array.isArray(draft.exercises[existingEx.id])) {
                const arr = draft.exercises[existingEx.id];
                const defaultReps = S.extractTargetRepsDefault(repsTarget);
                while (arr.length < sets) {
                  const last = arr[arr.length - 1] || {
                    weight: defaultWeight > 0 ? String(defaultWeight) : "",
                    reps: String(defaultReps),
                    rir: "-"
                  };
                  arr.push({ weight: last.weight, reps: last.reps, rir: last.rir || "-", done: false });
                }
                if (arr.length > sets) {
                  draft.exercises[existingEx.id] = arr.slice(0, sets);
                }
                draft.exercises[existingEx.id].forEach(s => {
                  if (!s.done) {
                    if (defaultWeight > 0 || switchedCatalog) {
                      s.weight = defaultWeight > 0 ? String(defaultWeight) : "";
                    }
                    s.reps = String(defaultReps);
                  }
                });
              }
              showToast("Esercizio aggiornato!", "success");
            } else {
              let catalogId = null;
              if (catSelVal !== "__custom__") {
                catalogId = catSelVal;
              } else {
                const existingSame = state.catalog.find(c => S.normalizeName(c.name) === S.normalizeName(name));
                if (existingSame) {
                  catalogId = existingSame.id;
                } else {
                  const newCat = {
                    id: S.uid("cat"),
                    name,
                    muscleGroup,
                    defaultRestSec: restSec,
                    defaultStimulus: stimulus,
                    note
                  };
                  if (maxWeight != null) newCat.maxWeight = maxWeight;
                  state.catalog.push(newCat);
                  catalogId = newCat.id;
                }
              }

              const createdEx = {
                id: S.uid("ex"),
                catalogId,
                name,
                muscleGroup,
                focus,
                stimulus,
                progressionMethod,
                weightStep: customWeightStep,
                maxWeight,
                sets,
                repsTarget,
                defaultWeight,
                restSec,
                supersetGroupId: null,
                note
              };
              routine.exercises.push(createdEx);
              if (customWeightStep !== null) {
                S.syncExerciseWeightStep(state, createdEx, customWeightStep);
              }
              showToast("Esercizio aggiunto!", "success");
            }
            persist();
            renderManageView();
            if (currentTab === "train") renderTrainView();
          }
        }
      ]
    });

    const searchIn = document.getElementById("mCatSearch");
    const catSel = document.getElementById("mCatSelect");
    const nameIn = document.getElementById("mExName");
    const muscleSel = document.getElementById("mExMuscle");
    const focusInput = document.getElementById("mExFocus");
    const setsIn = document.getElementById("mExSets");
    const repsIn = document.getElementById("mExReps");
    const weightIn = document.getElementById("mExWeight");
    const weightStepIn = document.getElementById("mExWeightStep");
    const maxWeightIn = document.getElementById("mExMaxWeight");
    const restIn = document.getElementById("mExRest");
    const noteIn = document.getElementById("mExNote");
    const stepHint = document.getElementById("mExStepHint");
    const modalBody = document.getElementById("modalBody");

    function updateModalWeightStepUI() {
      const customStepVal = weightStepIn ? S.parseNum(weightStepIn.value) : 0;
      const nextStep = customStepVal > 0
        ? Math.round(customStepVal * 100) / 100
        : S.getExerciseWeightStep(muscleSel.value, nameIn.value);
      if (stepHint) stepHint.textContent = `±${formatDec(nextStep)} kg`;
      const stepper = weightIn ? weightIn.closest(".weight-stepper") : null;
      if (stepper) {
        stepper.dataset.step = String(nextStep);
        const minusBtn = stepper.querySelector(".minus");
        const plusBtn = stepper.querySelector(".plus");
        if (minusBtn) {
          minusBtn.dataset.delta = `-${nextStep}`;
          minusBtn.querySelector("small").textContent = formatDec(nextStep);
        }
        if (plusBtn) {
          plusBtn.dataset.delta = String(nextStep);
          plusBtn.querySelector("small").textContent = formatDec(nextStep);
        }
      }
    }

    function setModalStimulusPills(stim) {
      focusInput.value = stim;
      modalBody.querySelectorAll(".js-m-stim").forEach(btn => {
        const s = btn.dataset.stim;
        btn.classList.remove("active-forza", "active-iper", "active-core");
        if (s === stim) {
          btn.classList.add(s === "Forza" ? "active-forza" : s === "Core" ? "active-core" : "active-iper");
        }
      });
    }

    modalBody.querySelectorAll(".js-m-stim").forEach(btn => {
      btn.addEventListener("click", () => {
        const stim = btn.dataset.stim;
        setModalStimulusPills(stim);
        const refEx = {
          catalogId: catSel.value !== "__custom__" ? catSel.value : (existingEx ? existingEx.catalogId : null),
          name: nameIn.value.trim(),
          muscleGroup: muscleSel.value,
          defaultWeight: S.parseNum(weightIn.value)
        };
        const preset = computeStimulusPreset(refEx, stim);
        setsIn.value = String(preset.sets);
        repsIn.value = preset.repsTarget;
        restIn.value = String(preset.restSec);
        if (preset.suggestedWeight > 0) {
          weightIn.value = weightInputValue(preset.suggestedWeight);
        }
      });
    });

    modalBody.querySelectorAll(".js-w-step").forEach(btn => {
      btn.addEventListener("click", () => {
        const delta = parseFloat(btn.dataset.delta) || 1;
        const curr = S.parseNum(weightIn.value);
        const next = Math.max(0, Math.round((curr + delta) * 100) / 100);
        weightIn.value = weightInputValue(next);
      });
    });

    muscleSel.addEventListener("change", updateModalWeightStepUI);
    nameIn.addEventListener("input", updateModalWeightStepUI);
    if (weightStepIn) weightStepIn.addEventListener("input", updateModalWeightStepUI);

    function populateDropdown(filterText) {
      const q = S.normalizeName(filterText);
      const filtered = sortedCat.filter(c => !q || S.normalizeName(c.name).includes(q) || S.normalizeName(c.muscleGroup).includes(q));
      const current = catSel.value;
      const customLabel = isEdit ? "✍️ Mantieni / Personalizza esercizio" : "+ Crea nuovo esercizio nel catalogo";
      catSel.innerHTML = `<option value="__custom__">${customLabel}</option>` +
        filtered.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.muscleGroup)})</option>`).join("");
      if (filtered.some(c => c.id === current)) {
        catSel.value = current;
      }
    }

    searchIn.addEventListener("input", () => populateDropdown(searchIn.value));

    catSel.addEventListener("change", () => {
      const id = catSel.value;
      if (id === "__custom__") return;
      const cat = state.catalog.find(c => c.id === id);
      if (!cat) return;

      nameIn.value = cat.name;
      muscleSel.value = cat.muscleGroup;
      const stim = cat.muscleGroup === "Core" ? "Core" : (cat.defaultStimulus === "Forza" ? "Forza" : "Ipertrofia");
      setModalStimulusPills(stim);

      const refEx = { catalogId: cat.id, name: cat.name, muscleGroup: cat.muscleGroup, defaultWeight: 0 };
      const lastSummary = getLastExerciseSummary(refEx);
      const preset = computeStimulusPreset(refEx, stim);

      setsIn.value = String(preset.sets);
      repsIn.value = preset.repsTarget;
      restIn.value = String(cat.defaultRestSec || preset.restSec);
      noteIn.value = cat.note || "";
      if (maxWeightIn) {
        const catMax = S.getExerciseMaxWeight(cat);
        maxWeightIn.value = catMax > 0 ? weightInputValue(catMax) : "";
      }

      if (preset.suggestedWeight > 0) {
        weightIn.value = weightInputValue(preset.suggestedWeight);
      } else if (lastSummary && lastSummary.bestSet && lastSummary.bestSet.weight > 0) {
        weightIn.value = weightInputValue(lastSummary.bestSet.weight);
      }
      updateModalWeightStepUI();
    });
  }

  async function exportCatalogCsv() {
    const csv = S.buildCatalogCsv(state.catalog);
    const filename = `gymtracker-catalogo-${fileDateStamp()}.csv`;
    const ext = getExternalBackupPlugin();
    if (ext && typeof ext.saveToDownloads === "function") {
      try {
        const res = await ext.saveToDownloads({ filename, content: csv, mimeType: "text/csv" });
        if (res && res.saved) {
          showToast(`Catalogo esportato in ${res.path || "Download"} (${state.catalog.length} ${state.catalog.length === 1 ? "esercizio" : "esercizi"})`, "success");
          return;
        }
      } catch { /* fallback download browser */ }
    }

    try {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Catalogo esportato (${state.catalog.length} ${state.catalog.length === 1 ? "esercizio" : "esercizi"})`, "success");
    } catch (err) {
      console.error("Export catalogo fallito:", err);
      showToast("Export del catalogo non riuscito", "danger");
    }
  }

  function processCatalogImport(rawText, fileName) {
    let parsed;
    try {
      parsed = S.parseCatalogText(rawText);
    } catch (err) {
      console.error("Import catalogo fallito:", err);
      showToast("File non leggibile", "danger");
      return;
    }

    if (!parsed || !parsed.items.length) {
      const firstError = parsed && parsed.errors && parsed.errors.length ? parsed.errors[0] : "Nessun esercizio valido nel file";
      showToast(firstError, "danger");
      return;
    }

    const existing = new Set(state.catalog.map(c => S.normalizeName(c.name)));
    const newItems = [];
    let alreadyPresent = 0;
    parsed.items.forEach(item => {
      const key = S.normalizeName(item.name);
      if (existing.has(key)) {
        alreadyPresent++;
        return;
      }
      existing.add(key);
      newItems.push(item);
    });

    if (!newItems.length) {
      showToast("Tutti gli esercizi del file sono già nel catalogo", "info");
      return;
    }

    const preview = newItems.slice(0, 8).map(item =>
      `<li>${esc(item.name)} · ${esc(item.muscleGroup)} · Rec ${item.defaultRestSec}s</li>`
    ).join("");

    openModal({
      title: "Importa Esercizi",
      bodyHtml: `
        <p style="margin-top:0; color:var(--text-muted); font-size:0.88rem;">
          File: <strong>${esc(fileName || "import")}</strong>
        </p>
        <div class="catalog-import-preview">
          <div>Nuovi esercizi: <strong>${newItems.length}</strong></div>
          <div>Già presenti nel catalogo: <strong>${alreadyPresent}</strong></div>
          ${parsed.skipped ? `<div>Righe non valide o duplicate nel file: <strong>${parsed.skipped}</strong></div>` : ""}
        </div>
        <ul style="margin:0 0 10px; padding-left:18px; font-size:0.8rem; color:var(--text); line-height:1.5;">
          ${preview}
        </ul>
        ${newItems.length > 8 ? `<div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:10px;">…e altri ${newItems.length - 8} esercizi</div>` : ""}
        <p style="margin-bottom:0; font-size:0.8rem; color:#86efac;">
          ✓ Verranno aggiunti solo al catalogo. Schede e storico non vengono modificati.
        </p>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: `Importa ${newItems.length}`,
          className: "btn-primary",
          onClick: () => {
            const startLen = state.catalog.length;
            newItems.forEach(item => {
              state.catalog.push(Object.assign({ id: S.uid("cat") }, item));
            });
            if (!persist()) {
              state.catalog.length = startLen;
              openCatalogManagerModal();
              renderManageView();
              return true;
            }
            showToast(newItems.length === 1 ? "1 esercizio importato nel catalogo" : `${newItems.length} esercizi importati nel catalogo`, "success");
            openCatalogManagerModal();
            renderManageView();
            return true;
          }
        }
      ]
    });
  }

  function openCatalogManagerModal() {
    openModal({
      title: "Catalogo Esercizi",
      bodyHtml: `
        <div class="form-group">
          <input id="catMgrSearch" class="input-field" type="search" placeholder="Cerca esercizio o gruppo muscolare..." />
        </div>
        <div style="margin-bottom:8px;">
          <button type="button" id="btnCatNew" class="btn btn-primary btn-sm btn-block">+ Nuovo esercizio nel catalogo</button>
        </div>
        <div class="catalog-io-grid">
          <button type="button" id="btnCatExportCsv" class="btn btn-secondary btn-sm">⬇️ Esporta CSV</button>
          <button type="button" id="btnCatImport" class="btn btn-secondary btn-sm">⬆️ Importa esercizi</button>
        </div>
        <div style="font-size:0.72rem; color:var(--text-muted); margin:-4px 0 10px; line-height:1.4;">
          Excel: salva come “CSV UTF-8” (separatore ; o ,) · Importa CSV, TSV o JSON
        </div>
        <input type="file" id="catImportFile" accept=".csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,application/json" style="display:none;" />
        <div id="catMgrList" class="catalog-mgr-list"></div>
      `,
      buttons: [{ label: "Chiudi", className: "btn-secondary" }]
    });

    function renderCatalogRows(query) {
      const q = S.normalizeName(query);
      const listEl = document.getElementById("catMgrList");
      if (!listEl) return;
      const items = state.catalog
        .filter(c => !q || S.normalizeName(c.name).includes(q) || S.normalizeName(c.muscleGroup).includes(q))
        .sort((a, b) => a.name.localeCompare(b.name, "it"));

      if (!items.length) {
        listEl.innerHTML = `<div class="empty-state" style="padding:16px;">Nessun esercizio trovato.</div>`;
        return;
      }

      listEl.innerHTML = items.map(c => `
        <div class="catalog-row-card">
          <div>
            <div style="font-weight:800; font-size:0.9rem;">${esc(c.name)}</div>
            <div style="font-size:0.76rem; color:var(--text-muted);">
              ${esc(c.muscleGroup)} · ${esc(c.defaultStimulus)} · Rec ${c.defaultRestSec}s${S.getExerciseMaxWeight(c) > 0 ? ` · Max ${formatDec(S.getExerciseMaxWeight(c))} kg` : ""}
            </div>
            ${c.note ? `<div style="font-size:0.74rem; color:#fde68a;">${esc(c.note)}</div>` : ""}
          </div>
          <div class="catalog-row-actions">
            <button type="button" class="btn btn-secondary btn-sm js-cat-edit" data-cid="${esc(c.id)}">Modifica</button>
            <button type="button" class="btn btn-secondary btn-sm js-cat-dup" data-cid="${esc(c.id)}">Duplica</button>
          </div>
        </div>
      `).join("");

      listEl.querySelectorAll(".js-cat-edit").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = state.catalog.find(c => c.id === btn.dataset.cid);
          if (item) openCatalogItemModal(item);
        });
      });

      listEl.querySelectorAll(".js-cat-dup").forEach(btn => {
        btn.addEventListener("click", () => {
          const orig = state.catalog.find(c => c.id === btn.dataset.cid);
          if (!orig) return;
          const dup = Object.assign({}, orig, {
            id: S.uid("cat"),
            name: `${orig.name} (Variante)`
          });
          state.catalog.push(dup);
          persist();
          openCatalogItemModal(dup);
          showToast("Variante creata nel catalogo!", "success");
        });
      });
    }

    document.getElementById("catMgrSearch").addEventListener("input", e => renderCatalogRows(e.target.value));
    document.getElementById("btnCatNew").addEventListener("click", () => openCatalogItemModal(null));

    document.getElementById("btnCatExportCsv").addEventListener("click", exportCatalogCsv);

    const importInput = document.getElementById("catImportFile");
    document.getElementById("btnCatImport").addEventListener("click", () => {
      importInput.value = "";
      importInput.click();
    });
    importInput.addEventListener("change", e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        showToast("File troppo grande (massimo 5 MB)", "danger");
        return;
      }
      const reader = new FileReader();
      reader.onload = ev => processCatalogImport(ev.target.result, file.name);
      reader.onerror = () => {
        console.error("Lettura file catalogo fallita:", reader.error);
        showToast("Lettura del file non riuscita", "danger");
      };
      reader.readAsText(file, "utf-8");
    });

    renderCatalogRows("");
  }

  function openCatalogItemModal(existingItem) {
    const isEdit = Boolean(existingItem);
    const cInitMax = existingItem ? S.getExerciseMaxWeight(existingItem) : null;
    openModal({
      title: isEdit ? "Modifica nel Catalogo" : "Nuovo nel Catalogo",
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="cItemName">Nome esercizio *</label>
          <input id="cItemName" class="input-field" type="text" value="${esc(existingItem ? existingItem.name : "")}" placeholder="Es. Panca Piana Manubri" />
        </div>
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="cItemMuscle">Gruppo muscolare</label>
            <select id="cItemMuscle" class="select-field">
              ${S.MUSCLE_GROUPS.map(mg => `<option value="${esc(mg)}" ${(existingItem ? existingItem.muscleGroup : "Petto") === mg ? "selected" : ""}>${esc(mg)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="cItemStim">Stimolo default</label>
            <select id="cItemStim" class="select-field">
              <option value="Ipertrofia" ${(!existingItem || existingItem.defaultStimulus !== "Forza") ? "selected" : ""}>Ipertrofia</option>
              <option value="Forza" ${(existingItem && existingItem.defaultStimulus === "Forza") ? "selected" : ""}>Forza</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="cItemRest">Recupero default (secondi)</label>
          <input id="cItemRest" class="input-field" type="number" min="10" step="5" inputmode="numeric" value="${existingItem ? existingItem.defaultRestSec : 90}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="cItemMaxWeight">Peso massimo macchina (kg)</label>
          <input id="cItemMaxWeight" class="input-field" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cInitMax > 0 ? esc(weightInputValue(cInitMax)) : ""}" placeholder="Vuoto = nessun limite" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="cItemNote">Nota fissa (opzionale)</label>
          <input id="cItemNote" class="input-field" type="text" value="${esc(existingItem ? existingItem.note : "")}" />
        </div>
      `,
      buttons: [
        { label: "Indietro", className: "btn-secondary", onClick: () => { openCatalogManagerModal(); return true; } },
        {
          label: "Salva",
          className: "btn-primary",
          onClick: () => {
            const name = document.getElementById("cItemName").value.trim();
            if (!name) {
              showToast("Inserisci il nome dell'esercizio", "danger");
              return true;
            }
            const muscleGroup = document.getElementById("cItemMuscle").value;
            const defaultStimulus = document.getElementById("cItemStim").value;
            const defaultRestSec = Math.max(10, Math.round(S.parseNum(document.getElementById("cItemRest").value)) || 90);
            const parsedCatMax = parseMaxWeightInputValue(document.getElementById("cItemMaxWeight").value);
            if (!parsedCatMax.valid) {
              showToast("Inserisci un peso massimo valido (kg) oppure lascia vuoto", "danger");
              return true;
            }
            const maxWeight = parsedCatMax.value;
            const note = document.getElementById("cItemNote").value.trim();

            if (isEdit) {
              Object.assign(existingItem, { name, muscleGroup, defaultStimulus, defaultRestSec, maxWeight, note });
              S.syncCatalogItemReferences(state, existingItem);
              S.syncExerciseMaxWeight(state, { catalogId: existingItem.id, name }, maxWeight);
              showToast("Catalogo, schede e storico aggiornati!", "success");
            } else {
              const newCatItem = {
                id: S.uid("cat"),
                name,
                muscleGroup,
                defaultStimulus,
                defaultRestSec,
                note
              };
              if (maxWeight != null) newCatItem.maxWeight = maxWeight;
              state.catalog.push(newCatItem);
              showToast("Aggiunto al catalogo!", "success");
            }
            persist();
            renderManageView();
            openCatalogManagerModal();
            return true;
          }
        }
      ]
    });
  }

  function openTransferModal(sourceRoutine, exercise) {
    const targets = state.routines.filter(r => r.id !== sourceRoutine.id);
    if (!targets.length) return;
    openModal({
      title: "Sposta Esercizio",
      bodyHtml: `
        <p style="margin-top:0; font-size:0.9rem; color:var(--text-muted);">
          Trasferisci <strong>${esc(exercise.name)}</strong> da <em>${esc(sourceRoutine.name)}</em> a:
        </p>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="mTargetRoutine">Scheda di destinazione</label>
          <select id="mTargetRoutine" class="select-field">
            ${targets.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}
          </select>
        </div>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Sposta Ora",
          className: "btn-primary",
          onClick: () => {
            const targetId = document.getElementById("mTargetRoutine").value;
            const target = state.routines.find(r => r.id === targetId);
            if (!target) return;
            if (exercise.supersetGroupId) {
              sourceRoutine.exercises.forEach(e => {
                if (e.supersetGroupId === exercise.supersetGroupId) e.supersetGroupId = null;
              });
            }
            sourceRoutine.exercises = sourceRoutine.exercises.filter(e => e.id !== exercise.id);
            target.exercises.push(exercise);
            if (state.drafts[sourceRoutine.id] && state.drafts[sourceRoutine.id].exercises) {
              delete state.drafts[sourceRoutine.id].exercises[exercise.id];
            }
            persist();
            renderManageView();
            showToast(`Spostato in "${target.name}"`, "success");
          }
        }
      ]
    });
  }

  function openRoutineCycleModal() {
    let enabled = Boolean(state.prefs.routineCycleEnabled);
    let workingIds = getValidCycleIds();
    if (!workingIds.length && state.routines.length >= 2) {
      workingIds = state.routines.map(r => r.id);
    }

    function renderCycleModal() {
      const inCycleHtml = workingIds.length
        ? workingIds.map((rid, idx) => {
            const rr = state.routines.find(x => x.id === rid);
            if (!rr) return "";
            return `
              <div class="catalog-row-card" style="padding:8px 10px;">
                <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
                  <span class="ex-num-chip">${idx + 1}</span>
                  <div style="font-weight:800; font-size:0.86rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(rr.name)}</div>
                </div>
                <div class="catalog-row-actions">
                  <button type="button" class="btn-icon js-cyc-up" data-idx="${idx}" ${idx === 0 ? "disabled" : ""} aria-label="Sposta su">↑</button>
                  <button type="button" class="btn-icon js-cyc-down" data-idx="${idx}" ${idx === workingIds.length - 1 ? "disabled" : ""} aria-label="Sposta giù">↓</button>
                  <button type="button" class="btn-icon js-cyc-rem" data-idx="${idx}" aria-label="Rimuovi dal ciclo" style="color:#fca5a5;">✕</button>
                </div>
              </div>
            `;
          }).join("")
        : `<div class="empty-state" style="padding:14px 8px;">Aggiungi almeno 2 schede per creare un ciclo (es. A → B → C).</div>`;

      const available = state.routines.filter(r => !workingIds.includes(r.id));
      const addBtnsHtml = available.length
        ? `
          <div style="margin-top:12px;">
            <div class="form-label">Aggiungi scheda al ciclo</div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${available.map(r => `
                <button type="button" class="btn btn-secondary btn-sm js-cyc-add" data-rid="${esc(r.id)}">+ ${esc(r.name)}</button>
              `).join("")}
            </div>
          </div>
        `
        : "";

      openModal({
        title: "🔁 Ciclo Schede Automatico",
        bodyHtml: `
          <p style="margin-top:0; font-size:0.84rem; color:var(--text-muted);">
            Quando salvi una scheda del ciclo (es. <strong>A</strong>), l'app imposta automaticamente la scheda successiva (<strong>B</strong>) per il prossimo allenamento.
          </p>
          <div class="toggle-row" style="padding-top:4px; margin-bottom:10px;">
            <div>
              <div style="font-weight:800; font-size:0.9rem;">Attiva ciclo automatico</div>
              <div style="font-size:0.76rem; color:var(--text-muted);">Avanza alla scheda seguente al salvataggio della seduta</div>
            </div>
            <label class="switch">
              <input type="checkbox" id="mCycleEnabled" ${enabled ? "checked" : ""} />
              <span class="slider"></span>
            </label>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span class="form-label" style="margin:0;">Ordine del ciclo (${workingIds.length} schede)</span>
            ${available.length ? `<button type="button" id="mCycleAddAll" class="btn-rest-pill">+ Tutte</button>` : ""}
          </div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${inCycleHtml}
          </div>
          ${addBtnsHtml}
        `,
        buttons: [
          { label: "Annulla", className: "btn-secondary" },
          {
            label: "Salva Ciclo",
            className: "btn-primary",
            onClick: () => {
              const sw = document.getElementById("mCycleEnabled");
              enabled = sw ? Boolean(sw.checked) : enabled;
              if (enabled && workingIds.length < 2) {
                showToast("Seleziona almeno 2 schede per attivare il ciclo", "danger");
                return true;
              }
              state.prefs.routineCycleEnabled = enabled;
              state.prefs.routineCycleIds = workingIds.slice();

              // Se il ciclo è appena stato attivato e non c'è una seduta in corso,
              // proponi subito la scheda successiva rispetto all'ultima salvata!
              if (enabled && !detectRecoverableSession() && state.history.length > 0) {
                const lastSess = getSortedHistoryDesc()[0];
                const nextId = lastSess ? getNextRoutineIdInCycle(lastSess.routineId) : null;
                if (nextId) state.activeRoutineId = nextId;
              }

              persist();
              renderManageView();
              renderTrainView();
              showToast(
                enabled ? "🔁 Ciclo schede attivato!" : "Ciclo schede salvato (disattivato)",
                "success"
              );
            }
          }
        ]
      });

      const body = document.getElementById("modalBody");
      const sw = document.getElementById("mCycleEnabled");
      if (sw) sw.addEventListener("change", () => { enabled = sw.checked; });
      const addAllBtn = document.getElementById("mCycleAddAll");
      if (addAllBtn) {
        addAllBtn.addEventListener("click", () => {
          workingIds = state.routines.map(r => r.id);
          renderCycleModal();
        });
      }
      body.querySelectorAll(".js-cyc-up").forEach(btn => {
        btn.addEventListener("click", () => {
          const i = parseInt(btn.dataset.idx, 10);
          if (i > 0) {
            [workingIds[i - 1], workingIds[i]] = [workingIds[i], workingIds[i - 1]];
            renderCycleModal();
          }
        });
      });
      body.querySelectorAll(".js-cyc-down").forEach(btn => {
        btn.addEventListener("click", () => {
          const i = parseInt(btn.dataset.idx, 10);
          if (i < workingIds.length - 1) {
            [workingIds[i], workingIds[i + 1]] = [workingIds[i + 1], workingIds[i]];
            renderCycleModal();
          }
        });
      });
      body.querySelectorAll(".js-cyc-rem").forEach(btn => {
        btn.addEventListener("click", () => {
          const i = parseInt(btn.dataset.idx, 10);
          workingIds.splice(i, 1);
          renderCycleModal();
        });
      });
      body.querySelectorAll(".js-cyc-add").forEach(btn => {
        btn.addEventListener("click", () => {
          const rid = btn.dataset.rid;
          if (rid && !workingIds.includes(rid)) {
            workingIds.push(rid);
            renderCycleModal();
          }
        });
      });
    }

    renderCycleModal();
  }

  function openRoutineModal(existingRoutine) {
    const isEdit = Boolean(existingRoutine);
    openModal({
      title: isEdit ? "Rinomina Scheda" : "Crea Nuova Scheda",
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="mRName">Nome scheda *</label>
          <input id="mRName" class="input-field" type="text" value="${esc(isEdit ? existingRoutine.name : "")}" placeholder="Es. Scheda D — Variante Volume" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="mRSub">Sottotitolo / Focus</label>
          <input id="mRSub" class="input-field" type="text" value="${esc(isEdit ? existingRoutine.subtitle : "")}" placeholder="Es. Alternativa da fare ogni 4 settimane" />
        </div>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: isEdit ? "Salva" : "Crea Scheda",
          className: "btn-primary",
          onClick: () => {
            const name = document.getElementById("mRName").value.trim();
            if (!name) {
              showToast("Inserisci un nome per la scheda", "danger");
              return true;
            }
            const subtitle = document.getElementById("mRSub").value.trim();
            if (isEdit) {
              existingRoutine.name = name;
              existingRoutine.subtitle = subtitle;
              showToast("Scheda aggiornata", "success");
            } else {
              const created = { id: S.uid("routine"), name, subtitle, stimulus: "Misto", exercises: [] };
              state.routines.push(created);
              state.manageRoutineId = created.id;
              showToast("Nuova scheda creata!", "success");
            }
            persist();
            renderManageView();
          }
        }
      ]
    });
  }

  /* ========================================================================
     SEZIONE 3: TAB "ANALISI PROGRESSI" (VOLUMI + TEMPO + GRAFICI + STORICO)
     ======================================================================== */
  function formatCompactHoursMinutes(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec));
    if (sec <= 0) return "0m";
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    return `${Math.max(1, m)}m`;
  }

  function renderWeeklyVolumeCard() {
    const container = document.getElementById("weeklyVolumeContainer");
    if (!container) return;

    const now = new Date();
    let cutoffMs = 0;
    let prevStartMs = 0;
    let prevEndMs = 0;
    let prevLabel = "";
    let headingTitle = "Volume Settimanale";

    if (weeklyScope === "week") {
      const startOfWeek = new Date(now);
      const day = startOfWeek.getDay(); // 0=Dom, 1=Lun
      const diffToMon = (day + 6) % 7;
      startOfWeek.setDate(startOfWeek.getDate() - diffToMon);
      startOfWeek.setHours(0, 0, 0, 0);
      cutoffMs = startOfWeek.getTime();
      prevEndMs = cutoffMs;
      prevStartMs = cutoffMs - 7 * 86400000;
      prevLabel = "sett. prec.";
      headingTitle = "Volume Settimanale";
    } else if (weeklyScope === "month") {
      // Finestra scorrevole di 28 giorni: non coincide con il mese di calendario,
      // ma è confrontabile con i landmarks settimanali (media = totale / 4).
      const spanMs = 28 * 86400000;
      cutoffMs = now.getTime() - spanMs;
      prevEndMs = cutoffMs;
      prevStartMs = cutoffMs - spanMs;
      prevLabel = "28 gg prec.";
      headingTitle = "Volume 28 giorni";
    } else if (weeklyScope === "year") {
      const startOfYear = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      cutoffMs = startOfYear.getTime();
      headingTitle = "Volume Annuale";
    } else {
      cutoffMs = 0;
      headingTitle = "Volume Totale (Tutto)";
    }

    const byMuscle = new Map();
    let periodSessions = 0;
    let periodSets = 0;
    let periodVolume = 0;
    let periodDurationSec = 0;
    let timedSessions = 0;
    let prevSets = 0;
    let prevVolume = 0;

    state.history.forEach(sess => {
      const t = new Date(sess.dateISO).getTime();
      if (isNaN(t)) return;
      if (prevLabel && t >= prevStartMs && t < prevEndMs) {
        (sess.exercises || []).forEach(ex => {
          (ex.sets || []).forEach(s => {
            if (s.warmup) return;
            prevSets += 1;
            prevVolume += S.parseNum(s.weight) * Math.round(S.parseNum(s.reps));
          });
        });
      }
      if (t < cutoffMs) return;
      periodSessions++;
      const dur = Math.max(0, parseInt(sess.durationSec, 10) || 0);
      if (dur > 0) {
        periodDurationSec += dur;
        timedSessions++;
      }
      (sess.exercises || []).forEach(ex => {
        const mg = ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus);
        (ex.sets || []).forEach(s => {
          if (s.warmup) return;
          if (!byMuscle.has(mg)) byMuscle.set(mg, { sets: 0, volume: 0 });
          const acc = byMuscle.get(mg);
          const w = S.parseNum(s.weight);
          const r = Math.round(S.parseNum(s.reps));
          acc.sets += 1;
          acc.volume += w * r;
          periodSets += 1;
          periodVolume += w * r;
        });
      });
    });

    function buildDeltaHtml(curr, prev, unit) {
      if (!prevLabel || (prev === 0 && curr === 0)) return "";
      const diff = Math.round(curr - prev);
      if (diff === 0) return `<div class="kpi-delta">= ${prevLabel}</div>`;
      const sign = diff > 0 ? "+" : "−";
      const cls = diff > 0 ? "up" : "down";
      return `<div class="kpi-delta ${cls}">${sign}${formatInt(Math.abs(diff))}${unit ? " " + unit : ""} vs ${prevLabel}</div>`;
    }

    const avgDurationSec = timedSessions > 0 ? Math.round(periodDurationSec / timedSessions) : 0;
    const rows = Array.from(byMuscle.entries()).sort((a, b) => b[1].sets - a[1].sets || b[1].volume - a[1].volume);
    const maxSets = rows.length ? Math.max(...rows.map(r => r[1].sets)) : 1;

    const includeInd = state.prefs.includeIndirectVolume !== false;
    const isRollingMonth = weeklyScope === "month";
    let volumeMap = null;
    if (C && typeof C.computeWeeklyMuscleVolume === "function") {
      if (weeklyScope === "week") {
        volumeMap = C.computeWeeklyMuscleVolume(state.history, includeInd, cutoffMs);
      } else if (isRollingMonth && typeof C.computeRollingMuscleVolume === "function") {
        volumeMap = C.computeRollingMuscleVolume(state.history, includeInd, 28, now.getTime());
      }
    }

    let displayRows = rows.map(([mg, data]) => {
      const info = volumeMap ? volumeMap[mg] : null;
      return {
        mg,
        sets: data.sets,
        effSets: info ? (isRollingMonth ? info.weeklyAvg : info.total) : data.sets,
        indirect: info ? (isRollingMonth ? info.weeklyIndirect : info.indirect) : 0,
        volume: data.volume,
        landmarkInfo: info || null,
        reliable: info ? info.reliable !== false : true
      };
    });

    if (volumeMap && includeInd) {
      Object.values(volumeMap).forEach(entry => {
        if (entry.total > 0 && !displayRows.some(r => r.mg === entry.muscleGroup)) {
          displayRows.push({
            mg: entry.muscleGroup,
            sets: entry.direct,
            effSets: isRollingMonth ? entry.weeklyAvg : entry.total,
            indirect: isRollingMonth ? entry.weeklyIndirect : entry.indirect,
            volume: entry.volumeKg,
            landmarkInfo: entry,
            reliable: entry.reliable !== false
          });
        }
      });
      displayRows.sort((a, b) => b.effSets - a.effSets || b.volume - a.volume);
    }
    const maxEffSets = displayRows.length ? Math.max(...displayRows.map(r => r.effSets)) : 1;

    container.innerHTML = `
      <div class="card">
        <div class="weekly-head" style="flex-wrap:wrap;">
          <div>
            <h2 class="section-heading" style="margin:0;">${headingTitle}</h2>
            <p class="section-subtitle" style="margin:2px 0 0;">${weeklyScope === "week"
              ? "Con zone scientifiche MEV / MAV / MRV per gruppo muscolare."
              : (isRollingMonth
                ? "Media settimanale su una finestra scorrevole di 28 giorni, con zone MEV / MAV / MRV."
                : "Ogni esercizio (anche in superserie) è conteggiato separatamente.")}</p>
          </div>
          <div class="stimulus-switch">
            <button type="button" class="stim-btn ${weeklyScope === "week" ? "active-iper" : ""} js-week-scope" data-scope="week">Sett.</button>
            <button type="button" class="stim-btn ${weeklyScope === "month" ? "active-iper" : ""} js-week-scope" data-scope="month">28 gg</button>
            <button type="button" class="stim-btn ${weeklyScope === "year" ? "active-iper" : ""} js-week-scope" data-scope="year">Anno</button>
            <button type="button" class="stim-btn ${weeklyScope === "all" ? "active-iper" : ""} js-week-scope" data-scope="all">Tutto</button>
          </div>
        </div>

        ${weeklyScope === "week" ? `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-top:8px;">
            <span style="font-size:0.72rem; color:var(--text-muted);">Serie indirette multiarticolari (+0,5)</span>
            <button type="button" id="btnToggleIndirectVol" class="btn-rest-pill">${includeInd ? "✓ Incluse (Dir. + 0,5 Ind.)" : "Solo serie dirette"}</button>
          </div>
        ` : ""}

        <div class="kpi-grid-4" style="margin-top:10px; margin-bottom:12px;">
          <div class="kpi-card">
            <div class="kpi-value green">${periodSessions}</div>
            <div class="kpi-label">Sedute</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-value">${periodSets}</div>
            <div class="kpi-label">Serie totali</div>
            ${buildDeltaHtml(periodSets, prevSets, "")}
          </div>
          <div class="kpi-card">
            <div class="kpi-value pr">${formatInt(periodVolume)} kg</div>
            <div class="kpi-label">Volume totale</div>
            ${buildDeltaHtml(periodVolume, prevVolume, "kg")}
          </div>
          <div class="kpi-card">
            <div class="kpi-value">${periodDurationSec > 0 ? formatCompactHoursMinutes(periodDurationSec) : "—"}</div>
            <div class="kpi-label">${avgDurationSec > 0 ? "Tempo (media " + formatCompactHoursMinutes(avgDurationSec) + ")" : "Tempo totale"}</div>
          </div>
        </div>

        ${displayRows.length ? `
          <div class="muscle-bars">
            ${displayRows.map(item => {
              const pct = Math.max(8, Math.round((item.effSets / maxEffSets) * 100));
              let zoneBadge = "";
              if (item.landmarkInfo) {
                if (isRollingMonth && item.landmarkInfo.reliable === false) {
                  zoneBadge = `<span class="vol-landmark-badge is-mev">Dati in raccolta</span>`;
                } else {
                  const z = item.landmarkInfo.zone;
                  const zCls = z === "below_mev" ? "is-mev" : (z === "high_mrv" ? "is-mrv" : "is-mav");
                  const zTxt = z === "below_mev" ? "Sotto MEV" : (z === "high_mrv" ? "Alto MRV" : "Ottimale MAV");
                  zoneBadge = `<span class="vol-landmark-badge ${zCls}">${zTxt}</span>`;
                }
              }
              let setsLabel = `${item.sets} serie`;
              if (isRollingMonth) {
                setsLabel = `~${formatDec(item.effSets)} serie/sett. · ${item.sets} in 28 gg`;
              } else if (weeklyScope === "week" && includeInd && item.indirect > 0) {
                setsLabel = `${formatDec(item.effSets)} eff. (${item.sets}d+${formatDec(item.indirect)}i)`;
              }
              return `
                <div class="muscle-bar-item">
                  <div class="muscle-bar-top">
                    <span style="font-weight:700;">${esc(item.mg)}${zoneBadge}</span>
                    <span style="color:var(--text-muted); font-variant-numeric:tabular-nums;"><strong>${setsLabel}</strong> · ${formatInt(item.volume)} kg</span>
                  </div>
                  <div class="progress-track" style="height:7px;">
                    <div class="progress-fill" style="width:${pct}%;"></div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<div style="font-size:0.84rem; color:var(--text-muted); text-align:center; padding:8px 0;">Nessuna serie registrata in questo intervallo.</div>`}
      </div>
    `;

    const indBtn = document.getElementById("btnToggleIndirectVol");
    if (indBtn) {
      indBtn.addEventListener("click", () => {
        state.prefs.includeIndirectVolume = !(state.prefs.includeIndirectVolume !== false);
        persist();
        renderWeeklyVolumeCard();
      });
    }

    container.querySelectorAll(".js-week-scope").forEach(btn => {
      btn.addEventListener("click", () => {
        weeklyScope = btn.dataset.scope;
        renderWeeklyVolumeCard();
      });
    });
  }

  function renderProgressView() {
    document.querySelectorAll(".metric-tab-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.metric === selectedProgressMetric);
    });
    renderWeeklyVolumeCard();
    renderProgressExerciseAnalysis();
    renderProgressSessionsHistory();
  }

  let cachedProgressPickerItems = [];

  function openProgressExercisePickerModal(items) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) {
      showToast("Nessun esercizio disponibile nello storico o nelle schede");
      return;
    }

    const renderListHtml = query => {
      const q = S.normalizeName(query || "");
      const filtered = q
        ? list.filter(it => S.normalizeName(it.name).includes(q) || S.normalizeName(it.muscleGroup || "").includes(q))
        : list;
      if (!filtered.length) {
        return `<div class="empty-state" style="padding:18px 8px;">Nessun esercizio trovato per "${esc(query)}".</div>`;
      }
      return filtered.map(it => {
        const isSel = it.key === selectedProgressKey;
        const badgeTxt = it.sessionCount > 0
          ? `${it.sessionCount} ${it.sessionCount === 1 ? "seduta" : "sedute"}`
          : "0 sedute";
        return `
          <button type="button" class="picker-option-btn ${isSel ? "selected" : ""} ${it.sessionCount === 0 ? "is-empty-hist" : ""} js-pick-prog-ex" data-key="${esc(it.key)}">
            <div class="picker-option-main">
              <div class="picker-option-name">${esc(it.name)}</div>
              <div class="picker-option-sub">${esc(it.muscleGroup || "Altro")}${it.sessionCount === 0 ? " · presente in scheda" : ""}</div>
            </div>
            <span class="picker-option-badge">${isSel ? "✓ " : ""}${badgeTxt}</span>
          </button>
        `;
      }).join("");
    };

    openModal({
      title: "📈 Seleziona Esercizio",
      bodyHtml: `
        <div class="form-group" style="margin-bottom:10px;">
          <input id="mProgExSearch" class="input-field" type="search" placeholder="🔍 Cerca esercizio o muscolo (es. Leg Press, Chest...)" />
        </div>
        <div id="mProgExList" class="picker-list">
          ${renderListHtml("")}
        </div>
      `,
      buttons: [{ label: "Chiudi", className: "btn-secondary" }]
    });

    const listEl = document.getElementById("mProgExList");
    const searchEl = document.getElementById("mProgExSearch");
    const bindClicks = () => {
      if (!listEl) return;
      listEl.querySelectorAll(".js-pick-prog-ex").forEach(btn => {
        btn.addEventListener("click", () => {
          selectedProgressKey = btn.dataset.key || "";
          closeModal();
          renderProgressExerciseAnalysis();
        });
      });
    };
    bindClicks();
    if (searchEl) {
      searchEl.addEventListener("input", () => {
        if (listEl) {
          listEl.innerHTML = renderListHtml(searchEl.value);
          bindClicks();
        }
      });
    }
  }

  function renderProgressExerciseAnalysis() {
    const selectEl = document.getElementById("progressExerciseSelect");
    const btnTextEl = document.getElementById("progressExerciseBtnText");
    const contentEl = document.getElementById("progressExerciseContent");
    const metricTabs = document.getElementById("metricTabsContainer");

    // Raggruppa per nome normalizzato così nessuna collisione di catalogId nasconde esercizi
    const itemMap = new Map();
    const catIdToNames = new Map();

    state.history.forEach(sess => {
      const seenInSess = new Set();
      (sess.exercises || []).forEach(ex => {
        const normName = S.normalizeName(ex.name);
        if (!normName) return;
        const key = `name:${normName}`;
        if (ex.catalogId) {
          if (!catIdToNames.has(ex.catalogId)) catIdToNames.set(ex.catalogId, new Set());
          catIdToNames.get(ex.catalogId).add(normName);
        }
        if (!itemMap.has(key)) {
          itemMap.set(key, {
            key,
            catalogId: ex.catalogId || null,
            name: ex.name,
            muscleGroup: ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus),
            sessionCount: 0
          });
        }
        const entry = itemMap.get(key);
        if (!entry.catalogId && ex.catalogId) entry.catalogId = ex.catalogId;
        if (!seenInSess.has(key)) {
          entry.sessionCount += 1;
          seenInSess.add(key);
        }
      });
    });

    // Includi anche gli esercizi presenti nelle schede attive (con 0 sedute) per trasparenza completa
    (state.routines || []).forEach(r => {
      (r.exercises || []).forEach(ex => {
        const normName = S.normalizeName(ex.name);
        if (!normName) return;
        const key = `name:${normName}`;
        if (!itemMap.has(key)) {
          itemMap.set(key, {
            key,
            catalogId: ex.catalogId || null,
            name: ex.name,
            muscleGroup: ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus),
            sessionCount: 0
          });
        }
      });
    });

    const allItems = Array.from(itemMap.values()).sort((a, b) => {
      if ((b.sessionCount > 0) !== (a.sessionCount > 0)) return b.sessionCount > 0 ? 1 : -1;
      return a.name.localeCompare(b.name, "it");
    });
    cachedProgressPickerItems = allItems;

    const hasAnyLogged = allItems.some(it => it.sessionCount > 0);
    if (!allItems.length) {
      selectEl.innerHTML = `<option value="">Nessun esercizio nello storico</option>`;
      if (btnTextEl) btnTextEl.textContent = "Nessun esercizio disponibile";
      metricTabs.style.opacity = "0.5";
      contentEl.innerHTML = `
        <div class="card empty-state">
          Nessun dato di progressione ancora salvato.<br/>
          Completa e salva il tuo primo allenamento nella tab <strong>Allenamento</strong> per sbloccare grafici e record personali (PR).
        </div>
      `;
      return;
    }

    metricTabs.style.opacity = hasAnyLogged ? "1" : "0.5";

    if (!selectedProgressKey || !allItems.some(it => it.key === selectedProgressKey)) {
      const firstLogged = allItems.find(it => it.sessionCount > 0) || allItems[0];
      selectedProgressKey = firstLogged.key;
    }

    selectEl.innerHTML = allItems.map(it =>
      `<option value="${esc(it.key)}" ${it.key === selectedProgressKey ? "selected" : ""}>${esc(it.name)}</option>`
    ).join("");

    const selectedItem = allItems.find(it => it.key === selectedProgressKey) || allItems[0];
    if (btnTextEl) {
      const cntTxt = selectedItem.sessionCount > 0
        ? ` · ${selectedItem.sessionCount} ${selectedItem.sessionCount === 1 ? "seduta" : "sedute"}`
        : " · 0 sedute";
      btnTextEl.textContent = `${selectedItem.name.toUpperCase()}${cntTxt}`;
    }

    const canMatchByCatId = Boolean(
      selectedItem.catalogId &&
      catIdToNames.has(selectedItem.catalogId) &&
      catIdToNames.get(selectedItem.catalogId).size === 1
    );

    const entries = [];
    const sortedAsc = getSortedHistoryDesc().slice().reverse();

    for (const sess of sortedAsc) {
      const ex = (sess.exercises || []).find(e => {
        if (!e.sets || !e.sets.length) return false;
        if (S.normalizeName(e.name) === S.normalizeName(selectedItem.name)) return true;
        if (canMatchByCatId && e.catalogId && e.catalogId === selectedItem.catalogId) return true;
        return false;
      });
      if (ex) {
        const workingSets = ex.sets.filter(s => !s.warmup);
        if (!workingSets.length) continue;
        let bestOrm = 0;
        let maxW = 0;
        let vol = 0;
        const rirNums = [];
        workingSets.forEach(s => {
          const w = S.parseNum(s.weight);
          const r = Math.round(S.parseNum(s.reps));
          const orm = s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(w, r);
          if (orm > bestOrm) bestOrm = orm;
          if (w > maxW) maxW = w;
          vol += w * r;
          const rn = parseRirNumeric(s.rir);
          if (rn !== null) rirNums.push(rn);
        });
        entries.push({
          dateISO: sess.dateISO,
          routineName: sess.routineName,
          orm: Math.round(bestOrm * 10) / 10,
          maxWeight: maxW,
          volume: Math.round(vol),
          rirNums,
          sets: workingSets
        });
      }
    }

    if (!entries.length) {
      contentEl.innerHTML = `<div class="card empty-state">Nessuna serie allenante ancora salvata per <strong>${esc(selectedItem.name)}</strong>.<br/>Completa e salva una seduta con questo esercizio per vedere il grafico.</div>`;
      return;
    }

    const pr1RM = Math.max(...entries.map(e => e.orm));
    const maxWeightEver = Math.max(...entries.map(e => e.maxWeight));
    const recentRirs = entries.slice(-5).flatMap(e => e.rirNums);
    const avgRir = recentRirs.length > 0
      ? formatDec(recentRirs.reduce((a, b) => a + b, 0) / recentRirs.length)
      : "—";

    const kpiHtml = `
      <div class="kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-value pr">${pr1RM > 0 ? formatDec(pr1RM) + " kg" : "—"}</div>
          <div class="kpi-label">Miglior 1RM (PR)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-value">${maxWeightEver > 0 ? formatDec(maxWeightEver) + " kg" : "—"}</div>
          <div class="kpi-label">Carico Max</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-value green">${avgRir}</div>
          <div class="kpi-label">RIR medio recente</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-value">${entries.length}</div>
          <div class="kpi-label">Sedute registrate</div>
        </div>
      </div>
    `;

    contentEl.innerHTML = buildResponsiveSVGChart(entries, selectedProgressMetric) + kpiHtml;
  }

  function buildResponsiveSVGChart(entries, metricKey) {
    const meta = {
      orm: { title: "1RM Stimato (kg)", color: "#fbbf24", format: v => formatDec(v) },
      maxWeight: { title: "Carico Max (kg)", color: "#38bdf8", format: v => formatDec(v) },
      volume: { title: "Volume Esercizio (kg)", color: "#34d399", format: v => formatInt(v) }
    }[metricKey] || { title: "1RM Stimato (kg)", color: "#fbbf24", format: v => formatDec(v) };

    const values = entries.map(e => e[metricKey]);
    let minV = Math.min(...values);
    let maxV = Math.max(...values);

    if (minV === maxV) {
      const delta = Math.max(5, Math.round(minV * 0.1));
      minV = Math.max(0, minV - delta);
      maxV = maxV + delta;
    } else {
      const pad = (maxV - minV) * 0.16;
      minV = Math.max(0, minV - pad);
      maxV = maxV + pad;
    }

    const W = 460;
    const H = 215;
    const padL = maxV >= 10000 ? 54 : 48;
    const padR = 20;
    const padT = 26;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const getX = i => entries.length === 1 ? padL + plotW / 2 : padL + (i / (entries.length - 1)) * plotW;
    const getY = v => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

    function formatYAxisTick(val) {
      const rounded = Math.round(val);
      if (rounded >= 10000) return (rounded / 1000).toFixed(1).replace(/\.0$/, "").replace(".", ",") + "k";
      return String(rounded);
    }

    let gridSvg = "";
    for (let g = 0; g <= 3; g++) {
      const frac = g / 3;
      const y = padT + plotH * frac;
      const val = maxV - (maxV - minV) * frac;
      gridSvg += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#26334a" stroke-dasharray="3,3" stroke-width="1" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" fill="#9aa9c0" font-size="10.5" text-anchor="end">${formatYAxisTick(val)}</text>
      `;
    }

    const pts = entries.map((e, i) => ({
      x: getX(i),
      y: getY(e[metricKey]),
      val: e[metricKey],
      date: formatShortDateIT(e.dateISO)
    }));

    const polyStr = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPath = pts.length > 1
      ? `M ${pts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ` +
        pts.map(p => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") +
        ` L ${pts[pts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : "";

    const lastPtX = pts.length ? pts[pts.length - 1].x : 0;
    let lastLabelX = -999;
    let xLabelsSvg = "";
    pts.forEach((p, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === pts.length - 1;
      if (isFirst || isLast || (p.x - lastLabelX >= 56 && lastPtX - p.x >= 46)) {
        xLabelsSvg += `<text x="${p.x.toFixed(1)}" y="${H - 9}" fill="#9aa9c0" font-size="10.5" text-anchor="middle">${p.date}</text>`;
        lastLabelX = p.x;
      }
    });

    const dotsSvg = pts.map((p, idx) => {
      const showVal = pts.length <= 8 || idx === 0 || idx === pts.length - 1 || idx % Math.ceil(pts.length / 6) === 0;
      return `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="${meta.color}" stroke="#0a0e16" stroke-width="2.2" />
        ${showVal ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" fill="#f4f7fc" font-size="10.5" font-weight="700" text-anchor="middle">${meta.format(p.val)}</text>` : ""}
      `;
    }).join("");

    const gradId = "grad_" + metricKey;

    return `
      <div class="chart-box">
        <div class="chart-header">
          <span>${meta.title}</span>
          <span style="color:${meta.color}; font-size:0.76rem;">${entries.length} ${entries.length === 1 ? "punto" : "sedute"}</span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafico ${meta.title}">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${meta.color}" stop-opacity="0.32" />
              <stop offset="100%" stop-color="${meta.color}" stop-opacity="0.0" />
            </linearGradient>
          </defs>
          ${gridSvg}
          ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ""}
          ${pts.length > 1 ? `<polyline fill="none" stroke="${meta.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${polyStr}" />` : ""}
          ${dotsSvg}
          ${xLabelsSvg}
        </svg>
      </div>
    `;
  }

  function openEditSessionModal(sess) {
    const durSec = Math.max(0, parseInt(sess.durationSec, 10) || 0);
    const durH = Math.floor(durSec / 3600);
    const durM = Math.floor((durSec % 3600) / 60);
    const dtParts = splitDateAndTimeLocal(sess.dateISO);

    const exercisesHtml = (sess.exercises || []).map((ex, exIdx) => `
      <div class="edit-sess-ex-box">
        <div style="font-weight:800; font-size:0.88rem; margin-bottom:4px;">${esc(ex.name)}</div>
        ${(ex.sets || []).map((s, sIdx) => `
          <div class="edit-sess-set-row">
            <span style="font-size:0.78rem; color:var(--text-muted); font-weight:800;">${s.warmup ? "W" : "#" + (sIdx + 1)}</span>
            <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
              class="set-input js-es-w" data-ex="${exIdx}" data-set="${sIdx}" value="${esc(weightInputValue(s.weight))}" aria-label="Kg" />
            <input type="number" step="1" min="0" inputmode="numeric"
              class="set-input js-es-r" data-ex="${exIdx}" data-set="${sIdx}" value="${esc(s.reps)}" aria-label="Reps" />
            <select class="set-select js-es-rir" data-ex="${exIdx}" data-set="${sIdx}" aria-label="RIR">
              ${S.RIR_OPTIONS.map(opt => `<option value="${esc(opt)}" ${(s.rir || "-") === opt ? "selected" : ""}>${esc(opt)}</option>`).join("")}
            </select>
          </div>
        `).join("")}
      </div>
    `).join("");

    openModal({
      title: `Modifica Seduta · ${formatDateIT(sess.dateISO)}`,
      bodyHtml: `
        <div class="form-row-2" style="margin-bottom:10px;">
          <div>
            <span class="form-label">📅 Data seduta</span>
            <input id="mSessDate" type="hidden" value="${esc(dtParts.date)}" />
            <button type="button" class="picker-trigger-btn js-pick-date-btn" data-target-input="mSessDate" style="min-height:44px; padding:8px 11px; font-size:0.84rem;">
              <span class="picker-trigger-text">${esc(formatDateButtonLabel(dtParts.date))}</span>
              <span class="picker-trigger-chevron">▾</span>
            </button>
          </div>
          <div>
            <span class="form-label">🕒 Ora seduta</span>
            <input id="mSessTime" type="hidden" value="${esc(dtParts.time)}" />
            <button type="button" class="picker-trigger-btn js-pick-time-btn" data-target-input="mSessTime" style="min-height:44px; padding:8px 11px; font-size:0.88rem;">
              <span class="picker-trigger-text">${esc(dtParts.time)}</span>
              <span class="picker-trigger-chevron">▾</span>
            </button>
          </div>
        </div>
        <div class="form-row-2" style="margin-bottom:8px;">
          <div>
            <label class="form-label" for="mSessDurH">Durata — Ore</label>
            <input id="mSessDurH" class="input-field" type="number" min="0" max="12" step="1" inputmode="numeric" value="${durH}" />
          </div>
          <div>
            <label class="form-label" for="mSessDurM">Minuti</label>
            <input id="mSessDurM" class="input-field" type="number" min="0" max="59" step="1" inputmode="numeric" value="${durM}" />
          </div>
        </div>
        <div class="duration-chips-row" style="margin-bottom:12px;">
          <button type="button" class="duration-chip-btn js-es-dur-chip" data-min="45">45m</button>
          <button type="button" class="duration-chip-btn js-es-dur-chip" data-min="60">1h</button>
          <button type="button" class="duration-chip-btn js-es-dur-chip" data-min="75">1h 15m</button>
          <button type="button" class="duration-chip-btn js-es-dur-chip" data-min="90">1h 30m</button>
          <button type="button" class="duration-chip-btn js-es-dur-chip" data-min="120">2h</button>
        </div>
        <div class="form-group">
          <label class="form-label" for="mSessNote">Note di seduta</label>
          <textarea id="mSessNote" class="textarea-field">${esc(sess.note || "")}</textarea>
        </div>
        ${exercisesHtml}
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Salva Modifiche",
          className: "btn-success",
          onClick: () => {
            sess.dateISO = combineDateAndTimeToISO(
              document.getElementById("mSessDate").value,
              document.getElementById("mSessTime").value,
              sess.dateISO
            );
            const hVal = Math.max(0, Math.round(S.parseNum(document.getElementById("mSessDurH").value)));
            const mVal = Math.max(0, Math.round(S.parseNum(document.getElementById("mSessDurM").value)));
            sess.durationSec = hVal * 3600 + mVal * 60;
            sess.note = document.getElementById("mSessNote").value.trim();
            let totalVolume = 0;
            let best1RM = 0;
            let totalSets = 0;

            document.querySelectorAll(".js-es-w").forEach(inp => {
              const exIdx = parseInt(inp.dataset.ex, 10);
              const sIdx = parseInt(inp.dataset.set, 10);
              sess.exercises[exIdx].sets[sIdx].weight = S.parseNum(inp.value);
            });
            document.querySelectorAll(".js-es-r").forEach(inp => {
              const exIdx = parseInt(inp.dataset.ex, 10);
              const sIdx = parseInt(inp.dataset.set, 10);
              sess.exercises[exIdx].sets[sIdx].reps = Math.max(0, Math.round(S.parseNum(inp.value)));
            });
            document.querySelectorAll(".js-es-rir").forEach(sel => {
              const exIdx = parseInt(sel.dataset.ex, 10);
              const sIdx = parseInt(sel.dataset.set, 10);
              sess.exercises[exIdx].sets[sIdx].rir = S.RIR_OPTIONS.includes(sel.value) ? sel.value : "-";
            });

            (sess.exercises || []).forEach(ex => {
              (ex.sets || []).forEach(s => {
                const orm = s.warmup ? 0 : S.calcEpley1RM(s.weight, s.reps);
                s.orm = orm;
                if (!s.warmup) {
                  totalVolume += s.weight * s.reps;
                  if (orm > best1RM) best1RM = orm;
                  totalSets++;
                }
              });
            });

            sess.totalSets = totalSets;
            sess.totalVolume = Math.round(totalVolume);
            sess.best1RM = best1RM;

            // Aggiorna eventuali bozze attive non ancora iniziate in Allena per gli esercizi modificati
            (sess.exercises || []).forEach(he => {
              state.routines.forEach(r => {
                const draft = state.drafts[r.id];
                if (!draft || !draft.exercises) return;
                r.exercises.forEach(ex => {
                  if (!matchesExercise(he, ex) || isExerciseLocked(draft, ex.id)) return;
                  const arr = draft.exercises[ex.id];
                  if (!Array.isArray(arr) || arr.some(x => x.done)) return;
                  const lastInfo = getLastExerciseSummary(ex);
                  if (!lastInfo) return;
                  const autoAdvice = (state.prefs && state.prefs.autoApplyAdvice)
                    ? computeProgressionAdvice(ex, lastInfo)
                    : null;
                  const useSug = Boolean(autoAdvice && autoAdvice.suggestedWeight && autoAdvice.suggestedWeight > 0);
                  let workIdx = 0;
                  arr.forEach(sDraft => {
                    if (sDraft.warmup) return;
                    const prev = lastInfo.sets[workIdx] || lastInfo.sets[lastInfo.sets.length - 1];
                    const w = useSug ? autoAdvice.suggestedWeight : (prev ? prev.weight : sDraft.weight);
                    const reps = (useSug && autoAdvice.suggestedReps) ? autoAdvice.suggestedReps : (prev ? prev.reps : sDraft.reps);
                    sDraft.weight = w === 0 || w === "" ? "" : weightInputValue(w);
                    sDraft.reps = String(reps);
                    workIdx++;
                  });
                });
              });
            });

            selectedCalendarDateKey = toLocalDateKey(sess.dateISO) || selectedCalendarDateKey;
            persist();
            renderProgressView();
            if (currentTab === "calendar") renderCalendarView();
            showToast("Seduta aggiornata!", "success");
          }
        }
      ]
    });

    document.querySelectorAll(".js-es-dur-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        const totMin = parseInt(btn.dataset.min, 10) || 60;
        const hEl = document.getElementById("mSessDurH");
        const mEl = document.getElementById("mSessDurM");
        if (hEl) hEl.value = String(Math.floor(totMin / 60));
        if (mEl) mEl.value = String(totMin % 60);
      });
    });
  }

  function findRoutineForSession(sess) {
    if (!state || !Array.isArray(state.routines) || !state.routines.length) return null;
    if (sess && sess.routineId) {
      const byId = state.routines.find(r => r.id === sess.routineId);
      if (byId) return byId;
    }
    if (sess && sess.routineName) {
      const targetName = S.normalizeName(sess.routineName);
      const byName = state.routines.find(r => S.normalizeName(r.name) === targetName);
      if (byName) return byName;
    }
    return state.routines.find(r => r.id === state.activeRoutineId) || state.routines[0];
  }

  function reopenHistorySession(sess) {
    if (!sess) return false;
    const routine = findRoutineForSession(sess);
    if (!routine) {
      showToast("Nessuna scheda disponibile per riaprire la seduta", "danger");
      return false;
    }

    const histExercises = Array.isArray(sess.exercises) ? sess.exercises : [];
    const matchedHistIndices = new Set();
    const draftExercises = {};

    routine.exercises.forEach(ex => {
      const matchIdx = histExercises.findIndex((he, idx) => !matchedHistIndices.has(idx) && matchesExercise(he, ex));
      if (matchIdx >= 0) {
        matchedHistIndices.add(matchIdx);
        const histEx = histExercises[matchIdx];
        const savedSets = Array.isArray(histEx.sets) ? histEx.sets : [];
        const rows = savedSets.map(s => ({
          weight: s.weight === 0 || s.weight === "" ? "" : weightInputValue(s.weight),
          reps: String(Math.max(0, Math.round(S.parseNum(s.reps)))),
          rir: S.RIR_OPTIONS.includes(s.rir) ? s.rir : "-",
          done: true,
          warmup: Boolean(s.warmup)
        }));
        const savedWorkingCount = rows.filter(r => !r.warmup).length;
        const targetWorkingSets = Math.max(1, parseInt(ex.sets, 10) || 3);
        const lastRow = rows[rows.length - 1];
        const fallbackReps = S.extractTargetRepsDefault(ex.repsTarget);
        for (let i = savedWorkingCount; i < targetWorkingSets; i++) {
          rows.push({
            weight: lastRow ? lastRow.weight : (ex.defaultWeight > 0 ? weightInputValue(ex.defaultWeight) : ""),
            reps: lastRow ? lastRow.reps : String(fallbackReps),
            rir: "-",
            done: false
          });
        }
        draftExercises[ex.id] = rows;
      } else {
        const lastInfo = getLastExerciseSummary(ex);
        const fallbackReps = S.extractTargetRepsDefault(ex.repsTarget);
        const numSets = Math.max(1, parseInt(ex.sets, 10) || 3);
        const rows = [];
        for (let i = 0; i < numSets; i++) {
          const prevSet = lastInfo && lastInfo.sets[i]
            ? lastInfo.sets[i]
            : (lastInfo && lastInfo.sets[lastInfo.sets.length - 1]);
          const w = prevSet ? prevSet.weight : (ex.defaultWeight > 0 ? ex.defaultWeight : "");
          const r = prevSet ? prevSet.reps : fallbackReps;
          const rir = prevSet && prevSet.rir ? prevSet.rir : "-";
          rows.push({
            weight: w === 0 || w === "" ? "" : weightInputValue(w),
            reps: String(r),
            rir: S.RIR_OPTIONS.includes(rir) ? rir : "-",
            done: false
          });
        }
        draftExercises[ex.id] = rows;
      }
    });

    const extraCompletedExercises = [];
    histExercises.forEach((he, idx) => {
      if (!matchedHistIndices.has(idx) && Array.isArray(he.sets) && he.sets.length > 0) {
        extraCompletedExercises.push({
          catalogId: he.catalogId,
          name: he.name,
          muscleGroup: he.muscleGroup,
          focus: he.focus,
          sets: he.sets.map(s => Object.assign({}, s))
        });
      }
    });

    state.drafts[routine.id] = {
      exercises: draftExercises,
      note: sess.note || "",
      resumedFromSessionId: sess.id,
      resumedFromDateISO: sess.dateISO,
      extraCompletedExercises
    };

    state.activeRoutineId = routine.id;
    state.activeSession.routineId = routine.id;
    state.activeSession.isPaused = false;
    T.closeRestTimer();
    T.setSessionElapsedSec(Math.max(0, parseInt(sess.durationSec, 10) || 0), routine.id);
    recoveryBannerDismissed = true;
    persist();
    renderRecoveryBanner();
    switchTab("train");
    jumpToNextPendingExercise();
    showToast(`Seduta del ${formatDateIT(sess.dateISO)} riaperta in Allenamento!`, "success");
    return true;
  }

  function openReopenSessionModal(sess) {
    if (!sess) return;
    const routine = findRoutineForSession(sess);
    const existingDraft = routine ? state.drafts[routine.id] : null;
    const existingDoneCount = (routine && existingDraft && existingDraft.exercises)
      ? routine.exercises.reduce((acc, ex) => acc + (existingDraft.exercises[ex.id] || []).filter(s => s && s.done).length, 0)
      : 0;
    const warnHtml = existingDoneCount > 0 ? `
      <div class="pr-summary-box" style="margin-top:10px;">
        ⚠️ Hai già <strong>${existingDoneCount} serie spuntate</strong> nella bozza attiva di <strong>${esc(routine.name)}</strong>: riaprendo questa seduta verranno sostituite.
      </div>
    ` : "";

    openModal({
      title: `Riapri Seduta · ${formatDateIT(sess.dateISO)}`,
      bodyHtml: `
        <p style="margin:0; color:var(--text-muted); font-size:0.9rem;">
          Vuoi riaprire <strong>${esc(sess.routineName)}</strong> in <strong>Allenamento</strong> con le serie già svolte spuntate, per continuare ad aggiungere serie o esercizi mancanti?
        </p>
        <p style="margin:8px 0 0; color:var(--text-muted); font-size:0.82rem;">
          Quando salverai potrai scegliere se aggiornare questa seduta oppure salvarla come nuova.
        </p>
        ${warnHtml}
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Riapri in Allenamento",
          className: "btn-primary",
          onClick: () => reopenHistorySession(sess)
        }
      ]
    });
  }

  /* ========================================================================
     SEZIONE CALENDARIO ALLENAMENTI
     ======================================================================== */
  function openCalendarYearMonthPickerModal(byDate) {
    const nowYear = new Date().getFullYear();
    const yearCounts = new Map();
    const monthCounts = new Map();

    for (const [dateKey, list] of byDate.entries()) {
      const y = parseInt(dateKey.slice(0, 4), 10);
      const m = parseInt(dateKey.slice(5, 7), 10) - 1;
      if (!Number.isNaN(y)) {
        yearCounts.set(y, (yearCounts.get(y) || 0) + list.length);
        const mk = `${y}-${m}`;
        monthCounts.set(mk, (monthCounts.get(mk) || 0) + list.length);
      }
    }

    const minHistYear = yearCounts.size ? Math.min(...yearCounts.keys()) : nowYear;
    const startYear = Math.min(minHistYear, nowYear - 5, calendarYear - 2);
    const endYear = Math.max(nowYear, calendarYear);
    const years = [];
    for (let y = endYear; y >= startYear; y--) years.push(y);

    const monthNames = [
      "Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
      "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"
    ];

    function showYearsStep() {
      openModal({
        title: "📅 Seleziona Anno",
        bodyHtml: `
          <p style="margin-top:0; font-size:0.84rem; color:var(--text-muted);">
            Scegli un anno per saltare subito al mese desiderato senza scorrere tutto il calendario.
          </p>
          <div class="cal-picker-grid">
            ${years.map(y => {
              const cnt = yearCounts.get(y) || 0;
              return `
                <button type="button" class="cal-picker-card ${y === calendarYear ? "is-current" : ""} ${cnt > 0 ? "has-data" : ""} js-cal-pick-year" data-year="${y}">
                  <span class="cal-picker-main">${y}</span>
                  <span class="cal-picker-sub">${cnt > 0 ? `${cnt} ${cnt === 1 ? "seduta" : "sedute"}` : "0 sedute"}</span>
                </button>
              `;
            }).join("")}
          </div>
        `,
        buttons: [{ label: "Chiudi", className: "btn-secondary" }]
      });

      document.querySelectorAll(".js-cal-pick-year").forEach(btn => {
        btn.addEventListener("click", () => {
          const pickedYear = parseInt(btn.dataset.year, 10);
          if (!Number.isNaN(pickedYear)) showMonthsStep(pickedYear);
        });
      });
    }

    function showMonthsStep(targetYear) {
      openModal({
        title: `📅 Scegli Mese · ${targetYear}`,
        bodyHtml: `
          <div class="cal-picker-grid">
            ${monthNames.map((mName, mIdx) => {
              const cnt = monthCounts.get(`${targetYear}-${mIdx}`) || 0;
              const isCurr = targetYear === calendarYear && mIdx === calendarMonth;
              return `
                <button type="button" class="cal-picker-card ${isCurr ? "is-current" : ""} ${cnt > 0 ? "has-data" : ""} js-cal-pick-month" data-month="${mIdx}">
                  <span class="cal-picker-main">${mName.slice(0, 3)}</span>
                  <span class="cal-picker-sub">${cnt > 0 ? `${cnt} ${cnt === 1 ? "sed." : "sed."}` : "—"}</span>
                </button>
              `;
            }).join("")}
          </div>
        `,
        buttons: [
          { label: "← Anni", className: "btn-secondary", onClick: () => { showYearsStep(); return true; } },
          { label: "Chiudi", className: "btn-secondary" }
        ]
      });

      document.querySelectorAll(".js-cal-pick-month").forEach(btn => {
        btn.addEventListener("click", () => {
          const pickedMonth = parseInt(btn.dataset.month, 10);
          if (Number.isNaN(pickedMonth)) return;
          calendarYear = targetYear;
          calendarMonth = pickedMonth;
          const prefix = `${targetYear}-${String(pickedMonth + 1).padStart(2, "0")}-`;
          const matchingKeys = Array.from(byDate.keys()).filter(k => k.startsWith(prefix)).sort();
          if (matchingKeys.length) {
            selectedCalendarDateKey = matchingKeys[matchingKeys.length - 1];
          } else {
            selectedCalendarDateKey = `${prefix}01`;
          }
          closeModal();
          renderCalendarView();
        });
      });
    }

    showYearsStep();
  }

  function renderCalendarView() {
    const headerCard = document.getElementById("calendarHeaderCard");
    const gridCard = document.getElementById("calendarGridCard");
    const detailEl = document.getElementById("calendarDayDetail");
    if (!headerCard || !gridCard || !detailEl) return;

    const monthDate = new Date(calendarYear, calendarMonth, 1);
    const monthLabel = monthDate.toLocaleDateString("it-IT", { month: "long", year: "numeric" });
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const firstWeekdayMon0 = (monthDate.getDay() + 6) % 7; // 0 = Lun, 6 = Dom
    const todayKey = toLocalDateKey(new Date().toISOString());

    const byDate = new Map();
    const monthPrefix = `${calendarYear}-${String(calendarMonth + 1).padStart(2, "0")}-`;
    const legendMap = new Map();
    let monthSessionsCount = 0;
    let monthVolume = 0;
    let monthDurationSec = 0;

    getSortedHistoryDesc().forEach(sess => {
      const key = toLocalDateKey(sess.dateISO);
      if (!key) return;
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(sess);
      if (key.startsWith(monthPrefix)) {
        monthSessionsCount++;
        monthVolume += Math.round(S.parseNum(sess.totalVolume));
        monthDurationSec += Math.max(0, parseInt(sess.durationSec, 10) || 0);
        const meta = getRoutineBadgeMeta(sess.routineName);
        if (!legendMap.has(meta.fullName)) legendMap.set(meta.fullName, meta);
      }
    });

    headerCard.innerHTML = `
      <div class="card">
        <div class="cal-header">
          <button type="button" id="calPrevMonth" class="btn-icon" aria-label="Mese precedente">◀</button>
          <button type="button" id="calMonthPickerBtn" class="cal-month-btn" title="Tocca per scegliere anno e mese">${esc(monthLabel)} <span style="font-size:0.76rem; opacity:0.8;">▾</span></button>
          <div class="cal-nav-group">
            <button type="button" id="calTodayBtn" class="btn btn-secondary btn-sm">Oggi</button>
            <button type="button" id="calNextMonth" class="btn-icon" aria-label="Mese successivo">▶</button>
          </div>
        </div>
        <div class="kpi-grid-3">
          <div class="kpi-card">
            <div class="kpi-value green">${monthSessionsCount}</div>
            <div class="kpi-label">Sedute mese</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-value">${formatInt(monthVolume)} kg</div>
            <div class="kpi-label">Volume mese</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-value pr">${monthDurationSec > 0 ? Math.round(monthDurationSec / 60) + "m" : "—"}</div>
            <div class="kpi-label">Tempo totale</div>
          </div>
        </div>
      </div>
    `;

    const weekdays = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
    const cells = [];
    for (let i = 0; i < firstWeekdayMon0; i++) {
      cells.push(`<div class="cal-cell is-empty" aria-hidden="true"></div>`);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = `${monthPrefix}${String(day).padStart(2, "0")}`;
      const daySessions = byDate.get(dateKey) || [];
      const isToday = dateKey === todayKey;
      const isSelected = dateKey === selectedCalendarDateKey;
      const chipsHtml = daySessions.slice(0, 2).map(s => {
        const meta = getRoutineBadgeMeta(s.routineName);
        return `<span class="cal-routine-chip ${meta.colorClass}">${esc(meta.shortTag)}</span>`;
      }).join("") + (daySessions.length > 2 ? `<span class="cal-routine-chip cal-c4">+${daySessions.length - 2}</span>` : "");

      cells.push(`
        <button type="button"
          class="cal-cell ${daySessions.length ? "has-workout" : ""} ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}"
          data-datekey="${dateKey}">
          <span class="cal-day-num">${day}</span>
          ${daySessions.length ? `<div class="cal-chips-stack">${chipsHtml}</div>` : ""}
        </button>
      `);
    }

    const legendHtml = legendMap.size > 0
      ? `<div class="cal-legend">${Array.from(legendMap.values()).map(m =>
          `<span class="cal-legend-item ${m.colorClass}">${esc(m.shortTag)} · ${esc(m.fullName)}</span>`
        ).join("")}</div>`
      : "";

    gridCard.innerHTML = `
      <div class="card">
        <div class="cal-weekdays">${weekdays.map(w => `<div class="cal-weekday">${w}</div>`).join("")}</div>
        <div class="cal-grid">${cells.join("")}</div>
        ${legendHtml}
      </div>
    `;

    const monthPickerBtn = document.getElementById("calMonthPickerBtn");
    if (monthPickerBtn) {
      monthPickerBtn.addEventListener("click", () => openCalendarYearMonthPickerModal(byDate));
    }
    document.getElementById("calPrevMonth").addEventListener("click", () => {
      calendarMonth--;
      if (calendarMonth < 0) { calendarMonth = 11; calendarYear--; }
      renderCalendarView();
    });
    document.getElementById("calNextMonth").addEventListener("click", () => {
      calendarMonth++;
      if (calendarMonth > 11) { calendarMonth = 0; calendarYear++; }
      renderCalendarView();
    });
    document.getElementById("calTodayBtn").addEventListener("click", () => {
      const now = new Date();
      calendarYear = now.getFullYear();
      calendarMonth = now.getMonth();
      selectedCalendarDateKey = toLocalDateKey(now.toISOString());
      renderCalendarView();
    });
    gridCard.querySelectorAll(".cal-cell[data-datekey]").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedCalendarDateKey = btn.dataset.datekey;
        renderCalendarView();
      });
    });

    const selectedSessions = byDate.get(selectedCalendarDateKey) || [];
    const selLabel = selectedCalendarDateKey
      ? new Date(selectedCalendarDateKey + "T12:00:00").toLocaleDateString("it-IT", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })
      : "";

    if (!selectedSessions.length) {
      detailEl.innerHTML = `
        <div class="card empty-state" style="padding:18px 14px;">
          <div style="font-weight:800; color:var(--text); margin-bottom:4px; text-transform:capitalize;">${esc(selLabel)}</div>
          <div>Nessuna seduta registrata in questa giornata.</div>
        </div>
      `;
      return;
    }

    detailEl.innerHTML = `
      <div style="margin: 12px 2px 8px; font-weight:800; font-size:0.95rem; text-transform:capitalize;">
        📅 ${esc(selLabel)} (${selectedSessions.length})
      </div>
      ${selectedSessions.map(sess => {
        const meta = getRoutineBadgeMeta(sess.routineName);
        const timeStr = formatTimeIT(sess.dateISO);
        return `
          <div class="card">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:8px;">
              <div>
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  <span class="badge ${meta.colorClass}">${esc(sess.routineName)}</span>
                  ${timeStr ? `<span style="font-size:0.76rem; color:var(--text-muted);">ore ${esc(timeStr)}</span>` : ""}
                </div>
                <div style="font-size:0.78rem; color:var(--text-muted); margin-top:4px;">
                  ${sess.totalSets || 0} serie · Volume ${formatInt(sess.totalVolume || 0)} kg${sess.durationSec > 0 ? " · ⏱️ " + formatDuration(sess.durationSec) : ""}
                </div>
              </div>
              <div style="display:flex; flex-wrap:wrap; justify-content:flex-end; gap:6px; flex-shrink:0;">
                <button type="button" class="btn btn-primary btn-sm js-cal-reopen" data-sid="${esc(sess.id)}">Riapri</button>
                <button type="button" class="btn btn-secondary btn-sm js-cal-edit" data-sid="${esc(sess.id)}">Modifica</button>
                <button type="button" class="btn btn-danger btn-sm js-cal-del" data-sid="${esc(sess.id)}">Elimina</button>
              </div>
            </div>
            ${sess.note ? `<div class="session-note-highlight"><strong>📝 Note:</strong><br/>${esc(sess.note)}</div>` : ""}
            ${(sess.exercises || []).map(ex => `
              <div class="history-ex-block">
                <div style="font-weight:800; font-size:0.86rem;">${esc(ex.name)}</div>
                <div class="history-set-chips">
                  ${(ex.sets || []).map((s, idx) => {
                    const orm = s.warmup ? 0 : (s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(s.weight, s.reps));
                    const rirBadge = s.warmup ? "Riscald." : (s.rir && s.rir !== "-" ? `RIR ${esc(s.rir)}` : "RIR —");
                    return `
                      <div class="history-set-line">
                        <span><strong>${s.warmup ? "W" : "#" + (idx + 1)}</strong> · ${formatDec(s.weight)} kg × ${s.reps}</span>
                        <span style="color:var(--text-muted);">${rirBadge}</span>
                        <span style="color:#fbbf24; font-weight:800;">${s.warmup ? "Warm-up" : (orm > 0 ? "1RM " + formatDec(orm) + " kg" : "—")}</span>
                      </div>
                    `;
                  }).join("")}
                </div>
              </div>
            `).join("")}
          </div>
        `;
      }).join("")}
    `;

    detailEl.querySelectorAll(".js-cal-reopen").forEach(btn => {
      btn.addEventListener("click", () => {
        const sess = state.history.find(s => s.id === btn.dataset.sid);
        if (sess) openReopenSessionModal(sess);
      });
    });

    detailEl.querySelectorAll(".js-cal-edit").forEach(btn => {
      btn.addEventListener("click", () => {
        const sess = state.history.find(s => s.id === btn.dataset.sid);
        if (sess) openEditSessionModal(sess);
      });
    });

    detailEl.querySelectorAll(".js-cal-del").forEach(btn => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.sid;
        openModal({
          title: "Elimina Seduta",
          bodyHtml: `<p style="margin:0; color:var(--text-muted);">Vuoi rimuovere definitivamente questa seduta dallo storico?</p>`,
          buttons: [
            { label: "Annulla", className: "btn-secondary" },
            {
              label: "Elimina",
              className: "btn-danger",
              onClick: () => {
                state.history = state.history.filter(s => s.id !== sid);
                persist();
                renderCalendarView();
                showToast("Seduta eliminata dallo storico");
              }
            }
          ]
        });
      });
    });
  }

  function renderProgressSessionsHistory() {
    const filterEl = document.getElementById("historyFilterPills");
    const listEl = document.getElementById("progressSessionsList");
    const allSortedHistory = getSortedHistoryDesc();
    const archivedSortedHistory = allSortedHistory.filter(s => s && s.archived);
    const sortedHistory = showArchivedHistory
      ? allSortedHistory
      : allSortedHistory.filter(s => !s || !s.archived);

    if (filterEl) {
      if (!sortedHistory.length) {
        filterEl.innerHTML = "";
      } else {
        const names = Array.from(new Set(sortedHistory.map(s => s.routineName).filter(Boolean)));
        if (selectedHistoryRoutine !== "ALL" && !names.includes(selectedHistoryRoutine)) {
          selectedHistoryRoutine = "ALL";
        }
        filterEl.innerHTML = [`<button type="button" class="routine-pill ${selectedHistoryRoutine === "ALL" ? "active" : ""} js-hist-filter" data-filter="ALL">Tutte (${sortedHistory.length})</button>`]
          .concat(names.map(name => `<button type="button" class="routine-pill ${selectedHistoryRoutine === name ? "active" : ""} js-hist-filter" data-filter="${esc(name)}">${esc(name)}</button>`))
          .join("");
        filterEl.querySelectorAll(".js-hist-filter").forEach(btn => {
          btn.addEventListener("click", () => {
            selectedHistoryRoutine = btn.dataset.filter;
            renderProgressSessionsHistory();
          });
        });
      }
    }

    const filtered = selectedHistoryRoutine === "ALL"
      ? sortedHistory
      : sortedHistory.filter(s => s.routineName === selectedHistoryRoutine);
    const archivedToggleHtml = archivedSortedHistory.length ? `
      <div style="margin-top:10px; text-align:center;">
        <button type="button" id="btnToggleArchivedHistory" class="btn btn-secondary btn-sm">
          ${showArchivedHistory ? "Nascondi sedute archiviate" : `Mostra sedute archiviate (${archivedSortedHistory.length})`}
        </button>
      </div>
    ` : "";

    if (!filtered.length) {
      listEl.innerHTML = `<div class="card empty-state">Lo storico delle sedute è vuoto.</div>${archivedToggleHtml}`;
      const toggleEmpty = document.getElementById("btnToggleArchivedHistory");
      if (toggleEmpty) {
        toggleEmpty.addEventListener("click", () => {
          showArchivedHistory = !showArchivedHistory;
          renderProgressSessionsHistory();
        });
      }
      return;
    }

    listEl.innerHTML = filtered.map(sess => `
      <div class="history-session-card" data-sid="${esc(sess.id)}">
        <button type="button" class="history-session-head js-toggle-sess">
          <div>
            <div style="font-weight:800; font-size:0.95rem;">${esc(sess.routineName)}${sess.archived ? ` <span class="badge badge-skipped" style="margin-left:4px;">Archiviata</span>` : ""}</div>
            <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">
              ${formatDateIT(sess.dateISO)} · ${sess.totalSets || 0} serie${sess.durationSec > 0 ? " · ⏱️ " + formatDuration(sess.durationSec) : ""}${sess.note ? " · 📝 Nota" : ""}
            </div>
          </div>
          <div style="text-align:right; flex-shrink:0;">
            <div style="font-weight:900; color:var(--accent); font-size:0.92rem;">${formatInt(sess.totalVolume || 0)} kg</div>
            <div style="font-size:0.72rem; color:var(--text-dim);">Dettagli <span class="history-chevron">▾</span></div>
          </div>
        </button>

        <div class="history-session-body">
          ${sess.note ? `<div class="session-note-highlight"><strong>📝 Note di seduta:</strong><br/>${esc(sess.note)}</div>` : ""}

          ${(sess.exercises || []).map(ex => `
            <div class="history-ex-block">
              <div style="font-weight:800; font-size:0.87rem;">${esc(ex.name)}</div>
              <div class="history-set-chips">
                ${(ex.sets || []).map((s, idx) => {
                  const orm = s.warmup ? 0 : (s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(s.weight, s.reps));
                  const rirBadge = s.warmup ? "Riscald." : (s.rir && s.rir !== "-" ? `RIR ${esc(s.rir)}` : "RIR —");
                  return `
                    <div class="history-set-line">
                      <span><strong>${s.warmup ? "W" : "#" + (idx + 1)}</strong> · ${formatDec(s.weight)} kg × ${s.reps}</span>
                      <span style="color:var(--text-muted);">${rirBadge}</span>
                      <span style="color:#fbbf24; font-weight:800;">${s.warmup ? "Warm-up" : (orm > 0 ? "1RM " + formatDec(orm) + " kg" : "—")}</span>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          `).join("")}

          <div style="margin-top:12px; display:flex; flex-wrap:wrap; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-primary btn-sm js-reopen-sess" data-sid="${esc(sess.id)}">
              Riapri in Allenamento
            </button>
            <button type="button" class="btn btn-secondary btn-sm js-edit-sess" data-sid="${esc(sess.id)}">
              Modifica seduta
            </button>
            <button type="button" class="btn btn-danger btn-sm js-del-sess" data-sid="${esc(sess.id)}">
              Elimina seduta
            </button>
          </div>
        </div>
      </div>
    `).join("") + archivedToggleHtml;

    const toggleArchivedBtn = document.getElementById("btnToggleArchivedHistory");
    if (toggleArchivedBtn) {
      toggleArchivedBtn.addEventListener("click", () => {
        showArchivedHistory = !showArchivedHistory;
        renderProgressSessionsHistory();
      });
    }

    listEl.querySelectorAll(".js-toggle-sess").forEach(btn => {
      btn.addEventListener("click", () => {
        btn.closest(".history-session-card").classList.toggle("expanded");
      });
    });

    listEl.querySelectorAll(".js-reopen-sess").forEach(btn => {
      btn.addEventListener("click", () => {
        const sess = state.history.find(s => s.id === btn.dataset.sid);
        if (sess) openReopenSessionModal(sess);
      });
    });

    listEl.querySelectorAll(".js-edit-sess").forEach(btn => {
      btn.addEventListener("click", () => {
        const sess = state.history.find(s => s.id === btn.dataset.sid);
        if (sess) openEditSessionModal(sess);
      });
    });

    listEl.querySelectorAll(".js-del-sess").forEach(btn => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.sid;
        openModal({
          title: "Elimina Seduta",
          bodyHtml: `<p style="margin:0; color:var(--text-muted);">Vuoi rimuovere definitivamente questa seduta dallo storico locale?</p>`,
          buttons: [
            { label: "Annulla", className: "btn-secondary" },
            {
              label: "Elimina",
              className: "btn-danger",
              onClick: () => {
                state.history = state.history.filter(s => s.id !== sid);
                persist();
                renderProgressView();
                showToast("Seduta eliminata dallo storico");
              }
            }
          ]
        });
      });
    });
  }

  /* ========================================================================
     SEZIONE 4: TAB "DATI" (BACKUP, PREFERENZE & RIPRISTINO)
     ======================================================================== */
  const GOAL_DESCRIPTIONS = {
    Misto: "50% Forza / 50% Ipertrofia: esercizi fondamentali pesanti (4×5–6, rec. 150–180s) uniti a complementari e superserie ad alto volume (3×8–15, rec. 60–90s).",
    Powerbuilding: "Powerbuilding: Top-Set pesante di Forza + Back-Off (−10%) sui fondamentali multiarticolari, unito a DDP per singola serie sui complementari e Rep-Goal/Myo-Reps su braccia e isolamenti.",
    Forza: "Solo Forza: focus su multiarticolari principali con 4 serie da 4–6 ripetizioni, recuperi ampi (150–180s) e massimo controllo tecnico.",
    Ipertrofia: "Solo Ipertrofia: più ripetizioni (8–15 rip.), recuperi calibrati (60–150s), DDP e superserie braccia per massimizzare volume e stimolo muscolare."
  };

  function ensureProposedCatalogEntries(proposed) {
    (proposed || []).forEach(r => {
      (r.exercises || []).forEach(ex => {
        const existing = state.catalog.find(c =>
          (ex.catalogId && c.id === ex.catalogId) || S.normalizeName(c.name) === S.normalizeName(ex.name)
        );
        if (existing) {
          ex.catalogId = existing.id;
        } else {
          const newId = ex.catalogId || S.uid("cat");
          ex.catalogId = newId;
          const entry = {
            id: newId,
            name: ex.name,
            muscleGroup: ex.muscleGroup,
            defaultRestSec: ex.restSec,
            defaultStimulus: ex.stimulus || "Ipertrofia",
            note: ex.note || ""
          };
          if (S.parseNum(ex.weightStep) > 0) {
            entry.weightStep = Math.round(S.parseNum(ex.weightStep) * 100) / 100;
          }
          if (ex.maxWeight != null) {
            entry.maxWeight = S.normalizeMaxWeight(ex.maxWeight);
          }
          state.catalog.push(entry);
        }
      });
    });
  }

  function openPersonalTrainerModal(initialGoal) {
    if (!PT) {
      openGoalProposalModal(initialGoal || state.prefs.trainingGoal || "Misto");
      return;
    }

    const saved = (state.prefs && state.prefs.trainerProfile && typeof state.prefs.trainerProfile === "object")
      ? state.prefs.trainerProfile
      : {};
    const validGoal = (initialGoal && PT.OBJECTIVES[initialGoal])
      ? initialGoal
      : (PT.OBJECTIVES[saved.objective] ? saved.objective : (PT.OBJECTIVES[state.prefs.trainingGoal] ? state.prefs.trainingGoal : "Ipertrofia"));

    const profile = {
      objective: validGoal,
      days: Math.max(2, Math.min(6, parseInt(saved.days, 10) || 3)),
      split: saved.split || "auto",
      durationMin: Math.max(30, Math.min(100, parseInt(saved.durationMin, 10) || 60)),
      level: PT.LEVEL_CONFIG[saved.level] ? saved.level : "intermedio",
      equipment: PT.EQUIPMENT_PROFILES[saved.equipment] ? saved.equipment : "full_gym",
      priorities: Array.isArray(saved.priorities) ? saved.priorities.slice(0, 2) : [],
      joints: Array.isArray(saved.joints) ? saved.joints.slice() : [],
      seed: 0
    };

    let customNotes = "";
    let aiCfg = PT.loadAiConfig();
    let aiPanelOpen = false;
    let aiLoading = false;
    let result = null;
    let activateCycle = true;

    const buildContext = () => ({
      catalog: state.catalog,
      getBestHistorical1RM,
      weightStep: getPreferredRoundingStep()
    });

    const saveProfilePrefs = () => {
      state.prefs.trainerProfile = {
        objective: profile.objective,
        days: profile.days,
        split: profile.split,
        durationMin: profile.durationMin,
        level: profile.level,
        equipment: profile.equipment,
        priorities: profile.priorities.slice(0, 2),
        joints: profile.joints.slice()
      };
      if (["Misto", "Powerbuilding", "Forza", "Ipertrofia"].includes(profile.objective)) {
        state.prefs.trainingGoal = profile.objective;
      }
      persist();
    };

    const applyGeneratedProgram = mode => {
      if (!result || !result.routines || !result.routines.length) return;
      ensureProposedCatalogEntries(result.routines);
      const ids = result.routines.map(r => r.id);

      if (mode === "replace") {
        state.routines = result.routines;
        state.activeRoutineId = result.routines[0].id;
        state.manageRoutineId = result.routines[0].id;
        state.drafts = {};
        T.closeRestTimer();
        T.resetSessionTimer();
        state.activeSession.routineId = null;
        recoveryBannerDismissed = true;
      } else {
        state.routines.push(...result.routines);
        state.manageRoutineId = result.routines[0].id;
      }

      if (activateCycle && ids.length >= 2) {
        state.prefs.routineCycleEnabled = true;
        state.prefs.routineCycleIds = ids;
      } else if (mode === "replace") {
        state.prefs.routineCycleEnabled = false;
        state.prefs.routineCycleIds = [];
      }

      saveProfilePrefs();
      renderRecoveryBanner();
      if (currentTab === "train") renderTrainView();
      else if (currentTab === "manage") renderManageView();
      else if (currentTab === "data") renderDataView();
      else if (currentTab === "progress") renderProgressView();

      const cycMsg = (activateCycle && ids.length >= 2) ? " + Ciclo automatico attivo!" : "!";
      showToast(
        mode === "replace"
          ? `Programma ${result.routines.length} giorni attivato${cycMsg}`
          : `Aggiunte ${result.routines.length} schede${cycMsg}`,
        "success"
      );
    };

    function renderStep1() {
      const obj = PT.OBJECTIVES[profile.objective] || PT.OBJECTIVES.Ipertrofia;
      const objChips = Object.keys(PT.OBJECTIVES).map(key => {
        const o = PT.OBJECTIVES[key];
        return `<button type="button" class="pt-chip ${profile.objective === key ? "active" : ""} js-pt-obj" data-val="${esc(key)}">${esc(o.label)}</button>`;
      }).join("");

      const dayChips = [2, 3, 4, 5, 6].map(d => `
        <button type="button" class="pt-chip ${profile.days === d ? "active" : ""} js-pt-days" data-val="${d}">${d} gg</button>
      `).join("");

      const splitDefs = [
        { id: "auto", label: "Auto (Consigliato)" },
        { id: "full_body", label: "Full Body" },
        { id: "upper_lower", label: "Upper/Lower" },
        { id: "ppl", label: "Push/Pull/Legs" }
      ];
      const splitChips = splitDefs.map(sp => `
        <button type="button" class="pt-chip ${profile.split === sp.id ? "active" : ""} js-pt-split" data-val="${esc(sp.id)}">${esc(sp.label)}</button>
      `).join("");

      const durChips = [40, 60, 75].map(m => `
        <button type="button" class="pt-chip ${profile.durationMin === m ? "active" : ""} js-pt-dur" data-val="${m}">${m} min</button>
      `).join("");

      const levelChips = Object.keys(PT.LEVEL_CONFIG).map(lv => `
        <button type="button" class="pt-chip ${profile.level === lv ? "active" : ""} js-pt-lvl" data-val="${esc(lv)}">${esc(PT.LEVEL_CONFIG[lv].label)}</button>
      `).join("");

      const eqChips = Object.keys(PT.EQUIPMENT_PROFILES).map(eq => `
        <button type="button" class="pt-chip ${profile.equipment === eq ? "active" : ""} js-pt-eq" data-val="${esc(eq)}">${esc(PT.EQUIPMENT_PROFILES[eq].label)}</button>
      `).join("");

      const prioMuscles = ["Petto", "Schiena", "Spalle", "Quadricipiti", "Femorali/Glutei", "Bicipiti", "Tricipiti", "Polpacci"];
      const prioChips = prioMuscles.map(mg => `
        <button type="button" class="pt-chip ${profile.priorities.includes(mg) ? "active-emerald" : ""} js-pt-prio" data-val="${esc(mg)}">${esc(mg)}</button>
      `).join("");

      const jointDefs = [
        { id: "shoulder", label: "🛡️ Spalle" },
        { id: "knee", label: "🛡️ Ginocchia" },
        { id: "lowerBack", label: "🛡️ Schiena bassa" }
      ];
      const jointChips = jointDefs.map(j => `
        <button type="button" class="pt-chip ${profile.joints.includes(j.id) ? "active-warn" : ""} js-pt-joint" data-val="${esc(j.id)}">${esc(j.label)}</button>
      `).join("");

      const hasKey = Boolean(aiCfg.apiKey);
      const bodyHtml = `
        <div style="max-height:60vh; overflow-y:auto; padding-right:2px;">
          <p style="margin:0 0 8px; font-size:0.78rem; color:var(--text-muted); line-height:1.38;">
            Motore evidence-based (2024–2026) <strong>100% offline</strong> con calibrazione sui tuoi massimali 1RM, più opzione AI esterna facoltativa.
          </p>

          <div class="pt-section-label">1. Stimolo / Obiettivo</div>
          <div class="pt-chips-wrap">${objChips}</div>
          <div style="margin-top:6px; padding:7px 9px; border-radius:9px; background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.22); font-size:0.73rem; color:#bae6fd; line-height:1.35;">
            ${esc(obj.rationale)}
          </div>

          <div class="pt-section-label">2. Frequenza &amp; Split</div>
          <div class="pt-chips-wrap" style="margin-bottom:6px;">${dayChips}</div>
          <div class="pt-chips-wrap">${splitChips}</div>

          <div class="pt-section-label">3. Durata seduta &amp; Livello</div>
          <div class="pt-chips-wrap" style="margin-bottom:6px;">${durChips}</div>
          <div class="pt-chips-wrap">${levelChips}</div>

          <div class="pt-section-label">4. Attrezzatura disponibile</div>
          <div class="pt-chips-wrap">${eqChips}</div>

          <div class="pt-section-label">5. Focus muscoli prioritari (opzionale, max 2)</div>
          <div class="pt-chips-wrap">${prioChips}</div>

          <div class="pt-section-label">6. Articolazioni da proteggere (opzionale)</div>
          <div class="pt-chips-wrap">${jointChips}</div>

          <details id="ptAiDetails" class="pt-ai-box" ${aiPanelOpen ? "open" : ""}>
            <summary>
              <span>🤖 AI Esterna (opzionale)</span>
              <span style="font-size:0.7rem; color:${hasKey ? "#86efac" : "var(--text-muted)"};">${hasKey ? "✓ API pronta" : "Configura ▾"}</span>
            </summary>
            <div style="margin-top:9px; display:flex; flex-direction:column; gap:8px;">
              <div class="form-group" style="margin:0;">
                <label for="ptCustomNotes" class="form-label" style="font-size:0.72rem;">Richieste specifiche per l'AI (facoltativo)</label>
                <textarea id="ptCustomNotes" class="textarea-field" style="min-height:54px; font-size:0.8rem;" placeholder="Es. Enfasi spalle laterali e petto alto, niente stacchi da terra, max 50 min...">${esc(customNotes)}</textarea>
              </div>
              <div class="pt-chips-wrap">
                <button type="button" class="pt-chip ${aiCfg.provider === "gemini" ? "active" : ""} js-pt-ai-prov" data-val="gemini">Google Gemini</button>
                <button type="button" class="pt-chip ${aiCfg.provider === "openai" ? "active" : ""} js-pt-ai-prov" data-val="openai">OpenAI / Compatibile</button>
              </div>
              <div class="form-row-2" style="gap:6px;">
                <div class="form-group" style="margin:0;">
                  <label for="ptAiModel" class="form-label" style="font-size:0.7rem;">Modello</label>
                  <input id="ptAiModel" class="input-field" style="min-height:36px; font-size:0.8rem;" type="text" value="${esc(aiCfg.model)}" placeholder="${aiCfg.provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini"}" />
                </div>
                <div class="form-group" style="margin:0;">
                  <label for="ptAiKey" class="form-label" style="font-size:0.7rem;">API Key</label>
                  <input id="ptAiKey" class="input-field" style="min-height:36px; font-size:0.8rem;" type="password" autocomplete="off" value="${esc(aiCfg.apiKey)}" placeholder="Incolla chiave API" />
                </div>
              </div>
              ${aiCfg.provider === "openai" ? `
                <div class="form-group" style="margin:0;">
                  <label for="ptAiEndpoint" class="form-label" style="font-size:0.7rem;">Endpoint Chat Completions</label>
                  <input id="ptAiEndpoint" class="input-field" style="min-height:36px; font-size:0.76rem;" type="url" value="${esc(aiCfg.endpoint)}" placeholder="https://api.openai.com/v1/chat/completions" />
                </div>
              ` : ""}
              <div style="display:flex; gap:6px;">
                <button type="button" id="btnPtSaveAiCfg" class="btn btn-secondary btn-sm" style="flex:1;">💾 Salva API</button>
                ${hasKey ? `<button type="button" id="btnPtClearAiKey" class="btn btn-danger btn-sm">Rimuovi</button>` : ""}
              </div>
              <div style="font-size:0.68rem; color:var(--text-dim); line-height:1.3;">
                🔒 La chiave resta solo sul tuo telefono in memoria separata e non viene mai esportata nei backup JSON.
              </div>
            </div>
          </details>
        </div>
      `;

      const syncAiInputsFromDom = () => {
        const notesEl = document.getElementById("ptCustomNotes");
        if (notesEl) customNotes = notesEl.value.trim();
        const modEl = document.getElementById("ptAiModel");
        if (modEl) aiCfg.model = modEl.value.trim() || aiCfg.model;
        const keyEl = document.getElementById("ptAiKey");
        if (keyEl) aiCfg.apiKey = keyEl.value.trim();
        const epEl = document.getElementById("ptAiEndpoint");
        if (epEl) aiCfg.endpoint = epEl.value.trim() || aiCfg.endpoint;
      };

      const buttons = [
        { label: "Chiudi", className: "btn-secondary" }
      ];
      if (hasKey) {
        buttons.push({
          label: aiLoading ? "⏳ Generazione AI..." : "🤖 Genera con AI",
          className: "btn-secondary",
          onClick: () => {
            if (aiLoading) return true;
            syncAiInputsFromDom();
            aiCfg = PT.saveAiConfig(aiCfg);
            aiLoading = true;
            renderStep1();
            (async () => {
              try {
                saveProfilePrefs();
                result = await PT.generateWithExternalAi(profile, customNotes, buildContext(), aiCfg);
                activateCycle = result.routines.length >= 2;
                aiLoading = false;
                renderStep2();
              } catch (err) {
                aiLoading = false;
                renderStep1();
                showToast((err && err.message) || "Errore API esterna: usa il motore offline", "danger");
              }
            })();
            return true;
          }
        });
      }
      buttons.push({
        label: "✨ Genera Offline",
        className: "btn-primary",
        onClick: () => {
          syncAiInputsFromDom();
          saveProfilePrefs();
          result = PT.generateProgram(profile, buildContext());
          activateCycle = result.routines.length >= 2;
          renderStep2();
          return true;
        }
      });

      openModal({
        title: "🧑‍🏫 Personal Trainer",
        bodyHtml,
        buttons
      });

      const body = document.getElementById("modalBody");
      if (!body) return;

      const detailsEl = document.getElementById("ptAiDetails");
      if (detailsEl) {
        detailsEl.addEventListener("toggle", () => { aiPanelOpen = detailsEl.open; });
      }

      body.querySelectorAll(".js-pt-obj").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom(); profile.objective = btn.dataset.val; renderStep1();
      }));
      body.querySelectorAll(".js-pt-days").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom(); profile.days = parseInt(btn.dataset.val, 10) || 3; renderStep1();
      }));
      body.querySelectorAll(".js-pt-split").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom(); profile.split = btn.dataset.val; renderStep1();
      }));
      body.querySelectorAll(".js-pt-dur").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom(); profile.durationMin = parseInt(btn.dataset.val, 10) || 60; renderStep1();
      }));
      body.querySelectorAll(".js-pt-lvl").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom(); profile.level = btn.dataset.val; renderStep1();
      }));
      body.querySelectorAll(".js-pt-eq").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom(); profile.equipment = btn.dataset.val; renderStep1();
      }));
      body.querySelectorAll(".js-pt-prio").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom();
        const val = btn.dataset.val;
        const idx = profile.priorities.indexOf(val);
        if (idx >= 0) profile.priorities.splice(idx, 1);
        else {
          if (profile.priorities.length >= 2) profile.priorities.shift();
          profile.priorities.push(val);
        }
        renderStep1();
      }));
      body.querySelectorAll(".js-pt-joint").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom();
        const val = btn.dataset.val;
        const idx = profile.joints.indexOf(val);
        if (idx >= 0) profile.joints.splice(idx, 1);
        else profile.joints.push(val);
        renderStep1();
      }));
      body.querySelectorAll(".js-pt-ai-prov").forEach(btn => btn.addEventListener("click", () => {
        hapticTap(8); syncAiInputsFromDom();
        aiCfg.provider = btn.dataset.val;
        aiCfg.model = aiCfg.provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini";
        aiPanelOpen = true;
        renderStep1();
      }));

      const saveAiBtn = document.getElementById("btnPtSaveAiCfg");
      if (saveAiBtn) {
        saveAiBtn.addEventListener("click", () => {
          syncAiInputsFromDom();
          aiCfg = PT.saveAiConfig(aiCfg);
          aiPanelOpen = true;
          showToast(aiCfg.apiKey ? "Chiave API salvata sul dispositivo!" : "Impostazioni AI aggiornate", "success");
          renderStep1();
        });
      }
      const clearAiBtn = document.getElementById("btnPtClearAiKey");
      if (clearAiBtn) {
        clearAiBtn.addEventListener("click", () => {
          aiCfg = PT.clearAiApiKey();
          aiPanelOpen = true;
          showToast("Chiave API rimossa");
          renderStep1();
        });
      }
    }

    function renderStep2() {
      if (!result) return renderStep1();
      const audit = result.audit;
      const obj = PT.OBJECTIVES[profile.objective] || PT.OBJECTIVES.Ipertrofia;

      const volBarsHtml = (audit.weeklyVolumes || []).map(v => {
        const mrv = (v.landmarks && v.landmarks.mrv) || 20;
        const pct = Math.min(100, Math.round((v.total / mrv) * 100));
        const cls = v.zone === "high_mrv" ? "is-mrv" : (v.zone === "optimal_mav" ? "is-mav" : "is-mev");
        return `
          <div class="pt-vol-row">
            <span style="font-weight:700; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(v.muscleGroup)}</span>
            <div class="pt-vol-track"><div class="pt-vol-fill ${cls}" style="width:${pct}%;"></div></div>
            <span style="text-align:right; font-weight:800; color:var(--text-muted);">${formatDec(v.total)} s</span>
          </div>
        `;
      }).join("");

      const reasonsHtml = (audit.reasons || []).map(rs => `
        <div style="font-size:0.74rem; color:var(--text-muted); margin-bottom:5px; line-height:1.35;">
          <strong style="color:var(--text);">${esc(rs.icon)} ${esc(rs.label)}:</strong> ${esc(rs.detail)}
        </div>
      `).join("");

      const routinesHtml = result.routines.map((r, rIdx) => {
        const mins = audit.dayDurations && audit.dayDurations[rIdx] ? audit.dayDurations[rIdx] : PT.estimateSessionMinutes(r.exercises);
        return `
          <div class="goal-preview-card">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:2px;">
              <div style="font-weight:800; font-size:0.88rem;">${esc(r.name)}</div>
              <span style="font-size:0.7rem; font-weight:800; color:#7dd3fc; white-space:nowrap;">~${mins} min</span>
            </div>
            <div style="font-size:0.72rem; color:var(--text-muted); margin-bottom:6px;">${esc(r.subtitle)}</div>
            <div>
              ${r.exercises.map((ex, eIdx) => {
                const mLabel = S.TRAINING_METHODS[ex.progressionMethod] ? S.TRAINING_METHODS[ex.progressionMethod].short : "";
                return `
                  <div class="pt-ex-row">
                    <div style="min-width:0;">
                      <div style="font-weight:800; color:var(--text);">${esc(ex.name)}${ex.supersetGroupId ? ` <span style="color:#e9d5ff; font-size:0.68rem;">(SS)</span>` : ""}</div>
                      <div style="font-size:0.7rem; color:var(--text-muted);">
                        ${ex.sets}×${esc(ex.repsTarget)}${ex.defaultWeight > 0 ? ` · <strong>${formatDec(ex.defaultWeight)} kg</strong>` : ""} · Rec ${ex.restSec}s${mLabel ? ` · ${esc(mLabel)}` : ""}
                      </div>
                    </div>
                    <button type="button" class="pt-swap-btn js-pt-swap" data-ridx="${rIdx}" data-eidx="${eIdx}" title="Sostituisci con variante sicura">🔄</button>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        `;
      }).join("");

      const bodyHtml = `
        <div style="max-height:60vh; overflow-y:auto; padding-right:2px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <span style="font-size:0.76rem; font-weight:800; color:#86efac;">
              ${result.source === "ai" ? "🤖 Generato da AI Esterna" : "🧠 Motore Scientifico 2026"}
            </span>
            <span style="font-size:0.74rem; color:var(--text-muted); font-weight:700;">${esc(audit.splitName)}</span>
          </div>

          <div class="pt-audit-kpi">
            <div class="pt-audit-tile"><strong>~${audit.avgDurationMin}m</strong><span>Durata media</span></div>
            <div class="pt-audit-tile"><strong>${audit.pullPushRatio}:1</strong><span>Tirata / Spinta</span></div>
            <div class="pt-audit-tile"><strong>${audit.stretchPct}%</strong><span>Allungamento</span></div>
          </div>

          <details class="pt-ai-box" style="margin-top:0; margin-bottom:10px; border-color:rgba(56,189,248,0.32);">
            <summary style="color:#7dd3fc;">
              <span>📊 Audit Scientifico &amp; Volumi MEV/MAV/MRV</span>
              <span style="font-size:0.7rem;">Espandi ▾</span>
            </summary>
            <div style="margin-top:9px;">
              ${reasonsHtml}
              <div style="margin-top:8px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.07);">
                <div style="font-size:0.68rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:5px;">Serie settimanali (dirette + ½ indirette)</div>
                ${volBarsHtml}
              </div>
            </div>
          </details>

          ${routinesHtml}

          ${result.routines.length >= 2 ? `
            <label style="display:flex; align-items:center; gap:9px; padding:9px 10px; border-radius:11px; background:rgba(34,197,94,0.1); border:1px solid rgba(74,222,128,0.35); margin-top:6px; cursor:pointer;">
              <input type="checkbox" id="ptActivateCycleCb" ${activateCycle ? "checked" : ""} style="width:18px; height:18px; accent-color:#22c55e;" />
              <span style="font-size:0.78rem; font-weight:700; color:#dcfce7;">🔁 Attiva subito nel Ciclo Schede automatico</span>
            </label>
          ` : ""}
          <p style="margin:8px 0 0; font-size:0.74rem; color:#86efac;">
            ✓ Storico sedute e catalogo esercizi restano intatti. Tocca 🔄 per cambiare un esercizio.
          </p>
        </div>
      `;

      openModal({
        title: `Programma · ${obj.label}`,
        bodyHtml,
        buttons: [
          { label: "← Modifica", className: "btn-secondary", onClick: () => { renderStep1(); return true; } },
          {
            label: "🎲 Variante",
            className: "btn-secondary",
            onClick: () => {
              profile.seed = (profile.seed || 0) + 1;
              result = PT.generateProgram(profile, buildContext());
              renderStep2();
              showToast("Nuova variante generata!", "success");
              return true;
            }
          },
          { label: "Aggiungi", className: "btn-secondary", onClick: () => applyGeneratedProgram("append") },
          { label: "Attiva Schede", className: "btn-primary", onClick: () => applyGeneratedProgram("replace") }
        ]
      });

      const body = document.getElementById("modalBody");
      if (!body) return;

      const cycCb = document.getElementById("ptActivateCycleCb");
      if (cycCb) {
        cycCb.addEventListener("change", () => { activateCycle = cycCb.checked; });
      }

      body.querySelectorAll(".js-pt-swap").forEach(btn => {
        btn.addEventListener("click", () => {
          const rIdx = parseInt(btn.dataset.ridx, 10);
          const eIdx = parseInt(btn.dataset.eidx, 10);
          const routine = result.routines[rIdx];
          const oldEx = routine && routine.exercises[eIdx];
          if (!oldEx) return;
          const alts = PT.getAlternativesForExercise(oldEx, profile);
          if (!alts.length) {
            showToast("Nessuna alternativa sicura disponibile per questa attrezzatura", "danger");
            return;
          }
          const altsHtml = alts.map((a, idx) => `
            <button type="button" class="picker-option-btn js-pt-alt-pick" data-idx="${idx}">
              <div class="picker-option-main">
                <div class="picker-option-name" style="text-transform:none; letter-spacing:0;">${esc(a.name)}</div>
                <div class="picker-option-sub">${esc(a.muscleGroup)}${a.stretch ? " · Alto stretch" : ""}${a.note ? ` · ${esc(a.note)}` : ""}</div>
              </div>
            </button>
          `).join("");
          openPickerSheet(`Sostituisci: ${oldEx.name}`, `<div class="picker-list">${altsHtml}</div>`);
          const pBody = document.getElementById("pickerBody");
          if (pBody) {
            pBody.querySelectorAll(".js-pt-alt-pick").forEach(pBtn => {
              pBtn.addEventListener("click", () => {
                hapticTap(10);
                const alt = alts[parseInt(pBtn.dataset.idx, 10)];
                if (alt) {
                  routine.exercises[eIdx] = PT.buildSwappedExercise(oldEx, alt, profile, buildContext());
                  result.audit = PT.computeProgramAudit(result.routines, profile, obj, result.audit.splitName);
                  closePickerSheet();
                  renderStep2();
                  showToast(`Sostituito con ${alt.name}`, "success");
                }
              });
            });
          }
        });
      });
    }

    renderStep1();
  }

  function generateGoalRoutinesForUser(goal) {
    const proposed = S.buildGoalRoutinesTemplate(goal);
    proposed.forEach(r => {
      r.exercises.forEach(ex => {
        const catMatch = (state.catalog || []).find(c =>
          (ex.catalogId && c.id === ex.catalogId) || S.normalizeName(c.name) === S.normalizeName(ex.name)
        );
        if (catMatch && S.parseNum(catMatch.weightStep) > 0) {
          ex.weightStep = Math.round(S.parseNum(catMatch.weightStep) * 100) / 100;
        }
        const best1RM = getBestHistorical1RM(ex);
        if (best1RM > 0) {
          const isForza = ex.focus === "Forza" || ex.stimulus === "Forza";
          const pct = isForza ? 0.825 : 0.70;
          const step = getPreferredRoundingStep();
          const calibrated = S.roundToGymStep(best1RM * pct, step);
          if (calibrated > 0) ex.defaultWeight = calibrated;
        }
      });
    });
    return proposed;
  }

  function openGoalProposalModal(goal) {
    const chosenGoal = GOAL_DESCRIPTIONS[goal] ? goal : "Misto";
    const proposed = generateGoalRoutinesForUser(chosenGoal);

    const previewHtml = proposed.map(r => `
      <div class="goal-preview-card">
        <div style="font-weight:800; font-size:0.9rem; margin-bottom:3px;">${esc(r.name)}</div>
        <div style="font-size:0.75rem; color:var(--text-muted); margin-bottom:6px;">${esc(r.subtitle)}</div>
        <ul style="margin:0; padding-left:16px; font-size:0.78rem; color:var(--text); line-height:1.45;">
          ${r.exercises.map(ex => `
            <li>
              <strong>${esc(ex.name)}</strong> · ${ex.sets}×${esc(ex.repsTarget)}
              ${ex.defaultWeight > 0 ? ` · ${formatDec(ex.defaultWeight)} kg` : ""}
              · Rec ${ex.restSec}s
              ${ex.supersetGroupId ? ` <span style="color:#e9d5ff;">(SS)</span>` : ""}
            </li>
          `).join("")}
        </ul>
      </div>
    `).join("");

    openModal({
      title: `Proposta Schede · ${chosenGoal}`,
      bodyHtml: `
        <p style="margin-top:0; font-size:0.86rem; color:var(--text-muted);">
          ${esc(GOAL_DESCRIPTIONS[chosenGoal])}
        </p>
        <div style="max-height:52vh; overflow-y:auto;">${previewHtml}</div>
        <p style="margin-bottom:0; font-size:0.78rem; color:#86efac;">
          ✓ Lo storico allenamenti e il catalogo resteranno sempre intatti.
        </p>
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Aggiungi alle attuali",
          className: "btn-secondary",
          onClick: () => {
            ensureProposedCatalogEntries(proposed);
            state.routines.push(...proposed);
            state.manageRoutineId = proposed[0].id;
            persist();
            renderDataView();
            showToast(`Aggiunte 3 schede (${chosenGoal})!`, "success");
          }
        },
        {
          label: "Sostituisci schede",
          className: "btn-primary",
          onClick: () => {
            ensureProposedCatalogEntries(proposed);
            state.routines = proposed;
            state.activeRoutineId = proposed[0].id;
            state.manageRoutineId = proposed[0].id;
            state.drafts = {};
            T.closeRestTimer();
            T.resetSessionTimer();
            state.activeSession.routineId = null;
            recoveryBannerDismissed = true;
            persist();
            renderRecoveryBanner();
            renderDataView();
            showToast(`Nuove schede ${chosenGoal} attivate!`, "success");
          }
        }
      ]
    });
  }

  function updateGoalDescriptionUI(goal) {
    const box = document.getElementById("goalDescriptionText");
    if (box) box.textContent = GOAL_DESCRIPTIONS[goal] || GOAL_DESCRIPTIONS.Misto;
  }

  function markBackupDone(skipExternalSync) {
    if (!state || !state.prefs) return;
    state.prefs.lastBackupAt = Date.now();
    state.prefs.lastBackupReminderAt = 0;
    persist(skipExternalSync === true);
    renderBackupStatus();
  }

  function renderBackupStatus() {
    const el = document.getElementById("backupStatusLine");
    if (!el) return;
    const last = Number(state.prefs.lastBackupAt) || 0;
    if (!last) {
      el.textContent = state.history.length
        ? "⚠️ Nessun backup ancora eseguito: esporta ora una copia dei dati."
        : "Nessun backup ancora eseguito.";
      el.classList.toggle("is-stale", state.history.length > 0);
      return;
    }

    const days = Math.max(0, Math.floor((Date.now() - last) / 86400000));
    const dateTxt = new Date(last).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
    el.textContent = days === 0
      ? `✅ Ultimo backup: oggi (${dateTxt}).`
      : `Ultimo backup: ${dateTxt} (${days} ${days === 1 ? "giorno" : "giorni"} fa).`;
    el.classList.toggle("is-stale", days >= 14);
    if (days >= 14) el.textContent += " Consigliato un nuovo export.";
  }

  async function renderStorageHealth() {
    const el = document.getElementById("storageHealthLine");
    const btn = document.getElementById("btnPersistStorage");
    if (!el) return;

    el.textContent = "Verifica spazio locale…";
    const lines = [];
    let persisted = null;
    let usagePct = null;

    if (navigator.storage && typeof navigator.storage.estimate === "function") {
      try {
        const est = await navigator.storage.estimate();
        const usage = Number(est.usage) || 0;
        const quota = Number(est.quota) || 0;
        if (quota > 0) {
          const pct = Math.min(100, (usage / quota) * 100);
          usagePct = pct;
          lastStorageUsagePct = pct;
          lines.push(`Spazio usato: ${formatBytes(usage)} su ${formatBytes(quota)} (${pct < 0.1 ? "<0,1" : formatDec(pct)}%).`);
          if (pct >= STORAGE_WARN_RATIO * 100) {
            lines.push(`⚠️ Spazio oltre il ${Math.round(STORAGE_WARN_RATIO * 100)}%: esporta lo storico in CSV e archivia le sedute vecchie.`);
          }
        } else {
          lines.push(`Spazio usato: ${formatBytes(usage)}.`);
        }
      } catch (err) {
        console.error("Stima dello spazio non disponibile:", err);
        lines.push("Stima dello spazio non disponibile.");
      }
    } else {
      lines.push("Stima dello spazio non supportata da questo browser.");
    }

    if (navigator.storage && typeof navigator.storage.persisted === "function") {
      try {
        persisted = await navigator.storage.persisted();
      } catch (err) {
        console.error("Verifica archiviazione persistente fallita:", err);
        persisted = null;
      }
      if (persisted === true) {
        lines.push("✅ Archiviazione persistente attiva: il browser non dovrebbe cancellare i dati automaticamente.");
      } else if (persisted === false) {
        lines.push("⚠️ Archiviazione non persistente: il browser può cancellare i dati se lo spazio scarseggia.");
      }
    } else {
      lines.push("Archiviazione persistente non supportata da questo browser.");
    }

    el.innerHTML = lines.map(line => `<div>${esc(line)}</div>`).join("");
    if (btn) {
      btn.disabled = persisted === true;
      btn.textContent = persisted === true
        ? "Archiviazione già protetta"
        : "Proteggi i dati dallo svuotamento automatico";
    }
    renderStorageHealthActions(usagePct);
  }

  function getArchivableHistorySessions() {
    const cutoff = Date.now() - HISTORY_ARCHIVE_AGE_MS;
    return (state && Array.isArray(state.history) ? state.history : []).filter(sess => {
      if (!sess || sess.archived) return false;
      const t = new Date(sess.dateISO).getTime();
      return Number.isFinite(t) && t < cutoff;
    });
  }

  function renderStorageHealthActions(usagePct) {
    const box = document.getElementById("storageHealthActions");
    if (!box) return;
    const pct = usagePct != null ? usagePct : lastStorageUsagePct;
    const warn = pct != null && pct >= STORAGE_WARN_RATIO * 100;
    const oldCount = getArchivableHistorySessions().length;
    if (!warn && oldCount === 0) {
      box.style.display = "none";
      box.innerHTML = "";
      return;
    }
    box.style.display = "flex";
    box.innerHTML = `
      ${warn ? `<div class="storage-health-line" style="color:#fde68a;">⚠️ Spazio locale oltre il ${Math.round(STORAGE_WARN_RATIO * 100)}%: esporta lo storico o archivia le sedute vecchie. Nessun dato viene cancellato automaticamente.</div>` : ""}
      <button id="btnStorageExportCsv" class="btn btn-secondary btn-sm btn-block" type="button">
        📊 Esporta Storico (.csv per Excel)
      </button>
      ${oldCount > 0 ? `<button id="btnArchiveOldHistory" class="btn btn-secondary btn-sm btn-block" type="button">
        🗂️ Archivia sedute oltre 12 mesi (${oldCount})
      </button>` : ""}
    `;
    const csvBtn = document.getElementById("btnStorageExportCsv");
    if (csvBtn) csvBtn.addEventListener("click", exportHistoryCsv);
    const archBtn = document.getElementById("btnArchiveOldHistory");
    if (archBtn) archBtn.addEventListener("click", archiveOldHistorySessions);
  }

  function archiveOldHistorySessions() {
    const targets = getArchivableHistorySessions();
    if (!targets.length) {
      showToast("Nessuna seduta più vecchia di 12 mesi da archiviare", "info");
      return;
    }
    const prevFlags = targets.map(s => ({ id: s.id, archived: s.archived, archivedAt: s.archivedAt }));
    const now = Date.now();
    targets.forEach(s => {
      s.archived = true;
      s.archivedAt = now;
    });
    persist();
    renderCurrentTab();
    showToast(
      `${targets.length} ${targets.length === 1 ? "seduta archiviata" : "sedute archiviate"} (dati conservati)`,
      "success",
      7000,
      {
        label: "Annulla",
        onClick: () => {
          prevFlags.forEach(flag => {
            const sess = state.history.find(x => x.id === flag.id);
            if (!sess) return;
            if (flag.archived === undefined) delete sess.archived;
            else sess.archived = flag.archived;
            if (flag.archivedAt === undefined) delete sess.archivedAt;
            else sess.archivedAt = flag.archivedAt;
          });
          persist();
          renderCurrentTab();
          showToast("Archiviazione annullata", "success");
        }
      }
    );
  }

  function cleanupStaleDraftsOnStartup() {
    if (!state || !state.drafts || typeof state.drafts !== "object") return 0;
    const now = Date.now();
    const removed = {};
    Object.keys(state.drafts).forEach(rid => {
      const d = state.drafts[rid];
      if (!d || typeof d !== "object") return;
      const exercises = d.exercises && typeof d.exercises === "object" ? d.exercises : {};
      const hasDone = Object.keys(exercises).some(eid =>
        Array.isArray(exercises[eid]) && exercises[eid].some(s => s && s.done)
      );
      if (hasDone) return; // preserva sempre le bozze con serie completate
      const updatedAt = Number(d.updatedAt) || 0;
      const routineExists = (state.routines || []).some(r => r.id === rid);
      const stale = !routineExists || (updatedAt > 0 && now - updatedAt > DRAFT_STALE_MS);
      if (!stale) return;
      removed[rid] = cloneJson(d);
      delete state.drafts[rid];
    });
    const ids = Object.keys(removed);
    if (!ids.length) return 0;
    persist(true);
    renderRecoveryBanner();
    renderTrainView();
    showToast(
      `${ids.length} ${ids.length === 1 ? "bozza inattiva rimossa" : "bozze inattive rimosse"} (oltre ${Math.round(DRAFT_STALE_MS / 86400000)} giorni senza serie completate)`,
      "success",
      7000,
      {
        label: "Annulla",
        onClick: () => {
          Object.keys(removed).forEach(rid => {
            state.drafts[rid] = removed[rid];
          });
          persist(true);
          renderRecoveryBanner();
          renderTrainView();
          showToast("Pulizia bozze annullata", "success");
        }
      }
    );
    return ids.length;
  }

  async function requestPersistentStorage() {
    if (!navigator.storage || typeof navigator.storage.persist !== "function") {
      showToast("Archiviazione persistente non supportata", "danger");
      return;
    }
    try {
      const granted = await navigator.storage.persist();
      showToast(
        granted ? "Archiviazione persistente attivata!" : "Il browser non ha concesso l'archiviazione persistente",
        granted ? "success" : "danger"
      );
    } catch (err) {
      console.error("Richiesta archiviazione persistente fallita:", err);
      showToast("Richiesta non riuscita", "danger");
    }
    renderStorageHealth();
  }

  function maybeRemindBackup() {
    if (!state || !state.history.length) return;
    const now = Date.now();
    const dayMs = 86400000;
    const lastBackupAt = Number(state.prefs.lastBackupAt) || 0;
    const lastReminderAt = Number(state.prefs.lastBackupReminderAt) || 0;
    const backupAgeMs = lastBackupAt ? now - lastBackupAt : Infinity;

    if (backupAgeMs < 14 * dayMs) return;
    if (lastReminderAt && now - lastReminderAt < 3 * dayMs) return;

    state.prefs.lastBackupReminderAt = now;
    persist();
    showToast(
      lastBackupAt
        ? "Backup consigliato: l'ultimo export ha più di 14 giorni"
        : "Backup consigliato: non hai ancora esportato i dati",
      "danger"
    );
  }

  function renderCorruptionBanner() {
    const el = document.getElementById("corruptionBanner");
    if (!el) return;
    const info = S.getLastLoadError ? S.getLastLoadError() : null;
    if (!info) {
      el.style.display = "none";
      el.innerHTML = "";
      return;
    }

    const recoveryNote = info.recoveredFromV2
      ? "I dati sono stati recuperati dal backup automatico v2."
      : "L'app è ripartita con le schede originali.";
    const copyNote = info.recoveryKey
      ? "Una copia del dato danneggiato è stata conservata: scaricala prima di continuare."
      : "Non è stato possibile conservare una copia: esporta subito un backup dei nuovi dati.";

    el.style.display = "block";
    el.innerHTML = `
      <div class="recovery-banner corruption-banner" role="alert">
        <div class="recovery-info">
          <div class="recovery-title">⚠️ Salvataggio locale danneggiato</div>
          <div class="recovery-sub">${esc(recoveryNote)} ${esc(copyNote)}</div>
        </div>
        <div class="recovery-actions">
          ${info.recoveryKey ? `<button type="button" class="btn btn-primary btn-sm" id="btnDownloadRecovery">Scarica copia</button>` : ""}
          <button type="button" class="btn btn-secondary btn-sm" id="btnDismissCorruption">Chiudi</button>
        </div>
      </div>
    `;

    const downloadBtn = document.getElementById("btnDownloadRecovery");
    if (downloadBtn) {
      downloadBtn.addEventListener("click", () => {
        const raw = S.getRecoveryData(info.recoveryKey);
        if (!raw) {
          showToast("Copia di recovery non più disponibile", "danger");
          return;
        }
        try {
          const blob = new Blob([raw], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `gymtracker-abc-recovery-${fileDateStamp()}.json`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast("Copia di recovery scaricata", "success");
        } catch (err) {
          console.error("Download della copia di recovery fallito:", err);
          showToast("Download non riuscito", "danger");
        }
      });
    }

    const dismissBtn = document.getElementById("btnDismissCorruption");
    if (dismissBtn) {
      dismissBtn.addEventListener("click", () => {
        el.style.display = "none";
      });
    }
  }

  function getExternalBackupPlugin() {
    return global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.ExternalBackup
      ? global.Capacitor.Plugins.ExternalBackup
      : null;
  }

  /* ------------------------------------------------------------------------
     BACKUP LOCALI PWA/BROWSER (IndexedDB, rotazione esplicita max 3 copie)
     ------------------------------------------------------------------------ */
  function openBackupDb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        reject(new Error("IndexedDB non supportata"));
        return;
      }
      const req = global.indexedDB.open("gymtracker-abc-backups", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("backups")) {
          const store = db.createObjectStore("backups", { keyPath: "id", autoIncrement: true });
          store.createIndex("savedAt", "savedAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB non disponibile"));
    }).catch(err => {
      idbPromise = null;
      throw err;
    });
    return idbPromise;
  }

  async function listBrowserBackups() {
    const db = await openBackupDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("backups", "readonly");
      const req = tx.objectStore("backups").getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        resolve(rows
          .filter(b => b && typeof b.content === "string")
          .sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0)));
      };
      req.onerror = () => reject(req.error || new Error("Lettura backup locali non riuscita"));
    });
  }

  async function pruneBrowserBackups(keep) {
    const limit = Math.max(1, Number(keep) || BROWSER_BACKUP_KEEP);
    const all = await listBrowserBackups();
    const excess = all.slice(limit);
    if (!excess.length) return all;
    const db = await openBackupDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("backups", "readwrite");
      const store = tx.objectStore("backups");
      excess.forEach(item => store.delete(item.id));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Pulizia backup locali non riuscita"));
      tx.onabort = () => reject(tx.error || new Error("Pulizia backup locali interrotta"));
    });
    return all.slice(0, limit);
  }

  async function saveBrowserBackup(content, filename) {
    try {
      const db = await openBackupDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("backups", "readwrite");
        const store = tx.objectStore("backups");
        store.add({
          filename: filename || `gymtracker-abc-backup-${fileDateStamp()}.json`,
          savedAt: Date.now(),
          content
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("Salvataggio backup locale non riuscito"));
        tx.onabort = () => reject(tx.error || new Error("Salvataggio backup locale interrotto"));
      });
      return await pruneBrowserBackups(BROWSER_BACKUP_KEEP);
    } catch (err) {
      console.warn("Backup locale browser non disponibile:", err);
      return null;
    }
  }

  async function getLatestBrowserBackup() {
    try {
      const rows = await listBrowserBackups();
      return rows[0] || null;
    } catch {
      return null;
    }
  }

  async function flushBrowserAutoBackup() {
    if (getExternalBackupPlugin() || !hasMeaningfulBackupData()) return false;
    const content = S.buildExportJsonString(state);
    const filename = `gymtracker-abc-backup-${fileDateStamp()}.json`;
    try {
      const latest = await getLatestBrowserBackup();
      if (latest) {
        if (latest.content === content) return false;
        if (Date.now() - (Number(latest.savedAt) || 0) < BROWSER_BACKUP_MIN_INTERVAL_MS) return false;
      }
    } catch { /* se IndexedDB non risponde, tenta comunque il salvataggio */ }
    const saved = await saveBrowserBackup(content, filename);
    if (saved) {
      markBackupDone(true);
      if (currentTab === "data") renderExternalBackupStatus();
      return true;
    }
    return false;
  }

  async function restoreExternalAutoBackup() {
    const ext = getExternalBackupPlugin();
    if (ext && typeof ext.readAutoBackup === "function") {
      try {
        const res = await ext.readAutoBackup();
        if (res && res.found && typeof res.content === "string" && res.content.trim()) {
          processImportedJsonText(res.content);
          return;
        }
      } catch (err) {
        console.error("Lettura auto-backup esterno non riuscita:", err);
      }
    }
    const latest = await getLatestBrowserBackup();
    if (latest && typeof latest.content === "string" && latest.content.trim()) {
      processImportedJsonText(latest.content);
      return;
    }
    showToast("Nessun auto-backup trovato: usa Importa da file (.json)", "danger");
  }

  function hasMeaningfulBackupData() {
    if (!state) return false;
    if (state.history && state.history.length > 0) return true;
    if (state.activeSession && (state.activeSession.startedAtMs > 0 || (state.activeSession.restTimer && state.activeSession.restTimer.active))) return true;
    const drafts = state.drafts || {};
    for (const rid of Object.keys(drafts)) {
      const d = drafts[rid];
      if (!d) continue;
      if ((d.note || "").trim()) return true;
      const exMap = d.exercises || {};
      for (const eid of Object.keys(exMap)) {
        if ((exMap[eid] || []).some(s => s && s.done)) return true;
      }
    }
    if ((state.routines || []).length !== 3) return true;
    return false;
  }

  function scheduleExternalAutoSync() {
    if (!hasMeaningfulBackupData()) return;
    if (getExternalBackupPlugin()) {
      if (extAutoSyncTimerId) clearTimeout(extAutoSyncTimerId);
      extAutoSyncTimerId = setTimeout(() => {
        extAutoSyncTimerId = null;
        flushExternalAutoSync();
      }, 3000);
      return;
    }
    if (browserBackupTimerId) clearTimeout(browserBackupTimerId);
    browserBackupTimerId = setTimeout(() => {
      browserBackupTimerId = null;
      flushBrowserAutoBackup();
    }, 3000);
  }

  async function flushExternalAutoSync(manualNotify) {
    const ext = getExternalBackupPlugin();
    if (!ext || typeof ext.syncToLinkedFolder !== "function") {
      if (manualNotify) {
        exportBackupFile();
      }
      return false;
    }
    if (!manualNotify && !hasMeaningfulBackupData()) return false;
    if (extAutoSyncInFlight) return false;
    extAutoSyncInFlight = true;
    try {
      const jsonStr = S.buildExportJsonString(state);
      const res = await ext.syncToLinkedFolder({
        filename: "gymtracker-autosave.json",
        content: jsonStr,
        fallbackDownloads: true
      });
      if (res && res.saved) {
        if (manualNotify) {
          markBackupDone(true);
          renderExternalBackupStatus();
          showToast(`Copia salvata in ${res.path || "memoria esterna"}!`, "success");
        } else if (currentTab === "data") {
          renderExternalBackupStatus();
        }
        return true;
      }
      if (manualNotify) {
        showToast("Collega una cartella oppure usa Esporta Backup (.json)", "danger");
      }
    } catch (err) {
      if (manualNotify) {
        showToast("Salvataggio esterno non riuscito", "danger");
      } else {
        console.warn("Auto-sync esterno non riuscito:", err);
      }
    } finally {
      extAutoSyncInFlight = false;
    }
    return false;
  }

  async function renderExternalBackupStatus() {
    const lineEl = document.getElementById("extBackupStatusLine");
    const linkBtn = document.getElementById("btnLinkExtFolder");
    const unlinkBtn = document.getElementById("btnUnlinkExtFolder");
    if (!lineEl) return;

    const ext = getExternalBackupPlugin();
    if (!ext || typeof ext.getBackupFolderInfo !== "function") {
      if (linkBtn) linkBtn.style.display = "none";
      if (unlinkBtn) unlinkBtn.style.display = "none";
      let backups = [];
      let available = true;
      try {
        backups = await listBrowserBackups();
      } catch {
        available = false;
      }
      const latest = backups[0];
      const lastTxt = latest
        ? `Ultimo backup locale: ${new Date(latest.savedAt).toLocaleString("it-IT")}.`
        : "Nessun backup locale salvato nel browser.";
      lineEl.innerHTML = `
        <div>PWA/Browser: backup ruotati in locale in IndexedDB (massimo ${BROWSER_BACKUP_KEEP} copie, le piu vecchie vengono rimosse). ${esc(lastTxt)}</div>
        <div>${available ? "Per una copia esterna usa Esporta Backup (.json) o Ripristina auto-backup esterno." : "IndexedDB non disponibile: usa Esporta Backup (.json)."}</div>
      `;
      return;
    }

    try {
      const info = await ext.getBackupFolderInfo();
      const parts = [];
      if (info && info.linked) {
        parts.push(`✅ Cartella collegata: <strong>${esc(info.folderLabel || "Esterna")}</strong> (auto-sync attivo su <code>gymtracker-autosave.json</code>, sovrascritto a ogni salvataggio).`);
        if (linkBtn) linkBtn.textContent = "📁 Cambia cartella auto-backup";
        if (unlinkBtn) unlinkBtn.style.display = "block";
      } else {
        if (info && info.supportsDownloads) {
          parts.push("📦 Auto-salvataggio attivo in <code>Download/GymTracker/gymtracker-autosave.json</code> (sovrascritto a ogni salvataggio, oppure collega una tua cartella).");
        } else {
          parts.push("⚠️ Collega una cartella esterna per salvare automaticamente anche fuori dall'APK.");
        }
        if (linkBtn) linkBtn.textContent = "📁 Collega cartella auto-backup esterna";
        if (unlinkBtn) unlinkBtn.style.display = "none";
      }
      if (info && info.lastSavedMs > 0) {
        const dt = new Date(info.lastSavedMs);
        parts.push(`Ultimo salvataggio esterno: ${dt.toLocaleDateString("it-IT")} ${dt.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}.`);
      }
      lineEl.innerHTML = parts.map(p => `<div>${p}</div>`).join("");
    } catch {
      lineEl.textContent = "Stato backup esterno non disponibile.";
    }
  }

  function syncNativeSessionPill() {
    if (!state || !T || typeof T.syncSessionPill !== "function") return;
    const enabled = Boolean(state.prefs && state.prefs.persistentNotchPill !== false && state.prefs.notifications !== false);
    const activeRoutine = (state.routines || []).find(r => r.id === state.activeRoutineId) || (state.routines || [])[0];
    const routineName = activeRoutine ? activeRoutine.name : "";
    const sess = state.activeSession || {};
    const startMs = (sess.startedAtMs > 0 && !sess.isPaused)
      ? Math.max(0, Date.now() - (T.getSessionElapsedSec ? T.getSessionElapsedSec() * 1000 : 0))
      : 0;
    // Evita di riavviare la notifica persistente a ogni render: aggiorna solo
    // quando cambiano scheda, stato del timer o preferenze.
    const sig = `${enabled ? 1 : 0}|${routineName}|${startMs > 0 ? 1 : 0}`;
    if (sig === lastNativePillSig) return;
    lastNativePillSig = sig;
    T.syncSessionPill(enabled, routineName, startMs);
  }

  async function renderAlarmSoundStatus() {
    const lineEl = document.getElementById("alarmSoundStatusLine");
    const pickBtn = document.getElementById("btnPickAlarmSound");
    const resetBtn = document.getElementById("btnResetAlarmSound");
    const volSlider = document.getElementById("prefAlarmVolume");
    const volLabel = document.getElementById("alarmVolumeValue");
    const savedPct = Math.min(100, Math.max(5, Math.round(Number(state && state.prefs ? state.prefs.alarmVolume : 85) || 85)));
    if (volSlider) volSlider.value = String(savedPct);
    if (volLabel) volLabel.textContent = `${savedPct}%`;
    if (!lineEl || !T.getAlarmSoundInfo) return;
    try {
      const info = await T.getAlarmSoundInfo();
      lineEl.textContent = `Suono: ${info.title || "Suono GymTracker (predefinito)"}`;
      if (pickBtn) pickBtn.style.display = info.nativeSupported ? "inline-flex" : "none";
      if (resetBtn) resetBtn.style.display = (info.nativeSupported && info.mode === "custom") ? "inline-flex" : "none";
    } catch { /* ignorato */ }
  }

  function renderDataView() {
    const totalSets = state.history.reduce((acc, s) => acc + (s.totalSets || 0), 0);
    document.getElementById("dataStatsGrid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-value">${state.routines.length}</div>
        <div class="kpi-label">Schede</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value green">${state.history.length}</div>
        <div class="kpi-label">Sedute salvate</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value pr">${totalSets}</div>
        <div class="kpi-label">Serie totali</div>
      </div>
    `;
    document.getElementById("prefAutoRest").checked = Boolean(state.prefs.autoRest);
    document.getElementById("prefSound").checked = Boolean(state.prefs.sound);
    document.getElementById("prefNotifications").checked = Boolean(state.prefs.notifications);
    const notchPillEl = document.getElementById("prefPersistentNotchPill");
    if (notchPillEl) notchPillEl.checked = state.prefs.persistentNotchPill !== false;
    document.getElementById("prefWakeLock").checked = Boolean(state.prefs.wakeLock);
    const rirAdvEl = document.getElementById("prefUseRirInAdvice");
    if (rirAdvEl) rirAdvEl.checked = state.prefs.useRirInAdvice !== false;
    const methSel = document.getElementById("prefProgressionMethod");
    if (methSel) methSel.value = state.prefs.defaultProgressionMethod || "auto";
    const consSel = document.getElementById("prefConsolidationMode");
    if (consSel) consSel.value = state.prefs.consolidationMode || "balanced";
    const explSel = document.getElementById("prefExplanationLevel");
    if (explSel) {
      const lvl = state.prefs.explanationLevel;
      explSel.value = lvl === "simple" || lvl === "advanced" ? lvl : "intermediate";
    }
    const autoApplyEl = document.getElementById("prefAutoApplyAdvice");
    if (autoApplyEl) autoApplyEl.checked = Boolean(state.prefs.autoApplyAdvice);
    const autoLockEl = document.getElementById("prefAutoLockCompleted");
    if (autoLockEl) autoLockEl.checked = Boolean(state.prefs.autoLockCompleted);
    const holdEditEl = document.getElementById("prefHoldToEdit");
    if (holdEditEl) holdEditEl.checked = state.prefs.holdToEdit !== false;
    const stepSel = document.getElementById("prefWeightStep");
    if (stepSel) stepSel.value = String(state.prefs.weightStep || 2.5);
    const goalSel = document.getElementById("prefTrainingGoal");
    const currGoal = state.prefs.trainingGoal || "Misto";
    if (goalSel) goalSel.value = currGoal;
    updateGoalDescriptionUI(currGoal);
    const buildEl = document.getElementById("appBuildLabel");
    if (buildEl) buildEl.textContent = `Build ${APP_BUILD} · schema v${S.SCHEMA_VERSION}`;
    renderBackupStatus();
    renderExternalBackupStatus();
    renderAlarmSoundStatus();
    renderStorageHealth();
  }

  async function exportHistoryCsv() {
    if (!state.history.length) {
      showToast("Lo storico sedute è vuoto", "danger");
      return;
    }
    const csvCell = val => {
      let str = String(val == null ? "" : val);
      if (/^[=+\-@]/.test(str)) str = "'" + str;
      return `"${str.replace(/"/g, '""')}"`;
    };
    const rows = ["Data;Scheda;Durata (min);Esercizio;Gruppo;Serie;Warmup;Carico (kg);Ripetizioni;RIR;1RM Stimato (kg)"];
    getSortedHistoryDesc().forEach(sess => {
      const d = formatDateIT(sess.dateISO);
      const durMin = Math.round((sess.durationSec || 0) / 60);
      (sess.exercises || []).forEach(ex => {
        (ex.sets || []).forEach((s, idx) => {
          const orm = s.warmup ? 0 : (s.orm != null ? S.parseNum(s.orm) : S.calcEpley1RM(s.weight, s.reps));
          rows.push([
            csvCell(d),
            csvCell(sess.routineName),
            csvCell(durMin),
            csvCell(ex.name),
            csvCell(ex.muscleGroup || ""),
            csvCell(idx + 1),
            csvCell(s.warmup ? "Si" : "No"),
            csvCell(formatDec(s.weight)),
            csvCell(s.reps),
            csvCell(s.rir || "-"),
            csvCell(orm > 0 ? formatDec(orm) : "")
          ].join(";"));
        });
      });
    });

    const filename = `gymtracker-abc-storico-${fileDateStamp()}.csv`;
    const csvContent = "\uFEFF" + rows.join("\r\n");
    const ext = getExternalBackupPlugin();
    if (ext && typeof ext.saveToDownloads === "function") {
      try {
        const res = await ext.saveToDownloads({ filename, content: csvContent, mimeType: "text/csv" });
        if (res && res.saved) {
          showToast(`CSV salvato in ${res.path}`, "success");
          return;
        }
      } catch { /* fallback browser download */ }
    }

    try {
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Storico CSV esportato!", "success");
    } catch (err) {
      console.error("Export storico CSV fallito:", err);
      showToast("Export CSV non riuscito", "danger");
    }
  }

  async function exportBackupFile() {
    const jsonStr = S.buildExportJsonString(state);
    const filename = `gymtracker-abc-backup-${fileDateStamp()}.json`;
    const ext = getExternalBackupPlugin();
    if (ext && typeof ext.saveToDownloads === "function") {
      try {
        const res = await ext.saveToDownloads({
          filename,
          content: jsonStr,
          mimeType: "application/json",
          rotationPrefix: BACKUP_ROTATION_PREFIX,
          rotationKeep: BACKUP_ROTATION_KEEP
        });
        if (res && res.saved) {
          markBackupDone(true);
          renderExternalBackupStatus();
          showToast(`Backup salvato in ${res.path}!`, "success");
          return;
        }
      } catch { /* fallback browser download */ }
    }

    try {
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await saveBrowserBackup(jsonStr, filename);
      markBackupDone(true);
      renderExternalBackupStatus();
      showToast(`Backup JSON scaricato! Copia locale ruotata (max ${BROWSER_BACKUP_KEEP}).`, "success");
    } catch {
      showToast("Download non riuscito: usa 'Copia JSON negli appunti'", "danger");
    }
  }

  async function copyJsonToClipboard() {
    const jsonStr = S.buildExportJsonString(state);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(jsonStr);
        markBackupDone(true);
        showToast("Backup JSON copiato negli appunti!", "success");
        return;
      }
    } catch { /* fallback */ }

    try {
      const ta = document.createElement("textarea");
      ta.value = jsonStr;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (ok) {
        markBackupDone(true);
        showToast("Backup JSON copiato negli appunti!", "success");
      } else {
        showToast("Copia non riuscita", "danger");
      }
    } catch {
      showToast("Errore nella copia del JSON", "danger");
    }
  }

  function summarizeImportedDraftSession(migrated) {
    if (!migrated) return null;
    const sess = migrated.activeSession || {};
    const drafts = migrated.drafts || {};
    let bestSets = 0;
    let bestRoutine = null;
    for (const r of migrated.routines || []) {
      const d = drafts[r.id];
      if (!d || !d.exercises) continue;
      let count = 0;
      for (const ex of r.exercises || []) {
        count += (d.exercises[ex.id] || []).filter(s => s && s.done).length;
      }
      if (count > bestSets || (sess.routineId && sess.routineId === r.id && !bestRoutine)) {
        if (count > 0 || (d.note || "").trim() || sess.startedAtMs > 0) {
          bestSets = count;
          bestRoutine = r;
        }
      }
    }
    const timerSec = sess.startedAtMs > 0
      ? Math.floor(Math.max(0, (sess.isPaused ? (sess.pauseStartMs || Date.now()) : Date.now()) - sess.startedAtMs - (sess.pausedAccumMs || 0)) / 1000)
      : 0;
    if (!bestRoutine && timerSec <= 0) return null;
    return {
      routineName: bestRoutine ? bestRoutine.name : "Allenamento",
      doneSets: bestSets,
      timerSec
    };
  }

  function formatBackupDate(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    try {
      return d.toLocaleString("it-IT", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return String(isoStr);
    }
  }

  function processImportedJsonText(rawText) {
    let inspection;
    try {
      inspection = S.inspectBackup(rawText);
    } catch (err) {
      showToast(err && err.message ? err.message : "Formato JSON non valido per GymTracker ABC", "danger");
      return;
    }
    const migrated = inspection.migrated;
    const activeSummary = summarizeImportedDraftSession(migrated);
    const activeHtml = activeSummary ? `
      <div class="pr-summary-box" style="margin-top:10px; background:rgba(56,189,248,0.12); border-color:rgba(56,189,248,0.45); color:#bae6fd;">
        <strong>Sessione in corso trovata</strong> (${esc(activeSummary.routineName)}):
        ${activeSummary.doneSets} serie spuntate${activeSummary.timerSec > 0 ? " · timer " + formatDuration(activeSummary.timerSec) : ""}.
        Ripartirai da quel punto.
      </div>
    ` : "";
    const checksumLabel = inspection.checksumStatus === "ok"
      ? "Checksum verificato (fnv1a32)"
      : "Backup legacy senza checksum";
    const exportedLabel = inspection.exportedAt
      ? formatBackupDate(inspection.exportedAt)
      : "data non indicata";
    const routinePreview = (migrated.routines || []).slice(0, 3)
      .map(r => `<li>${esc(r.name)} (${(r.exercises || []).length} esercizi)</li>`).join("");
    const olderCount = Math.max(0, (migrated.routines || []).length - 3);
    const previousStateRaw = JSON.stringify(state);

    openModal({
      title: "Conferma Importazione",
      bodyHtml: `
        <div class="backup-preview-box">
          <div><strong>Anteprima backup</strong></div>
          <div>${esc(checksumLabel)} · Esportato: ${esc(exportedLabel)}</div>
          <div>Schema sorgente: v${esc(inspection.sourceVersion != null ? inspection.sourceVersion : "?")}</div>
        </div>
        <p style="margin:10px 0 0; color:var(--text-muted); font-size:0.9rem;">
          Trovate <strong>${migrated.routines.length} schede</strong>, <strong>${migrated.catalog.length} esercizi in catalogo</strong> e <strong>${migrated.history.length} sedute storiche</strong>.
          Confermando sostituirai i dati attualmente salvati su questo dispositivo.
        </p>
        <ul style="margin:8px 0 0; padding-left:18px; font-size:0.82rem; color:var(--text);">
          ${routinePreview}
          ${olderCount ? `<li>...e altre ${olderCount} schede</li>` : ""}
        </ul>
        ${activeHtml}
      `,
      buttons: [
        { label: "Annulla", className: "btn-secondary" },
        {
          label: "Importa Ora",
          className: "btn-primary",
          onClick: () => {
            T.cancelRestNotification();
            state = migrated;
            if (state.activeSession && state.activeSession.restTimer && state.activeSession.restTimer.active && state.activeSession.restTimer.endTimeMs <= Date.now()) {
              state.activeSession.restTimer.isAlarming = false;
            }
            ensureValidRoutineIds();
            syncRirVisibility();
            recoveryBannerDismissed = false;
            persist(true);
            document.getElementById("pasteJsonInput").value = "";
            renderRecoveryBanner();
            if (activeSummary) {
              switchTab("train");
              jumpToNextPendingExercise();
            } else {
              renderCurrentTab();
            }
            syncScreenWakeLock();
            showToast(activeSummary ? "Backup e sessione in corso ripristinati!" : "Backup importato con successo!", "success", 7000, {
              label: "Annulla",
              onClick: () => {
                try {
                  state = JSON.parse(previousStateRaw);
                  ensureValidRoutineIds();
                  syncRirVisibility();
                  recoveryBannerDismissed = false;
                  persist();
                  renderRecoveryBanner();
                  renderCurrentTab();
                  syncScreenWakeLock();
                  showToast("Importazione annullata: dati precedenti ripristinati", "success");
                } catch (err) {
                  console.error("Ripristino dati precedenti non riuscito:", err);
                  showToast("Ripristino dati precedenti non riuscito", "danger");
                }
              }
            });
          }
        }
      ]
    });
  }

  /* ========================================================================
     NAVIGAZIONE & COLLEGAMENTO EVENTI GLOBALI
     ======================================================================== */
  function syncScreenWakeLock() {
    const shouldHold = Boolean(state && state.prefs.wakeLock) && currentTab === "train" && document.visibilityState === "visible";
    T.syncWakeLock(shouldHold);
  }

  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll(".view-section").forEach(sec => {
      sec.classList.toggle("active", sec.id === `view-${tab}`);
    });
    document.querySelectorAll(".nav-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    renderCurrentTab();
    updateJumpNextFab();
    syncScreenWakeLock();
    global.scrollTo({ top: 0, behavior: "auto" });
  }

  function renderCurrentTab() {
    if (currentTab === "train") renderTrainView();
    else if (currentTab === "calendar") renderCalendarView();
    else if (currentTab === "manage") renderManageView();
    else if (currentTab === "progress") renderProgressView();
    else if (currentTab === "data") renderDataView();
  }

  function bindGlobalEvents() {
    document.querySelectorAll(".nav-btn").forEach(btn => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    const jumpNextBtn = document.getElementById("btnJumpNextExercise");
    if (jumpNextBtn) {
      jumpNextBtn.addEventListener("click", jumpToNextPendingExercise);
    }

    const askBtn = document.getElementById("btnOpenAskCoach");
    if (askBtn) askBtn.addEventListener("click", () => openAskCoachModal());
    const askBtnManage = document.getElementById("btnOpenAskCoachManage");
    if (askBtnManage) askBtnManage.addEventListener("click", () => openAskCoachModal());

    document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
    document.getElementById("modalBackdrop").addEventListener("click", e => {
      if (e.target.id === "modalBackdrop") closeModal();
    });

    document.getElementById("restMinus15").addEventListener("click", () => T.adjustRestTimer(-15));
    document.getElementById("restPlus15").addEventListener("click", () => {
      clearRestAutoCloseTimer();
      T.adjustRestTimer(15);
    });
    const restPlus30Btn = document.getElementById("restPlus30");
    if (restPlus30Btn) {
      restPlus30Btn.addEventListener("click", () => {
        clearRestAutoCloseTimer();
        T.adjustRestTimer(30);
      });
    }
    document.getElementById("restStopAlarmBtn").addEventListener("click", () => {
      T.stopAlarm();
      updateTimersUI();
      showRestCompletedToast();
    });
    const restFinishBtn = document.getElementById("restFinishBtn");
    if (restFinishBtn) {
      restFinishBtn.addEventListener("click", () => {
        T.finishRestManually();
        updateTimersUI();
        showRestCompletedToast();
      });
    }
    document.getElementById("restCloseBtn").addEventListener("click", () => {
      clearRestAutoCloseTimer();
      T.closeRestTimer();
      updateTimersUI();
    });

    document.getElementById("btnSaveWorkout").addEventListener("click", handleSaveWorkout);
    document.getElementById("btnResetDraft").addEventListener("click", handleResetDraft);

    // Tab Gestisci
    document.getElementById("manageRoutineSelect").addEventListener("change", e => {
      state.manageRoutineId = e.target.value;
      persist();
      renderManageView();
    });

    document.getElementById("btnNewRoutine").addEventListener("click", () => openRoutineModal(null));
    document.getElementById("btnRenameRoutine").addEventListener("click", () => {
      const r = state.routines.find(x => x.id === state.manageRoutineId);
      if (r) openRoutineModal(r);
    });

    document.getElementById("btnDuplicateRoutine").addEventListener("click", () => {
      const r = state.routines.find(x => x.id === state.manageRoutineId);
      if (!r) return;
      const gidMap = new Map();
      const dupExercises = r.exercises.map(ex => {
        let nextGid = null;
        if (ex.supersetGroupId) {
          if (!gidMap.has(ex.supersetGroupId)) gidMap.set(ex.supersetGroupId, S.uid("ss"));
          nextGid = gidMap.get(ex.supersetGroupId);
        }
        return Object.assign({}, ex, { id: S.uid("ex"), supersetGroupId: nextGid });
      });
      const dup = {
        id: S.uid("routine"),
        name: `${r.name} (Copia)`,
        subtitle: r.subtitle,
        stimulus: r.stimulus || "Misto",
        exercises: dupExercises
      };
      state.routines.push(dup);
      state.manageRoutineId = dup.id;
      persist();
      renderManageView();
      showToast("Scheda duplicata!", "success");
    });

    document.getElementById("btnDeleteRoutine").addEventListener("click", () => {
      if (state.routines.length <= 1) {
        showToast("Devi mantenere almeno una scheda", "danger");
        return;
      }
      const r = state.routines.find(x => x.id === state.manageRoutineId);
      if (!r) return;
      openModal({
        title: "Elimina Scheda",
        bodyHtml: `<p style="margin:0; color:var(--text-muted);">Eliminare <strong>${esc(r.name)}</strong>? Le sedute già salvate nello storico rimarranno intatte.</p>`,
        buttons: [
          { label: "Annulla", className: "btn-secondary" },
          {
            label: "Elimina",
            className: "btn-danger",
            onClick: () => {
              state.routines = state.routines.filter(x => x.id !== r.id);
              delete state.drafts[r.id];
              ensureValidRoutineIds();
              persist();
              renderManageView();
              showToast("Scheda eliminata");
            }
          }
        ]
      });
    });

    document.getElementById("btnAddExercise").addEventListener("click", () => {
      const r = state.routines.find(x => x.id === state.manageRoutineId);
      if (r) openExerciseModal(r, null);
    });

    const ptBtn = document.getElementById("btnOpenTrainerWizard");
    if (ptBtn) ptBtn.addEventListener("click", () => openPersonalTrainerModal());

    const catBtn = document.getElementById("btnManageCatalog");
    if (catBtn) catBtn.addEventListener("click", openCatalogManagerModal);

    const cycBtn = document.getElementById("btnManageCycle");
    if (cycBtn) cycBtn.addEventListener("click", openRoutineCycleModal);

    // Tab Progressioni
    const pickProgExBtn = document.getElementById("btnPickProgressExercise");
    if (pickProgExBtn) {
      pickProgExBtn.addEventListener("click", () => {
        openProgressExercisePickerModal(cachedProgressPickerItems);
      });
    }
    document.getElementById("progressExerciseSelect").addEventListener("change", e => {
      selectedProgressKey = e.target.value;
      renderProgressExerciseAnalysis();
    });

    document.querySelectorAll(".metric-tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedProgressMetric = btn.dataset.metric;
        renderProgressView();
      });
    });

    // Tab Dati
    document.getElementById("prefAutoRest").addEventListener("change", e => {
      state.prefs.autoRest = e.target.checked;
      persist();
    });

    document.getElementById("prefSound").addEventListener("change", e => {
      state.prefs.sound = e.target.checked;
      persist();
      if (T.syncActiveRestSoundPref) T.syncActiveRestSoundPref();
      if (e.target.checked) {
        if (T.testAlarmSound) T.testAlarmSound();
        else T.playBeepPattern();
      }
    });

    const volSlider = document.getElementById("prefAlarmVolume");
    const volLabel = document.getElementById("alarmVolumeValue");
    if (volSlider) {
      const applyVol = async shouldPersist => {
        const val = Math.min(100, Math.max(5, Math.round(Number(volSlider.value) || 85)));
        state.prefs.alarmVolume = val;
        if (volLabel) volLabel.textContent = `${val}%`;
        if (T.setAlarmVolume) await T.setAlarmVolume(val);
        if (shouldPersist) persist();
      };
      volSlider.addEventListener("input", () => applyVol(false));
      volSlider.addEventListener("change", () => applyVol(true));
    }

    const notchPillToggle = document.getElementById("prefPersistentNotchPill");
    if (notchPillToggle) {
      notchPillToggle.addEventListener("change", e => {
        state.prefs.persistentNotchPill = e.target.checked;
        persist();
        syncNativeSessionPill();
        showToast(
          e.target.checked
            ? "Pillola notch (GYM) attivata"
            : "Pillola notch disattivata (resta solo durante i recuperi)"
        );
      });
    }

    const testAlarmBtn = document.getElementById("btnTestAlarmSound");
    if (testAlarmBtn) {
      testAlarmBtn.addEventListener("click", async () => {
        const res = T.testAlarmSound ? await T.testAlarmSound() : (T.playBeepPattern(), { mode: "web", playing: true });
        if (res && res.playing === false) {
          showToast("🔇 Test allarme fermato");
        } else {
          showToast(
            res && res.mode === "native"
              ? "🔊 Test allarme avviato (tocca di nuovo per fermare)"
              : "🔊 Test suono Web avviato!",
            "success"
          );
        }
      });
    }

    const pickAlarmBtn = document.getElementById("btnPickAlarmSound");
    if (pickAlarmBtn) {
      pickAlarmBtn.addEventListener("click", async () => {
        if (!T.pickAlarmSound) return;
        try {
          const res = await T.pickAlarmSound();
          if (res && !res.cancelled && !res.unsupported) {
            await renderAlarmSoundStatus();
            showToast(`🎵 Suono impostato: ${res.title || "Suoneria telefono"}`, "success");
          }
        } catch {
          showToast("Impossibile aprire il selettore suonerie", "danger");
        }
      });
    }

    const resetAlarmBtn = document.getElementById("btnResetAlarmSound");
    if (resetAlarmBtn) {
      resetAlarmBtn.addEventListener("click", async () => {
        if (!T.resetAlarmSound) return;
        try {
          await T.resetAlarmSound();
          await renderAlarmSoundStatus();
          showToast("↺ Ripristinato suono GymTracker predefinito", "success");
        } catch {
          showToast("Ripristino suono non riuscito", "danger");
        }
      });
    }

    document.getElementById("prefNotifications").addEventListener("change", async e => {
      if (e.target.checked) {
        const ln = await T.ensureNativeNotificationReady();
        let allowed = Boolean(ln);
        if (!ln && "Notification" in global) {
          if (Notification.permission === "granted") {
            allowed = true;
          } else if (Notification.permission === "default") {
            try {
              const res = await Notification.requestPermission();
              allowed = res === "granted";
            } catch {
              allowed = false;
            }
          }
        }
        if (!allowed) {
          e.target.checked = false;
          state.prefs.notifications = false;
          persist();
          showToast("Permesso notifiche non concesso dal sistema", "danger");
          return;
        }
        state.prefs.notifications = true;
        persist();
        syncNativeSessionPill();
      } else {
        state.prefs.notifications = false;
        persist();
        T.cancelRestNotification();
        syncNativeSessionPill();
      }
    });

    document.getElementById("prefWakeLock").addEventListener("change", e => {
      state.prefs.wakeLock = e.target.checked;
      persist();
      syncScreenWakeLock();
    });

    const rirAdvToggle = document.getElementById("prefUseRirInAdvice");
    if (rirAdvToggle) {
      rirAdvToggle.addEventListener("change", e => {
        state.prefs.useRirInAdvice = e.target.checked;
        syncRirVisibility();
        persist();
      });
    }

    const methSel = document.getElementById("prefProgressionMethod");
    if (methSel) {
      methSel.addEventListener("change", e => {
        state.prefs.defaultProgressionMethod = S.TRAINING_METHODS[e.target.value] ? e.target.value : "auto";
        persist();
        showToast(`Metodo predefinito: ${S.TRAINING_METHODS[state.prefs.defaultProgressionMethod].label}`, "success");
      });
    }

    const consSel = document.getElementById("prefConsolidationMode");
    if (consSel) {
      consSel.addEventListener("change", e => {
        state.prefs.consolidationMode = S.CONSOLIDATION_MODES[e.target.value] ? e.target.value : "balanced";
        persist();
        showToast(`Consolidamento: ${S.CONSOLIDATION_MODES[state.prefs.consolidationMode].label}`, "success");
      });
    }

    const explSel = document.getElementById("prefExplanationLevel");
    if (explSel) {
      explSel.addEventListener("change", e => {
        const v = e.target.value;
        state.prefs.explanationLevel = (v === "simple" || v === "advanced") ? v : "intermediate";
        persist();
        renderTrainView();
        const labels = { simple: "Semplice", intermediate: "Intermedio", advanced: "Avanzato" };
        showToast(`Spiegazioni: ${labels[state.prefs.explanationLevel]}`, "success");
      });
    }

    const guideBtn = document.getElementById("btnOpenMethodsGuide");
    if (guideBtn) {
      guideBtn.addEventListener("click", openTrainingMethodsGuideModal);
    }

    const autoApplyToggle = document.getElementById("prefAutoApplyAdvice");
    if (autoApplyToggle) {
      autoApplyToggle.addEventListener("change", e => {
        state.prefs.autoApplyAdvice = e.target.checked;
        persist();
      });
    }

    const autoLockToggle = document.getElementById("prefAutoLockCompleted");
    if (autoLockToggle) {
      autoLockToggle.addEventListener("change", e => {
        state.prefs.autoLockCompleted = e.target.checked;
        persist();
      });
    }

    const holdEditToggle = document.getElementById("prefHoldToEdit");
    if (holdEditToggle) {
      holdEditToggle.addEventListener("change", e => {
        state.prefs.holdToEdit = e.target.checked;
        persist();
        renderTrainView();
        showToast(
          e.target.checked
            ? "Protezione modifiche attiva: tieni premuto 1,5s su Kg/Reps"
            : "Protezione modifiche spenta: Kg/Reps modificabili con un tocco",
          "success"
        );
      });
    }

    const stepSel = document.getElementById("prefWeightStep");
    if (stepSel) {
      stepSel.addEventListener("change", e => {
        state.prefs.weightStep = S.normalizeWeightStep(e.target.value);
        persist();
      });
    }

    const goalSel = document.getElementById("prefTrainingGoal");
    if (goalSel) {
      goalSel.addEventListener("change", e => {
        state.prefs.trainingGoal = e.target.value;
        persist();
        updateGoalDescriptionUI(state.prefs.trainingGoal);
      });
    }

    const proposeBtn = document.getElementById("btnProposeGoalRoutines");
    if (proposeBtn) {
      proposeBtn.addEventListener("click", () => {
        openPersonalTrainerModal(state.prefs.trainingGoal || "Misto");
      });
    }

    document.getElementById("btnExportJson").addEventListener("click", exportBackupFile);
    const exportCsvBtn = document.getElementById("btnExportCsv");
    if (exportCsvBtn) exportCsvBtn.addEventListener("click", exportHistoryCsv);
    document.getElementById("btnCopyJson").addEventListener("click", copyJsonToClipboard);

    const persistBtn = document.getElementById("btnPersistStorage");
    if (persistBtn) persistBtn.addEventListener("click", requestPersistentStorage);

    const linkExtBtn = document.getElementById("btnLinkExtFolder");
    if (linkExtBtn) {
      linkExtBtn.addEventListener("click", async () => {
        const ext = getExternalBackupPlugin();
        if (!ext || typeof ext.pickBackupFolder !== "function") {
          showToast("Disponibile nell'app Android installata", "danger");
          return;
        }
        try {
          const res = await ext.pickBackupFolder();
          if (res && !res.cancelled && res.linked) {
            renderExternalBackupStatus();
            if (res.hasExistingBackup && res.existingContent) {
              showToast(`Cartella collegata (${res.folderLabel}): trovato backup precedente!`, "success");
              processImportedJsonText(res.existingContent);
            } else {
              await flushExternalAutoSync(true);
            }
          }
        } catch {
          showToast("Collegamento cartella non riuscito", "danger");
        }
      });
    }

    const saveExtNowBtn = document.getElementById("btnSaveExtNow");
    if (saveExtNowBtn) {
      saveExtNowBtn.addEventListener("click", () => flushExternalAutoSync(true));
    }

    const triggerPickFileImport = async () => {
      const ext = getExternalBackupPlugin();
      if (ext && typeof ext.pickBackupFile === "function") {
        try {
          const res = await ext.pickBackupFile();
          if (res && !res.cancelled && res.content) {
            processImportedJsonText(res.content);
          }
          return;
        } catch { /* fallback input file */ }
      }
      const inp = document.getElementById("importFileInput");
      inp.value = "";
      inp.click();
    };

    const restoreExtBtn = document.getElementById("btnRestoreExtFile");
    if (restoreExtBtn) restoreExtBtn.addEventListener("click", triggerPickFileImport);

    const restoreAutoBackupBtn = document.getElementById("btnRestoreAutoBackup");
    if (restoreAutoBackupBtn) restoreAutoBackupBtn.addEventListener("click", restoreExternalAutoBackup);

    const unlinkExtBtn = document.getElementById("btnUnlinkExtFolder");
    if (unlinkExtBtn) {
      unlinkExtBtn.addEventListener("click", async () => {
        const ext = getExternalBackupPlugin();
        if (ext && typeof ext.unlinkBackupFolder === "function") {
          try { await ext.unlinkBackupFolder(); } catch { /* ignorato */ }
        }
        renderExternalBackupStatus();
        showToast("Cartella esterna scollegata");
      });
    }

    document.getElementById("btnImportJsonFile").addEventListener("click", triggerPickFileImport);

    document.getElementById("importFileInput").addEventListener("change", e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => processImportedJsonText(ev.target.result);
      reader.readAsText(file);
    });

    document.getElementById("btnImportJsonText").addEventListener("click", () => {
      const txt = document.getElementById("pasteJsonInput").value.trim();
      if (!txt) {
        showToast("Incolla prima il testo JSON nel riquadro", "danger");
        return;
      }
      processImportedJsonText(txt);
    });

    document.getElementById("btnRestoreDefaults").addEventListener("click", () => {
      openModal({
        title: "Ripristina Schede Originali",
        bodyHtml: `
          <p style="margin-top:0; color:var(--text-muted); font-size:0.9rem;">
            Vuoi ripristinare le <strong>3 schede A-B-C originali</strong>? Eventuali schede personalizzate verranno sostituite.
          </p>
          <p style="margin-bottom:0; color:#86efac; font-size:0.86rem;">
            ✓ Il tuo storico degli allenamenti salvati NON verrà cancellato.
          </p>
        `,
        buttons: [
          { label: "Annulla", className: "btn-secondary" },
          {
            label: "Ripristina A-B-C",
            className: "btn-danger",
            onClick: () => {
              const undoSnapshot = {
                routines: cloneJson(state.routines),
                activeRoutineId: state.activeRoutineId,
                manageRoutineId: state.manageRoutineId,
                drafts: cloneJson(state.drafts),
                activeSession: cloneJson(state.activeSession || {}),
                recoveryBannerDismissed
              };
              state.routines = S.getDefaultRoutines();
              state.activeRoutineId = state.routines[0].id;
              state.manageRoutineId = state.routines[0].id;
              state.drafts = {};
              T.closeRestTimer();
              T.resetSessionTimer();
              state.activeSession.routineId = null;
              recoveryBannerDismissed = true;
              persist();
              renderRecoveryBanner();
              renderDataView();
              showToast("Schede A-B-C originali ripristinate!", "success", 7000, {
                label: "Annulla",
                onClick: () => {
                  state.routines = undoSnapshot.routines;
                  state.activeRoutineId = undoSnapshot.activeRoutineId;
                  state.manageRoutineId = undoSnapshot.manageRoutineId;
                  state.drafts = undoSnapshot.drafts;
                  state.activeSession = undoSnapshot.activeSession;
                  recoveryBannerDismissed = undoSnapshot.recoveryBannerDismissed;
                  persist();
                  renderRecoveryBanner();
                  renderCurrentTab();
                  showToast("Ripristino annullato: schede precedenti ripristinate", "success");
                }
              });
            }
          }
        ]
      });
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        if (T.syncFromNativePendingState) T.syncFromNativePendingState();
        T.tick();
        syncScreenWakeLock();
      } else {
        flushExternalAutoSync(false);
        if (!getExternalBackupPlugin()) flushBrowserAutoBackup();
      }
    });
  }

  /* ========================================================================
     AVVIO APPLICAZIONE
     ======================================================================== */
  global.addEventListener("DOMContentLoaded", () => {
    state = S.loadState();

    // Se c'è una sessione attiva salvata, imposta automaticamente quella scheda come attiva;
    // altrimenti, se il ciclo schede è attivo, propone la scheda successiva all'ultima salvata.
    const rec = detectRecoverableSession();
    if (rec && rec.routine) {
      state.activeRoutineId = rec.routine.id;
    } else if (state.prefs && state.prefs.routineCycleEnabled && state.history.length > 0) {
      const lastSess = getSortedHistoryDesc()[0];
      if (lastSess && lastSess.routineId === state.activeRoutineId) {
        const nextId = getNextRoutineIdInCycle(lastSess.routineId);
        if (nextId) state.activeRoutineId = nextId;
      }
    }

    let isWarmWebReload = false;
    try {
      if (global.sessionStorage) {
        if (global.sessionStorage.getItem("gymtracker_tab_booted_v1") === "1") {
          isWarmWebReload = true;
        } else {
          global.sessionStorage.setItem("gymtracker_tab_booted_v1", "1");
        }
      }
    } catch { /* ignorato */ }

    const hasNativeRest = Boolean(
      global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.RestTimer &&
      typeof T.syncFromNativePendingState === "function"
    );

    T.init({
      getState: () => state,
      saveState: () => persist(),
      onTick: updateTimersUI,
      deferPendingSync: hasNativeRest
    });

    bindGlobalEvents();
    initCustomPickers();
    syncRirVisibility();
    renderCorruptionBanner();
    if (hasNativeRest) {
      T.syncFromNativePendingState({ consumeColdLaunch: true })
        .then(nativeRes => {
          if (nativeRes && nativeRes.coldProcessStart === false) {
            recoveryBannerDismissed = true;
          }
          renderRecoveryBanner();
        })
        .catch(() => renderRecoveryBanner());
    } else {
      if (isWarmWebReload) recoveryBannerDismissed = true;
      renderRecoveryBanner();
    }
    renderTrainView();
    syncScreenWakeLock();
    if (T.setAlarmVolume) T.setAlarmVolume(state.prefs.alarmVolume);
    syncNativeSessionPill();

    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(() => {});
    }
    setTimeout(maybeRemindBackup, 1600);
    setTimeout(cleanupStaleDraftsOnStartup, 900);

    if (T.getCapacitorLocalNotifications()) {
      const pill = document.getElementById("headerStatusPill");
      if (pill) pill.textContent = "App Android";
    }

    const isNativeCapacitor = Boolean(
      T.getCapacitorLocalNotifications() ||
      (global.Capacitor && typeof global.Capacitor.isNativePlatform === "function" && global.Capacitor.isNativePlatform())
    );
    if (!isNativeCapacitor && "serviceWorker" in navigator && (location.protocol === "https:" || location.protocol === "http:")) {
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (global.__gymSwReloading) return;
          global.__gymSwReloading = true;
          location.reload();
        });
      }
      navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
        .then(reg => reg.update().catch(() => {}))
        .catch(() => {});
    }
  });

  global.GymApp = {
    getState: () => state,
    groupRoutineExercises,
    computeStimulusPreset,
    computeProgressionAdvice,
    detectDeloadNeed,
    executeCoachAction,
    getEffectiveExercise,
    reopenHistorySession,
    lockExercisesAndRecalculate,
    skipExercises,
    unskipExercises,
    getNextRoutineIdInCycle,
    openPersonalTrainerModal,
    findNextPendingTrainTarget,
    computeJumpScrollTop
  };
})(window);
