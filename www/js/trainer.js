/* ==========================================================================
   GYMTRACKER ABC — PERSONAL TRAINER SCIENTIFICO (EVIDENCE-BASED 2024–2026)
   Motore 100% offline + opzione AI esterna (Gemini / OpenAI-compatibile)
   ========================================================================== */
(function (global) {
  "use strict";

  const S = global.GymStorage;
  const AI_SECRET_STORAGE_KEY = "gymtracker_abc_ai_secret_v1";

  /* ========================================================================
     1. PROFILI OBIETTIVO & STIMOLO (Schoenfeld, Pelland 2025/26, Helms, Singer 2024)
     ======================================================================== */
  const OBJECTIVES = {
    Ipertrofia: {
      id: "Ipertrofia",
      label: "Ipertrofia",
      subtitle: "Massa muscolare, tensione meccanica & stretch-mediated hypertrophy",
      stimulus: "Ipertrofia",
      focusCompound: "Ipertrofia",
      repsPrimary: "6–10",
      repsSecondary: "8–12",
      repsIsolation: "10–15",
      repsCore: "12–15",
      pct1RMPrimary: 0.76,
      pct1RMSecondary: 0.70,
      pct1RMIsolation: 0.65,
      volMultiplier: 1.05,
      methodPrimary: "dynamic_double",
      methodSecondary: "dynamic_double",
      methodIsolation: "rep_goal",
      restScale: 1.0,
      stretchPriority: true,
      rationale: "Volume in zona MAV (10–18 serie effettive/settimana), priorità a esercizi con alto stimolo in allungamento e Doppia Progressione Dinamica (DDP)."
    },
    Forza: {
      id: "Forza",
      label: "Forza Massima",
      subtitle: "Carichi elevati, alta qualità neurale e recuperi completi",
      stimulus: "Forza",
      focusCompound: "Forza",
      repsPrimary: "3–5",
      repsSecondary: "5–7",
      repsIsolation: "8–10",
      repsCore: "10–12",
      pct1RMPrimary: 0.85,
      pct1RMSecondary: 0.80,
      pct1RMIsolation: 0.72,
      volMultiplier: 0.85,
      methodPrimary: "double",
      methodSecondary: "double",
      methodIsolation: "double",
      restScale: 1.2,
      stretchPriority: false,
      rationale: "Basse ripetizioni (3–6) ad alta tensione sui fondamentali, recuperi lunghi (Grgic 2018: 2m30s–4m) e volume controllato per massimizzare il recupero SNC."
    },
    Powerbuilding: {
      id: "Powerbuilding",
      label: "Powerbuilding",
      subtitle: "Top-Set pesante di Forza + Back-Off / DDP ipertrofico",
      stimulus: "Misto",
      focusCompound: "Forza",
      repsPrimary: "4–6",
      repsSecondary: "8–12",
      repsIsolation: "10–15",
      repsCore: "12–15",
      pct1RMPrimary: 0.83,
      pct1RMSecondary: 0.72,
      pct1RMIsolation: 0.65,
      volMultiplier: 1.0,
      methodPrimary: "top_backoff",
      methodSecondary: "dynamic_double",
      methodIsolation: "rep_goal",
      restScale: 1.05,
      stretchPriority: true,
      rationale: "Unisce Top-Set + Back-Off sui fondamentali per forza neurale e DDP / Myo-Reps sui complementari per massimizzare l'ipertrofia senza esaurire il tempo."
    },
    Misto: {
      id: "Misto",
      label: "Misto (50/50)",
      subtitle: "Equilibrio Forza + Ipertrofia e ricomposizione corporea",
      stimulus: "Misto",
      focusCompound: "Forza",
      repsPrimary: "5–7",
      repsSecondary: "8–12",
      repsIsolation: "10–15",
      repsCore: "12–15",
      pct1RMPrimary: 0.81,
      pct1RMSecondary: 0.71,
      pct1RMIsolation: 0.66,
      volMultiplier: 0.96,
      methodPrimary: "double",
      methodSecondary: "dynamic_double",
      methodIsolation: "rep_goal",
      restScale: 1.0,
      stretchPriority: true,
      rationale: "Alterna fondamentali in forza (5–7 rip.) e complementari in ipertrofia (8–15 rip.) per stimolare sia adattamenti neurali che crescita muscolare."
    },
    Resistenza: {
      id: "Resistenza",
      label: "Resistenza & Densità",
      subtitle: "Alte ripetizioni, recuperi brevi e condizionamento muscolare",
      stimulus: "Ipertrofia",
      focusCompound: "Ipertrofia",
      repsPrimary: "12–15",
      repsSecondary: "12–16",
      repsIsolation: "15–20",
      repsCore: "15–20",
      pct1RMPrimary: 0.65,
      pct1RMSecondary: 0.62,
      pct1RMIsolation: 0.56,
      volMultiplier: 0.92,
      methodPrimary: "rep_goal",
      methodSecondary: "rep_goal",
      methodIsolation: "myo_reps",
      restScale: 0.72,
      stretchPriority: false,
      rationale: "Range 12–20 ripetizioni con recuperi compatti (45–75s) e superserie antagoniste per elevata densità metabolica e resistenza alla fatica."
    },
    Minimalista: {
      id: "Minimalista",
      label: "Minimalista / Poco Tempo",
      subtitle: "Massima resa in 35–45 min (MEV efficiente + superserie)",
      stimulus: "Ipertrofia",
      focusCompound: "Ipertrofia",
      repsPrimary: "6–10",
      repsSecondary: "8–12",
      repsIsolation: "12–15",
      repsCore: "12–15",
      pct1RMPrimary: 0.77,
      pct1RMSecondary: 0.71,
      pct1RMIsolation: 0.65,
      volMultiplier: 0.72,
      methodPrimary: "dynamic_double",
      methodSecondary: "dynamic_double",
      methodIsolation: "myo_reps",
      restScale: 0.85,
      stretchPriority: true,
      rationale: "Protocollo ad alta efficienza (Iversen et al. 2021): volume in zona MEV/MAV basso con multiarticolari chiave, superserie antagoniste e Myo-Reps."
    }
  };

  const EQUIPMENT_PROFILES = {
    full_gym: { id: "full_gym", label: "Palestra completa" },
    machines_cables: { id: "machines_cables", label: "Macchine & Cavi" },
    dumbbells: { id: "dumbbells", label: "Manubri & Panca" },
    barbell_dumbbells: { id: "barbell_dumbbells", label: "Bilanciere + Manubri" }
  };

  const LEVEL_CONFIG = {
    principiante: { id: "principiante", label: "Principiante", volFactor: 0.78, maxExPerDay: 6, prefersMachines: true },
    intermedio: { id: "intermedio", label: "Intermedio", volFactor: 1.0, maxExPerDay: 8, prefersMachines: false },
    avanzato: { id: "avanzato", label: "Avanzato", volFactor: 1.18, maxExPerDay: 9, prefersMachines: false }
  };

  /* ========================================================================
     2. DATABASE BIOMECCANICO (~58 ESERCIZI — INCLUDE I 22 CATALOGID ORIGINALI)
     ======================================================================== */
  const EXERCISE_DB = [
    // --- QUADRICIPITI ---
    { catalogId: "cat_leg_press", name: "Leg Press", muscleGroup: "Quadricipiti", pattern: "quad", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 1, lowerBack: 0 }, rest: 150, step: 10, note: "Controllo eccentrico, bacino sempre aderente allo schienale" },
    { catalogId: "cat_hack_squat", name: "Hack Squat (macchina)", muscleGroup: "Quadricipiti", pattern: "quad", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 2, lowerBack: 0 }, rest: 150, step: 10, note: "Profondità controllata per massimo stretch dei quadricipiti" },
    { catalogId: "cat_squat_bil", name: "Back Squat al bilanciere", muscleGroup: "Quadricipiti", pattern: "quad", role: "primary", eq: ["full_gym", "barbell_dumbbells"], stretch: true, joint: { shoulder: 1, knee: 2, lowerBack: 2 }, rest: 180, step: 5, note: "Bracing addominale forte e discesa controllata" },
    { catalogId: "cat_goblet_squat", name: "Goblet Squat / Squat manubri", muscleGroup: "Quadricipiti", pattern: "quad", role: "primary", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 1, lowerBack: 1 }, rest: 120, step: 2.5, note: "Busto verticale e fermo 1s in buca" },
    { catalogId: "cat_affondi", name: "Affondi sul posto al Multipower (o manubri)", muscleGroup: "Quadricipiti", pattern: "quad", role: "secondary", eq: ["full_gym", "machines_cables", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 1, lowerBack: 1 }, rest: 120, step: 2.5, note: "Passo stabile, controllo in discesa" },
    { catalogId: "cat_bulgarian", name: "Bulgarian Split Squat manubri", muscleGroup: "Quadricipiti", pattern: "quad", role: "secondary", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 1, lowerBack: 0 }, rest: 120, step: 2, note: "Grande stimolo monolaterale con basso stress lombare" },
    { catalogId: "cat_leg_ext", name: "Leg Extension", muscleGroup: "Quadricipiti", pattern: "quad_iso", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 1, lowerBack: 0 }, rest: 90, step: 2.5, note: "Fermo 1s in contrazione e discesa lenta in allungamento" },
    { catalogId: "cat_step_up", name: "Step-Up controllati con manubri", muscleGroup: "Quadricipiti", pattern: "quad_iso", role: "secondary", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 90, step: 2, note: "Ginocchio stabile, spinta dal tallone" },

    // --- FEMORALI / GLUTEI ---
    { catalogId: "cat_leg_curl", name: "Leg Curl", muscleGroup: "Femorali/Glutei", pattern: "ham_iso", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 90, step: 2.5, note: "Preferisci variante seduto per maggiore stretch dei femorali" },
    { catalogId: "cat_rdl_manubri", name: "Stacco Rumeno (RDL) manubri", muscleGroup: "Femorali/Glutei", pattern: "hip_hinge", role: "primary", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 2 }, rest: 135, step: 2.5, note: "Anca indietro, schiena neutra, massimo allungamento femorali" },
    { catalogId: "cat_rdl_bil", name: "Stacco Rumeno (RDL) bilanciere", muscleGroup: "Femorali/Glutei", pattern: "hip_hinge", role: "primary", eq: ["full_gym", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 2 }, rest: 150, step: 5, note: "Bilanciere vicino alle tibie, tensione continua sui femorali" },
    { catalogId: "cat_hip_thrust", name: "Hip Thrust (macchina o bilanciere)", muscleGroup: "Femorali/Glutei", pattern: "hip_hinge", role: "primary", eq: ["full_gym", "machines_cables", "barbell_dumbbells"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 135, step: 5, note: "Retroversione del bacino e fermo 1s al picco" },
    { catalogId: "cat_glute_bridge_db", name: "Hip Thrust / Glute Bridge manubrio", muscleGroup: "Femorali/Glutei", pattern: "hip_hinge", role: "secondary", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 90, step: 2.5, note: "Ottimo stimolo glutei senza carico sulla schiena bassa" },
    { catalogId: "cat_leg_curl_sdraiato", name: "Leg Curl sdraiato", muscleGroup: "Femorali/Glutei", pattern: "ham_iso", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 1 }, rest: 90, step: 2.5, note: "Bacino fermo sul cuscino senza compensi lombari" },
    { catalogId: "cat_hyperext", name: "Back Extension 45° (focus glutei/femorali)", muscleGroup: "Femorali/Glutei", pattern: "hip_hinge", role: "secondary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 1 }, rest: 90, step: 2.5, note: "Cuscino basso sotto il bacino, contrai i glutei in salita" },

    // --- PETTO ---
    { catalogId: "cat_chest_orizz", name: "Chest Press Orizzontale", muscleGroup: "Petto", pattern: "push_h", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 150, step: 5, note: "Scapole addotte, ottima stabilità per progressioni sicure" },
    { catalogId: "cat_chest_inc", name: "Chest Press Inclinata", muscleGroup: "Petto", pattern: "push_inc", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 120, step: 5, note: "Focus fasci clavicolari (petto alto) in allungamento" },
    { catalogId: "cat_panca_piana_bil", name: "Panca Piana bilanciere", muscleGroup: "Petto", pattern: "push_h", role: "primary", eq: ["full_gym", "barbell_dumbbells"], stretch: true, joint: { shoulder: 2, knee: 0, lowerBack: 0 }, rest: 180, step: 2.5, note: "Gomiti a ~45°, fermo controllato al petto" },
    { catalogId: "cat_spinte_piana_db", name: "Spinte manubri su panca piana", muscleGroup: "Petto", pattern: "push_h", role: "primary", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 120, step: 2, note: "Ampio ROM in basso per stretch pettorale" },
    { catalogId: "cat_spinte_inc_db", name: "Spinte manubri su panca inclinata 30°", muscleGroup: "Petto", pattern: "push_inc", role: "secondary", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 120, step: 2, note: "Panca a 30° per petto alto senza sovraccaricare il deltoide" },
    { catalogId: "cat_butterfly", name: "Butterfly / Pec Deck", muscleGroup: "Petto", pattern: "push_iso", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Controlla l'apertura massima senza perdere l'assetto scapolare" },
    { catalogId: "cat_croci_cavi", name: "Croci ai cavi (Cable Fly)", muscleGroup: "Petto", pattern: "push_iso", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Tensione costante in tutto l'arco di movimento" },
    { catalogId: "cat_croci_db", name: "Croci con manubri su panca", muscleGroup: "Petto", pattern: "push_iso", role: "isolation", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 75, step: 2, note: "Gomiti leggermente flessi, focus sullo stretch controllato" },
    { catalogId: "cat_dip_petto", name: "Dip alle parallele (o macchina)", muscleGroup: "Petto", pattern: "push_h", role: "secondary", eq: ["full_gym"], stretch: true, joint: { shoulder: 2, knee: 0, lowerBack: 0 }, rest: 120, step: 2.5, note: "Busto leggermente inclinato in avanti" },

    // --- SCHIENA ---
    { catalogId: "cat_lat_machine", name: "Lat Machine (presa avanti)", muscleGroup: "Schiena", pattern: "pull_v", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 135, step: 5, note: "Tira i gomiti verso i fianchi, massimo stretch in alto" },
    { catalogId: "cat_low_row", name: "Low Row (gomiti vicini al busto)", muscleGroup: "Schiena", pattern: "pull_h", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 135, step: 5, note: "Focus gran dorsale con supporto pettorale (zero stress lombare)" },
    { catalogId: "cat_upper_back", name: "Upper Back / Rematore gomiti aperti", muscleGroup: "Schiena", pattern: "pull_upper", role: "secondary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 105, step: 5, note: "Adduzione scapolare completa per trapezio medio e romboidi" },
    { catalogId: "cat_pulley", name: "Pulley Basso", muscleGroup: "Schiena", pattern: "pull_h", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 1 }, rest: 120, step: 5, note: "Protrazione controllata in avanti e tirata pulita allo sterno" },
    { catalogId: "cat_high_row", name: "High Row (o Lat Machine)", muscleGroup: "Schiena", pattern: "pull_v", role: "secondary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 105, step: 5, note: "Traiettoria diagonale alta per gran dorsale e grande rotondo" },
    { catalogId: "cat_trazioni", name: "Trazioni alla sbarra (o assistite)", muscleGroup: "Schiena", pattern: "pull_v", role: "primary", eq: ["full_gym", "barbell_dumbbells"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 150, step: 2.5, note: "Controllo completo in discesa fino a braccia distese" },
    { catalogId: "cat_rematore_db", name: "Rematore con manubrio su panca", muscleGroup: "Schiena", pattern: "pull_h", role: "primary", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 120, step: 2, note: "Appoggio su panca per zero fatica lombare e grande ROM" },
    { catalogId: "cat_chest_supp_row_db", name: "Rematore manubri su panca inclinata", muscleGroup: "Schiena", pattern: "pull_upper", role: "secondary", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 105, step: 2, note: "Petto appoggiato su panca a 30°, gomiti a 45–60°" },
    { catalogId: "cat_rematore_bil", name: "Rematore bilanciere", muscleGroup: "Schiena", pattern: "pull_h", role: "primary", eq: ["full_gym", "barbell_dumbbells"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 2 }, rest: 150, step: 2.5, note: "Busto stabile a 45°, evita slanci lombari" },
    { catalogId: "cat_pullover_cavo", name: "Pullover al cavo alto (braccia tese)", muscleGroup: "Schiena", pattern: "pull_v", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Isolamento puro del gran dorsale in allungamento" },
    { catalogId: "cat_pullover_db", name: "Pullover con manubrio su panca", muscleGroup: "Schiena", pattern: "pull_v", role: "secondary", eq: ["dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 90, step: 2, note: "Ottima alternativa per dorsali quando non hai la Lat Machine" },

    // --- SPALLE ---
    { catalogId: "cat_shoulder_press", name: "Shoulder Press (macchina)", muscleGroup: "Spalle", pattern: "push_v", role: "primary", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 120, step: 2.5, note: "Traiettoria guidata sul piano scapolare" },
    { catalogId: "cat_lento_db", name: "Lento avanti manubri (panca 75°)", muscleGroup: "Spalle", pattern: "push_v", role: "primary", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 1, knee: 0, lowerBack: 1 }, rest: 120, step: 2, note: "Gomiti leggermente avanti (piano scapolare) per proteggere la spalla" },
    { catalogId: "cat_military_bil", name: "Military Press bilanciere", muscleGroup: "Spalle", pattern: "push_v", role: "primary", eq: ["full_gym", "barbell_dumbbells"], stretch: false, joint: { shoulder: 2, knee: 0, lowerBack: 2 }, rest: 150, step: 2.5, note: "Glutei e core contratti, traiettoria verticale" },
    { catalogId: "cat_alzate_lat", name: "Alzate laterali (cavo o macchina)", muscleGroup: "Spalle", pattern: "iso_lat", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 1, note: "Al cavo all'altezza del polso: massima tensione in allungamento" },
    { catalogId: "cat_alzate_lat_db", name: "Alzate laterali manubri", muscleGroup: "Spalle", pattern: "iso_lat", role: "isolation", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 60, step: 1, note: "Salita controllata sul piano scapolare, senza slancio" },
    { catalogId: "cat_face_pull", name: "Face Pull al cavo / Rear Delt Machine", muscleGroup: "Spalle", pattern: "rear_delt", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Salute cuffia dei rotatori + deltoide posteriore" },
    { catalogId: "cat_alzate_90_db", name: "Alzate posteriori manubri su panca", muscleGroup: "Spalle", pattern: "rear_delt", role: "isolation", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 60, step: 1, note: "Petto su panca inclinata per isolare il deltoide posteriore" },

    // --- BICIPITI ---
    { catalogId: "cat_curl_macc", name: "Curl bicipiti (macchina o cavo)", muscleGroup: "Bicipiti", pattern: "iso_bi", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Tensione continua, gomiti fermi" },
    { catalogId: "cat_curl_manubri", name: "Curl manubri (o cavo basso)", muscleGroup: "Bicipiti", pattern: "iso_bi", role: "isolation", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 1, note: "Su panca inclinata a 45° massimizza lo stretch del capo lungo" },
    { catalogId: "cat_curl_martello", name: "Curl a martello al cavo (corda)", muscleGroup: "Bicipiti", pattern: "iso_bi", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Focus brachiale e brachioradiale" },
    { catalogId: "cat_curl_martello_db", name: "Hammer Curl manubri", muscleGroup: "Bicipiti", pattern: "iso_bi", role: "isolation", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 1, note: "Presa neutra, salita controllata" },
    { catalogId: "cat_curl_bayesian", name: "Bayesian Curl al cavo (braccio dietro)", muscleGroup: "Bicipiti", pattern: "iso_bi", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Massimo stretch del bicipite (evidenza ipertrofia in allungamento)" },
    { catalogId: "cat_curl_bil", name: "Curl con bilanciere EZ", muscleGroup: "Bicipiti", pattern: "iso_bi", role: "isolation", eq: ["full_gym", "barbell_dumbbells"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 90, step: 2.5, note: "Presa confortevole per i polsi, zero oscillazione" },

    // --- TRICIPITI ---
    { catalogId: "cat_pushdown_barra", name: "Pushdown tricipiti al cavo (barra)", muscleGroup: "Tricipiti", pattern: "iso_tri", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Gomiti fissi ai fianchi, estensione completa" },
    { catalogId: "cat_french_press", name: "French Press / Estensioni sopra testa al cavo", muscleGroup: "Tricipiti", pattern: "iso_tri", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Maeo et al. (2023): lavoro overhead +40% crescita capo lungo" },
    { catalogId: "cat_pushdown_corda", name: "Pushdown tricipiti con corda", muscleGroup: "Tricipiti", pattern: "iso_tri", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 2.5, note: "Apri la corda in basso mantenendo le spalle basse" },
    { catalogId: "cat_french_db", name: "French Press manubri su panca / Overhead", muscleGroup: "Tricipiti", pattern: "iso_tri", role: "isolation", eq: ["full_gym", "dumbbells", "barbell_dumbbells"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 75, step: 1, note: "Massimo allungamento del capo lungo del tricipite" },
    { catalogId: "cat_panca_stretta", name: "Panca presa stretta (bilanciere o manubri)", muscleGroup: "Tricipiti", pattern: "iso_tri", role: "secondary", eq: ["barbell_dumbbells", "dumbbells", "full_gym"], stretch: false, joint: { shoulder: 1, knee: 0, lowerBack: 0 }, rest: 105, step: 2.5, note: "Gomiti vicini al busto" },

    // --- POLPACCI & CORE ---
    { catalogId: "cat_calf", name: "Calf alla Leg Press (polpacci)", muscleGroup: "Polpacci", pattern: "iso_calf", role: "isolation", eq: ["full_gym", "machines_cables"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 60, step: 5, note: "Fermo 2s in massimo allungamento in basso (stretch-mediated)" },
    { catalogId: "cat_calf_db", name: "Calf Raise monolaterale con manubrio", muscleGroup: "Polpacci", pattern: "iso_calf", role: "isolation", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: true, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 60, step: 2, note: "Su rialzo con pausa di 2s in allungamento" },
    { catalogId: "cat_crunch", name: "Crunch al cavo / Abdominal Machine", muscleGroup: "Core", pattern: "core", role: "core", eq: ["full_gym", "machines_cables"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 60, step: 2.5, note: "Flessione spinale controllata, espirando in contrazione" },
    { catalogId: "cat_leg_raise", name: "Leg Raise / Reverse Crunch controllato", muscleGroup: "Core", pattern: "core", role: "core", eq: ["full_gym", "dumbbells", "barbell_dumbbells", "machines_cables"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 60, step: 1, note: "Arrotola il bacino evitando di inarcare la zona lombare" },
    { catalogId: "cat_plank_weighted", name: "Plank / Dead Bug con sovraccarico", muscleGroup: "Core", pattern: "core", role: "core", eq: ["dumbbells", "barbell_dumbbells", "full_gym"], stretch: false, joint: { shoulder: 0, knee: 0, lowerBack: 0 }, rest: 60, step: 2.5, note: "Anti-estensione core a basso stress lombare" }
  ];

  /* ========================================================================
     3. TEMPLATE SPLIT PER FREQUENZA (2–6 GIORNI)
     ======================================================================== */
  function buildSplitBlueprint(days, splitPref, objectiveId) {
    const d = Math.max(2, Math.min(6, parseInt(days, 10) || 3));
    let split = splitPref || "auto";
    if (split === "auto") {
      if (d <= 3) split = "full_body";
      else if (d === 4) split = "upper_lower";
      else if (d === 5) split = "ul_ppl";
      else split = "ppl";
    }

    if (split === "full_body") {
      const fbDays = [
        {
          name: "Giorno A — Full Body",
          focus: "Gambe, Tirata verticale, Petto alto & Braccia",
          slots: [
            { pattern: "quad", role: "primary", forcePrimary: true },
            { pattern: "pull_v", role: "primary", forcePrimary: true },
            { pattern: "push_inc", role: "secondary" },
            { pattern: "pull_upper", role: "secondary" },
            { pattern: "ham_iso", role: "isolation" },
            { pattern: "iso_lat", role: "isolation" },
            { pattern: "iso_bi", role: "isolation", ssPair: "arms" },
            { pattern: "iso_tri", role: "isolation", ssPair: "arms" },
            { pattern: "core", role: "core" }
          ]
        },
        {
          name: "Giorno B — Full Body",
          focus: "Spinta orizzontale, Remata, Spalle & Quadricipiti/Femorali",
          slots: [
            { pattern: "push_h", role: "primary", forcePrimary: true },
            { pattern: "pull_h", role: "primary", forcePrimary: true },
            { pattern: "hip_hinge", role: "primary" },
            { pattern: "push_v", role: "secondary" },
            { pattern: "quad", role: "secondary" },
            { pattern: "iso_bi", role: "isolation", ssPair: "arms" },
            { pattern: "iso_tri", role: "isolation", ssPair: "arms" },
            { pattern: "iso_calf", role: "isolation" }
          ]
        },
        {
          name: "Giorno C — Full Body",
          focus: "Volume bilanciato: Gambe, Petto, Dorso completo & Braccia",
          slots: [
            { pattern: "quad", role: "primary" },
            { pattern: "push_inc", role: "primary", forcePrimary: true },
            { pattern: "pull_h", role: "primary" },
            { pattern: "pull_v", role: "secondary" },
            { pattern: "push_iso", role: "isolation" },
            { pattern: "ham_iso", role: "isolation" },
            { pattern: "iso_lat", role: "isolation" },
            { pattern: "iso_bi", role: "isolation", ssPair: "arms" },
            { pattern: "iso_tri", role: "isolation", ssPair: "arms" }
          ]
        }
      ];
      const out = [];
      for (let i = 0; i < d; i++) {
        const src = fbDays[i % fbDays.length];
        out.push({
          name: d <= 3 ? src.name : `Giorno ${String.fromCharCode(65 + i)} — Full Body`,
          focus: src.focus,
          slots: src.slots.slice()
        });
      }
      return { splitName: `Full Body ${d}×/sett.`, days: out };
    }

    if (split === "upper_lower") {
      const ulDays = [
        {
          name: "Giorno A — Upper 1",
          focus: "Petto, Dorso verticale/orizzontale, Spalle & Braccia",
          slots: [
            { pattern: "push_h", role: "primary", forcePrimary: true },
            { pattern: "pull_v", role: "primary", forcePrimary: true },
            { pattern: "push_inc", role: "secondary" },
            { pattern: "pull_h", role: "secondary" },
            { pattern: "iso_lat", role: "isolation" },
            { pattern: "iso_bi", role: "isolation", ssPair: "arms" },
            { pattern: "iso_tri", role: "isolation", ssPair: "arms" }
          ]
        },
        {
          name: "Giorno B — Lower 1",
          focus: "Quadricipiti, Femorali/Glutei, Polpacci & Core",
          slots: [
            { pattern: "quad", role: "primary", forcePrimary: true },
            { pattern: "hip_hinge", role: "primary", forcePrimary: true },
            { pattern: "quad", role: "secondary" },
            { pattern: "ham_iso", role: "isolation" },
            { pattern: "quad_iso", role: "isolation" },
            { pattern: "iso_calf", role: "isolation" },
            { pattern: "core", role: "core" }
          ]
        },
        {
          name: "Giorno C — Upper 2",
          focus: "Spinta inclinata, Remate pesanti, Deltoidi & Braccia",
          slots: [
            { pattern: "push_inc", role: "primary", forcePrimary: true },
            { pattern: "pull_h", role: "primary", forcePrimary: true },
            { pattern: "push_v", role: "secondary" },
            { pattern: "pull_v", role: "secondary" },
            { pattern: "push_iso", role: "isolation" },
            { pattern: "rear_delt", role: "isolation" },
            { pattern: "iso_bi", role: "isolation", ssPair: "arms" },
            { pattern: "iso_tri", role: "isolation", ssPair: "arms" }
          ]
        },
        {
          name: "Giorno D — Lower 2",
          focus: "Catena posteriore, Monolaterali gambe, Polpacci & Core",
          slots: [
            { pattern: "hip_hinge", role: "primary", forcePrimary: true },
            { pattern: "quad", role: "primary" },
            { pattern: "ham_iso", role: "isolation" },
            { pattern: "quad_iso", role: "isolation" },
            { pattern: "iso_calf", role: "isolation" },
            { pattern: "core", role: "core" }
          ]
        }
      ];
      return { splitName: `Upper / Lower ${d}×/sett.`, days: ulDays.slice(0, Math.min(d, 4)).concat(d > 4 ? ulDays.slice(0, d - 4).map((x, idx) => Object.assign({}, x, { name: `Giorno ${String.fromCharCode(69 + idx)} — ${x.name.split("—")[1].trim()}` })) : []) };
    }

    if (split === "ul_ppl") {
      return {
        splitName: "Upper / Lower + Push / Pull / Legs (5×/sett.)",
        days: [
          {
            name: "Giorno A — Upper (Forza/Base)",
            focus: "Spinte e tirate principali + braccia",
            slots: [
              { pattern: "push_h", role: "primary", forcePrimary: true },
              { pattern: "pull_v", role: "primary", forcePrimary: true },
              { pattern: "push_v", role: "secondary" },
              { pattern: "pull_h", role: "secondary" },
              { pattern: "iso_lat", role: "isolation" },
              { pattern: "iso_bi", role: "isolation", ssPair: "arms" },
              { pattern: "iso_tri", role: "isolation", ssPair: "arms" }
            ]
          },
          {
            name: "Giorno B — Lower (Base)",
            focus: "Quadricipiti, Femorali, Polpacci & Core",
            slots: [
              { pattern: "quad", role: "primary", forcePrimary: true },
              { pattern: "hip_hinge", role: "primary", forcePrimary: true },
              { pattern: "quad_iso", role: "isolation" },
              { pattern: "ham_iso", role: "isolation" },
              { pattern: "iso_calf", role: "isolation" },
              { pattern: "core", role: "core" }
            ]
          },
          {
            name: "Giorno C — Push (Spinta)",
            focus: "Petto completo, Deltoidi anteriori/laterali & Tricipiti",
            slots: [
              { pattern: "push_inc", role: "primary", forcePrimary: true },
              { pattern: "push_h", role: "secondary" },
              { pattern: "push_iso", role: "isolation" },
              { pattern: "iso_lat", role: "isolation" },
              { pattern: "iso_tri", role: "isolation" },
              { pattern: "iso_tri", role: "isolation" }
            ]
          },
          {
            name: "Giorno D — Pull (Tirata)",
            focus: "Dorsali, Alta schiena, Deltoidi posteriori & Bicipiti",
            slots: [
              { pattern: "pull_h", role: "primary", forcePrimary: true },
              { pattern: "pull_v", role: "secondary" },
              { pattern: "pull_upper", role: "secondary" },
              { pattern: "rear_delt", role: "isolation" },
              { pattern: "iso_bi", role: "isolation" },
              { pattern: "iso_bi", role: "isolation" }
            ]
          },
          {
            name: "Giorno E — Legs (Gambe)",
            focus: "Catena posteriore, Monolaterali, Polpacci & Core",
            slots: [
              { pattern: "quad", role: "primary" },
              { pattern: "ham_iso", role: "isolation" },
              { pattern: "quad", role: "secondary" },
              { pattern: "hip_hinge", role: "secondary" },
              { pattern: "iso_calf", role: "isolation" },
              { pattern: "core", role: "core" }
            ]
          }
        ]
      };
    }

    // PPL (3 o 6 giorni)
    const pplBase = [
      {
        name: "Giorno A — Push (Spinta)",
        focus: "Petto, Spalle & Tricipiti",
        slots: [
          { pattern: "push_h", role: "primary", forcePrimary: true },
          { pattern: "push_inc", role: "secondary" },
          { pattern: "push_v", role: "secondary" },
          { pattern: "push_iso", role: "isolation" },
          { pattern: "iso_lat", role: "isolation" },
          { pattern: "iso_tri", role: "isolation" },
          { pattern: "iso_tri", role: "isolation" }
        ]
      },
      {
        name: "Giorno B — Pull (Tirata)",
        focus: "Dorsali, Alta schiena, Deltoidi posteriori & Bicipiti",
        slots: [
          { pattern: "pull_v", role: "primary", forcePrimary: true },
          { pattern: "pull_h", role: "primary" },
          { pattern: "pull_upper", role: "secondary" },
          { pattern: "rear_delt", role: "isolation" },
          { pattern: "iso_bi", role: "isolation" },
          { pattern: "iso_bi", role: "isolation" }
        ]
      },
      {
        name: "Giorno C — Legs (Gambe)",
        focus: "Quadricipiti, Femorali/Glutei, Polpacci & Core",
        slots: [
          { pattern: "quad", role: "primary", forcePrimary: true },
          { pattern: "hip_hinge", role: "primary" },
          { pattern: "quad", role: "secondary" },
          { pattern: "ham_iso", role: "isolation" },
          { pattern: "quad_iso", role: "isolation" },
          { pattern: "iso_calf", role: "isolation" },
          { pattern: "core", role: "core" }
        ]
      }
    ];

    if (d <= 3) {
      return { splitName: `Push / Pull / Legs (${d}×/sett.)`, days: pplBase.slice(0, d) };
    }
    const ppl6 = pplBase.concat(pplBase.map((day, idx) => ({
      name: `Giorno ${String.fromCharCode(68 + idx)} — ${day.name.split("—")[1].trim()} 2`,
      focus: day.focus + " (variante stretch/volume)",
      slots: day.slots.slice()
    })));
    return { splitName: `Push / Pull / Legs (${d}×/sett.)`, days: ppl6.slice(0, d) };
  }

  /* ========================================================================
     4. FILTRAGGIO, SCORING & GENERAZIONE PROGRAMMA OFFLINE
     ======================================================================== */
  function isJointSafe(item, joints) {
    if (!joints || !joints.length) return true;
    for (const j of joints) {
      if (item.joint && item.joint[j] >= 2) return false;
    }
    return true;
  }

  function pickExerciseForSlot(slot, opts) {
    const { equipment, joints, usedInDay, usedInWeekCount, obj, levelCfg, seed } = opts;

    const matchPattern = item => {
      if (item.pattern === slot.pattern) return true;
      // Fallback sicuri quando un pattern specifico ha poche opzioni con l'attrezzatura scelta
      if (slot.pattern === "quad_iso" && item.pattern === "quad") return true;
      if (slot.pattern === "ham_iso" && item.pattern === "hip_hinge") return true;
      if (slot.pattern === "push_inc" && item.pattern === "push_h") return true;
      if (slot.pattern === "pull_upper" && item.pattern === "pull_h") return true;
      return false;
    };

    let candidates = EXERCISE_DB.filter(item =>
      matchPattern(item) &&
      item.eq.includes(equipment) &&
      isJointSafe(item, joints) &&
      !usedInDay.has(item.catalogId)
    );

    if (!candidates.length) {
      candidates = EXERCISE_DB.filter(item =>
        matchPattern(item) &&
        item.eq.includes(equipment) &&
        !usedInDay.has(item.catalogId)
      );
    }
    if (!candidates.length) {
      candidates = EXERCISE_DB.filter(item => matchPattern(item) && !usedInDay.has(item.catalogId));
    }
    if (!candidates.length) return null;

    const scored = candidates.map((item, idx) => {
      let score = 0;
      if (item.pattern === slot.pattern) score += 20;
      if (item.role === slot.role) score += 10;
      if (obj.stretchPriority && item.stretch) score += 6;
      if (levelCfg.prefersMachines && item.eq.includes("machines_cables")) score += 4;
      // Preferisci variare esercizi nei diversi giorni della settimana (tranne i primari se serve)
      const wCount = usedInWeekCount.get(item.catalogId) || 0;
      score -= wCount * (slot.role === "primary" ? 5 : 14);
      // Piccola rotazione deterministica per "Rigenera variante"
      const rot = ((idx + (seed || 0)) % Math.max(1, candidates.length));
      score += (candidates.length - rot) * (seed ? 2.5 : 0.4);
      // Se un articolazione sensibile ha stress=1 penalizza lievemente rispetto a stress=0
      (joints || []).forEach(j => {
        if (item.joint && item.joint[j] === 1) score -= 4;
      });
      return { item, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0].item;
  }

  function estimateSessionMinutes(exercises) {
    if (!exercises || !exercises.length) return 0;
    let totalSec = 360; // 6 min riscaldamento generale
    const seenSs = new Set();
    exercises.forEach(ex => {
      const sets = Math.max(1, parseInt(ex.sets, 10) || 3);
      const rest = Math.max(20, parseInt(ex.restSec, 10) || 90);
      if (ex.supersetGroupId) {
        if (!seenSs.has(ex.supersetGroupId)) {
          seenSs.add(ex.supersetGroupId);
          totalSec += sets * (75 + rest); // 2 esercizi in superserie + 1 recupero
        }
      } else {
        totalSec += sets * (42 + rest);
      }
    });
    return Math.round(totalSec / 60);
  }

  // Le routine generate corrispondono ai giorni della settimana scelti
  // (profile.days): sommare tutte le routine equivale al volume settimanale.
  function computeProgramAudit(routines, profile, obj, splitName) {
    const weeklyMap = {};
    (S.MUSCLE_GROUPS || []).forEach(mg => {
      const lm = (S.WEEKLY_VOLUME_LANDMARKS && S.WEEKLY_VOLUME_LANDMARKS[mg]) || { mev: 6, mavLow: 10, mavHigh: 16, mrv: 20 };
      weeklyMap[mg] = { muscleGroup: mg, direct: 0, indirect: 0, total: 0, landmarks: lm, zone: "below_mev" };
    });

    let pushSets = 0;
    let pullSets = 0;
    let quadSets = 0;
    let hamSets = 0;
    let stretchCount = 0;
    let totalExCount = 0;
    const dayDurations = [];

    routines.forEach(r => {
      dayDurations.push(estimateSessionMinutes(r.exercises));
      (r.exercises || []).forEach(ex => {
        totalExCount++;
        const dbMatch = EXERCISE_DB.find(d => d.catalogId === ex.catalogId);
        if (dbMatch && dbMatch.stretch) stretchCount++;
        const mg = ex.muscleGroup || S.inferMuscleGroup(ex.name, ex.focus);
        const sets = Math.max(1, parseInt(ex.sets, 10) || 3);
        if (mg === "Petto" || mg === "Spalle") pushSets += sets;
        if (mg === "Schiena") pullSets += sets;
        if (mg === "Quadricipiti") quadSets += sets;
        if (mg === "Femorali/Glutei") hamSets += sets;

        if (!weeklyMap[mg]) {
          weeklyMap[mg] = { muscleGroup: mg, direct: 0, indirect: 0, total: 0, landmarks: { mev: 6, mavLow: 10, mavHigh: 16, mrv: 20 }, zone: "below_mev" };
        }
        weeklyMap[mg].direct += sets;
        if (typeof S.getSecondaryMuscleGroups === "function") {
          (S.getSecondaryMuscleGroups(mg, ex.name) || []).forEach(smg => {
            if (weeklyMap[smg]) {
              weeklyMap[smg].indirect = Math.round((weeklyMap[smg].indirect + sets * 0.5) * 10) / 10;
            }
          });
        }
      });
    });

    Object.keys(weeklyMap).forEach(mg => {
      const e = weeklyMap[mg];
      e.total = Math.round((e.direct + e.indirect) * 10) / 10;
      if (e.total >= e.landmarks.mrv) e.zone = "high_mrv";
      else if (e.total >= e.landmarks.mev) e.zone = "optimal_mav";
      else e.zone = "below_mev";
    });

    const avgMin = dayDurations.length
      ? Math.round(dayDurations.reduce((a, b) => a + b, 0) / dayDurations.length)
      : 0;
    const pullPushRatio = pushSets > 0 ? Math.round((pullSets / pushSets) * 100) / 100 : 1;
    const stretchPct = totalExCount > 0 ? Math.round((stretchCount / totalExCount) * 100) : 0;

    const reasons = [
      { icon: "🎯", label: `Split: ${splitName}`, detail: obj.rationale },
      { icon: "⏱️", label: `Durata stimata: ~${avgMin} min/seduta`, detail: `Tarata su ${profile.durationMin} min target${profile.durationMin <= 45 ? " con superserie antagoniste per risparmiare tempo" : ""}.` },
      { icon: "⚖️", label: "Equilibrio Biomeccanico", detail: `Rapporto Tirata/Spinta: ${pullPushRatio}:1 · Quadricipiti ${quadSets} vs Femorali/Glutei ${hamSets} serie dirette · ${stretchPct}% esercizi ad alto stimolo in allungamento.` }
    ];
    if (profile.priorities && profile.priorities.length) {
      reasons.push({ icon: "🔥", label: `Priorità muscolari: ${profile.priorities.join(", ")}`, detail: "Volume settimanale potenziato sui distretti prioritari mantenendo il resto in fascia sostenibile." });
    }
    if (profile.joints && profile.joints.length) {
      const jLabels = { shoulder: "Spalle", knee: "Ginocchia", lowerBack: "Schiena bassa" };
      reasons.push({ icon: "🛡️", label: `Protezione articolare: ${profile.joints.map(j => jLabels[j] || j).join(", ")}`, detail: "Esclusi gli esercizi ad alto stress sulle articolazioni indicate e sostituiti con varianti sicure e stabili." });
    }

    return {
      splitName,
      avgDurationMin: avgMin,
      dayDurations,
      weeklyVolumes: Object.values(weeklyMap).filter(v => v.total > 0).sort((a, b) => b.total - a.total),
      pullPushRatio,
      stretchPct,
      reasons
    };
  }

  function calibrateExerciseFromContext(ex, obj, context) {
    const getBest1RM = context && typeof context.getBestHistorical1RM === "function"
      ? context.getBestHistorical1RM
      : () => 0;
    const catalog = (context && Array.isArray(context.catalog)) ? context.catalog : [];
    const roundingStep = (context && context.weightStep) || 2.5;

    const catMatch = catalog.find(c =>
      (ex.catalogId && c.id === ex.catalogId) || S.normalizeName(c.name) === S.normalizeName(ex.name)
    );
    if (catMatch) {
      ex.catalogId = catMatch.id;
      if (S.parseNum(catMatch.weightStep) > 0) {
        ex.weightStep = Math.round(S.parseNum(catMatch.weightStep) * 100) / 100;
      }
    }

    const best1RM = getBest1RM(ex);
    if (best1RM > 0) {
      const isForza = ex.focus === "Forza" || ex.stimulus === "Forza";
      const pct = isForza ? obj.pct1RMPrimary : (ex.role === "isolation" ? obj.pct1RMIsolation : obj.pct1RMSecondary);
      const step = ex.weightStep || roundingStep;
      const calibrated = S.roundToGymStep(best1RM * pct, step);
      if (calibrated > 0) ex.defaultWeight = calibrated;
    }
    delete ex.role;
    return ex;
  }

  function generateProgram(rawProfile, context) {
    const profile = {
      objective: OBJECTIVES[rawProfile && rawProfile.objective] ? rawProfile.objective : "Ipertrofia",
      days: Math.max(2, Math.min(6, parseInt(rawProfile && rawProfile.days, 10) || 3)),
      split: (rawProfile && rawProfile.split) || "auto",
      durationMin: Math.max(30, Math.min(100, parseInt(rawProfile && rawProfile.durationMin, 10) || 60)),
      level: LEVEL_CONFIG[rawProfile && rawProfile.level] ? rawProfile.level : "intermedio",
      equipment: EQUIPMENT_PROFILES[rawProfile && rawProfile.equipment] ? rawProfile.equipment : "full_gym",
      priorities: Array.isArray(rawProfile && rawProfile.priorities) ? rawProfile.priorities.slice(0, 2) : [],
      joints: Array.isArray(rawProfile && rawProfile.joints) ? rawProfile.joints.slice() : [],
      seed: parseInt(rawProfile && rawProfile.seed, 10) || 0
    };

    const obj = OBJECTIVES[profile.objective];
    const levelCfg = LEVEL_CONFIG[profile.level];
    const bp = buildSplitBlueprint(profile.days, profile.split, profile.objective);
    const usedInWeekCount = new Map();

    // Limite massimo esercizi per seduta in base a durata + livello
    let maxSlotsPerDay = levelCfg.maxExPerDay;
    if (profile.durationMin <= 45) maxSlotsPerDay = Math.min(maxSlotsPerDay, 6);
    else if (profile.durationMin <= 60) maxSlotsPerDay = Math.min(maxSlotsPerDay, 8);
    else maxSlotsPerDay = Math.min(9, maxSlotsPerDay + 1);
    if (profile.objective === "Minimalista") maxSlotsPerDay = Math.min(maxSlotsPerDay, 6);

    const routines = bp.days.map((dayDef, dIdx) => {
      const usedInDay = new Set();
      const activeSlots = dayDef.slots.slice(0, maxSlotsPerDay);

      // Se l'utente ha una priorità muscolare e c'è spazio o lo slot è già presente, aumentiamo le serie
      const dayMuscleSets = {};
      const ssIds = {};
      const exercises = [];

      activeSlots.forEach(slot => {
        const picked = pickExerciseForSlot(slot, {
          equipment: profile.equipment,
          joints: profile.joints,
          usedInDay,
          usedInWeekCount,
          obj,
          levelCfg,
          seed: profile.seed + dIdx
        });
        if (!picked) return;

        usedInDay.add(picked.catalogId);
        usedInWeekCount.set(picked.catalogId, (usedInWeekCount.get(picked.catalogId) || 0) + 1);

        const isPriority = profile.priorities.includes(picked.muscleGroup);
        const isPrimary = slot.role === "primary" || slot.forcePrimary;
        const isIso = picked.role === "isolation";
        const isCore = picked.role === "core" || picked.muscleGroup === "Core";

        // Calcolo serie con cap anti junk-volume (<= 8 serie/seduta/muscolo)
        let baseSets = isPrimary ? 4 : 3;
        if (profile.durationMin <= 45 || profile.objective === "Minimalista") {
          baseSets = isPrimary ? 3 : 2;
        } else if (profile.level === "principiante") {
          baseSets = 3;
        } else if (profile.level === "avanzato" && isPrimary && profile.durationMin >= 70) {
          baseSets = 4;
        }
        if (isPriority && baseSets < 4) baseSets += 1;
        if (profile.priorities.length > 0 && !isPriority && !isPrimary && baseSets > 2 && profile.durationMin <= 60) {
          baseSets = Math.max(2, baseSets - 1);
        }

        const alreadyForMuscle = dayMuscleSets[picked.muscleGroup] || 0;
        const maxAllowed = Math.max(2, 8 - alreadyForMuscle);
        const finalSets = Math.max(2, Math.min(5, Math.min(baseSets, maxAllowed)));
        dayMuscleSets[picked.muscleGroup] = alreadyForMuscle + finalSets;

        // Focus, ripetizioni, metodo GymCoach e recuperi evidence-based
        const focus = isCore
          ? "Core"
          : (isPrimary ? obj.focusCompound : "Ipertrofia");
        const repsTarget = isCore
          ? obj.repsCore
          : (isPrimary ? obj.repsPrimary : (isIso ? obj.repsIsolation : obj.repsSecondary));
        const method = isCore
          ? "rep_goal"
          : (isPrimary ? obj.methodPrimary : (isIso ? obj.methodIsolation : obj.methodSecondary));

        let ssGroupId = null;
        if (slot.ssPair && (profile.durationMin <= 65 || profile.objective === "Minimalista" || profile.objective === "Resistenza" || slot.ssPair === "arms")) {
          if (!ssIds[slot.ssPair]) ssIds[slot.ssPair] = S.uid("ss");
          ssGroupId = ssIds[slot.ssPair];
        }

        let restSec = S.estimateRecommendedRestSec(
          { muscleGroup: picked.muscleGroup, name: picked.name, focus },
          focus,
          Boolean(ssGroupId),
          method
        );
        restSec = Math.max(20, Math.min(240, Math.round((restSec * obj.restScale) / 15) * 15));
        if (method === "myo_reps") restSec = 20;

        const exObj = calibrateExerciseFromContext({
          id: S.uid("ex"),
          catalogId: picked.catalogId,
          name: picked.name,
          muscleGroup: picked.muscleGroup,
          focus,
          stimulus: focus === "Forza" ? "Forza" : "Ipertrofia",
          progressionMethod: method,
          sets: finalSets,
          repsTarget,
          defaultWeight: 0,
          weightStep: picked.step || null,
          restSec,
          supersetGroupId: ssGroupId,
          note: picked.note || "",
          role: picked.role
        }, obj, context);

        exercises.push(exObj);
      });

      const routineObj = {
        id: S.uid("routine"),
        name: `${dayDef.name} (${obj.label})`,
        subtitle: dayDef.focus,
        stimulus: obj.stimulus,
        exercises
      };
      S.normalizeRoutineSupersets(routineObj.exercises);
      return routineObj;
    });

    const audit = computeProgramAudit(routines, profile, obj, bp.splitName);
    return {
      source: "offline",
      profile,
      routines,
      audit
    };
  }

  function getAlternativesForExercise(ex, profile) {
    if (!ex) return [];
    const currentDb = EXERCISE_DB.find(d => d.catalogId === ex.catalogId || S.normalizeName(d.name) === S.normalizeName(ex.name));
    const targetMuscle = ex.muscleGroup || (currentDb && currentDb.muscleGroup) || S.inferMuscleGroup(ex.name, ex.focus);
    const targetPattern = currentDb ? currentDb.pattern : null;
    const eq = (profile && profile.equipment) || "full_gym";
    const joints = (profile && profile.joints) || [];

    return EXERCISE_DB
      .filter(d => d.catalogId !== ex.catalogId && S.normalizeName(d.name) !== S.normalizeName(ex.name))
      .filter(d => (targetPattern && d.pattern === targetPattern) || d.muscleGroup === targetMuscle)
      .filter(d => d.eq.includes(eq))
      .filter(d => isJointSafe(d, joints))
      .sort((a, b) => {
        const aPat = targetPattern && a.pattern === targetPattern ? 1 : 0;
        const bPat = targetPattern && b.pattern === targetPattern ? 1 : 0;
        if (bPat !== aPat) return bPat - aPat;
        return (b.stretch ? 1 : 0) - (a.stretch ? 1 : 0);
      })
      .slice(0, 8);
  }

  function buildSwappedExercise(oldEx, altItem, profile, context) {
    const obj = OBJECTIVES[profile && profile.objective] || OBJECTIVES.Ipertrofia;
    const focus = oldEx.focus || "Ipertrofia";
    const method = oldEx.progressionMethod || S.getRecommendedMethodForExercise(
      { name: altItem.name, muscleGroup: altItem.muscleGroup, focus },
      profile && profile.objective
    );
    let restSec = S.estimateRecommendedRestSec(
      { muscleGroup: altItem.muscleGroup, name: altItem.name, focus },
      focus,
      Boolean(oldEx.supersetGroupId),
      method
    );
    restSec = Math.max(20, Math.min(240, Math.round((restSec * obj.restScale) / 15) * 15));
    if (method === "myo_reps") restSec = 20;

    return calibrateExerciseFromContext({
      id: oldEx.id || S.uid("ex"),
      catalogId: altItem.catalogId,
      name: altItem.name,
      muscleGroup: altItem.muscleGroup,
      focus,
      stimulus: focus === "Forza" ? "Forza" : "Ipertrofia",
      progressionMethod: method,
      sets: oldEx.sets || 3,
      repsTarget: oldEx.repsTarget || "8–12",
      defaultWeight: 0,
      weightStep: altItem.step || null,
      restSec,
      supersetGroupId: oldEx.supersetGroupId || null,
      note: altItem.note || "",
      role: altItem.role
    }, obj, context);
  }

  /* ========================================================================
     5. OPZIONE AI ESTERNA FACOLTATIVA (CHIAVE ISOLATA FUORI DAI BACKUP!)
     ======================================================================== */
  function getDefaultAiConfig() {
    return {
      provider: "gemini", // "gemini" | "openai"
      apiKey: "",
      model: "gemini-2.5-flash",
      endpoint: "https://api.openai.com/v1/chat/completions"
    };
  }

  function loadAiConfig() {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(AI_SECRET_STORAGE_KEY) : null;
      if (!raw) return getDefaultAiConfig();
      const parsed = JSON.parse(raw);
      return Object.assign(getDefaultAiConfig(), parsed || {});
    } catch {
      return getDefaultAiConfig();
    }
  }

  function saveAiConfig(cfg) {
    const clean = Object.assign(getDefaultAiConfig(), cfg || {});
    clean.provider = clean.provider === "openai" ? "openai" : "gemini";
    clean.apiKey = String(clean.apiKey || "").trim();
    clean.model = String(clean.model || (clean.provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini")).trim();
    clean.endpoint = String(clean.endpoint || "https://api.openai.com/v1/chat/completions").trim();
    try {
      if (global.localStorage) {
        global.localStorage.setItem(AI_SECRET_STORAGE_KEY, JSON.stringify(clean));
      }
    } catch { /* ignorato */ }
    return clean;
  }

  function clearAiApiKey() {
    const cur = loadAiConfig();
    cur.apiKey = "";
    return saveAiConfig(cur);
  }

  function buildAiPrompt(profile, customNotes, context) {
    const obj = OBJECTIVES[profile.objective] || OBJECTIVES.Ipertrofia;
    const eqLabel = (EQUIPMENT_PROFILES[profile.equipment] || EQUIPMENT_PROFILES.full_gym).label;
    const catalogNames = ((context && context.catalog) || []).slice(0, 45).map(c => `${c.name} (${c.muscleGroup})`).join(", ");
    const validMuscles = (S.MUSCLE_GROUPS || []).join(", ");
    const validMethods = Object.keys(S.TRAINING_METHODS || {}).join(", ");

    return [
      "Sei un Personal Trainer certificato aggiornato alla letteratura scientifica 2024-2026 (Schoenfeld, Pelland 2025/26, Helms, Singer 2024).",
      "Crea un programma di allenamento personalizzato restituendo SOLO un oggetto JSON valido (nessun testo fuori dal JSON, nessun markdown).",
      `Profilo utente: Obiettivo=${obj.label}, Giorni/settimana=${profile.days}, Split=${profile.split}, Durata seduta=${profile.durationMin} min, Livello=${profile.level}, Attrezzatura=${eqLabel}.`,
      profile.priorities && profile.priorities.length ? `Muscoli prioritari: ${profile.priorities.join(", ")}.` : "",
      profile.joints && profile.joints.length ? `Articolazioni da proteggere (EVITA esercizi ad alto stress su queste): ${profile.joints.join(", ")}.` : "",
      customNotes ? `Richieste specifiche utente: ${customNotes}` : "",
      catalogNames ? `Esercizi già presenti nel catalogo dell'utente (preferisci questi nomi esatti quando adatti per mantenere lo storico 1RM): ${catalogNames}.` : "",
      `Valori ammessi per muscleGroup: [${validMuscles}].`,
      `Valori ammessi per progressionMethod: [${validMethods}].`,
      'Schema JSON richiesto: {"splitName":"...","summary":"...","routines":[{"name":"Giorno A — ...","subtitle":"...","stimulus":"Forza|Ipertrofia|Misto","exercises":[{"name":"...","muscleGroup":"...","focus":"Forza|Ipertrofia|Core","sets":3,"repsTarget":"8-12","restSec":90,"progressionMethod":"dynamic_double","note":"breve cue tecnico","supersetTag":""}]}]}',
      "Usa lo stesso supersetTag (es. 'ss1') SOLO su due esercizi adiacenti da fare in superserie."
    ].filter(Boolean).join("\n");
  }

  function extractJsonFromAiText(rawText) {
    const txt = String(rawText || "").trim();
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(txt);
    const candidate = fence ? fence[1].trim() : txt;
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace <= firstBrace) {
      throw new Error("Risposta AI non in formato JSON valido");
    }
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  }

  function parseAiProgramResponse(rawText, profile, context) {
    const data = extractJsonFromAiText(rawText);
    if (!data || !Array.isArray(data.routines) || !data.routines.length) {
      throw new Error("La risposta AI non contiene schede valide");
    }
    const obj = OBJECTIVES[profile.objective] || OBJECTIVES.Ipertrofia;
    const validMethods = S.TRAINING_METHODS || {};

    const routines = data.routines.slice(0, 7).map((r, rIdx) => {
      const ssMap = new Map();
      const exList = (Array.isArray(r.exercises) ? r.exercises : []).slice(0, 12).map(rawEx => {
        const name = String(rawEx.name || "").trim();
        if (!name) return null;
        const focusRaw = String(rawEx.focus || "Ipertrofia");
        const focus = /forza/i.test(focusRaw) ? "Forza" : (/core/i.test(focusRaw) ? "Core" : "Ipertrofia");
        const mg = (S.MUSCLE_GROUPS && S.MUSCLE_GROUPS.includes(rawEx.muscleGroup))
          ? rawEx.muscleGroup
          : S.inferMuscleGroup(name, focus);
        const sets = Math.max(1, Math.min(8, Math.round(S.parseNum(rawEx.sets)) || 3));
        const restSec = Math.max(15, Math.min(300, Math.round(S.parseNum(rawEx.restSec)) || 90));
        const method = validMethods[rawEx.progressionMethod]
          ? rawEx.progressionMethod
          : S.getRecommendedMethodForExercise({ name, muscleGroup: mg, focus }, profile.objective);
        let ssGid = null;
        const tag = String(rawEx.supersetTag || "").trim();
        if (tag) {
          if (!ssMap.has(tag)) ssMap.set(tag, S.uid("ss"));
          ssGid = ssMap.get(tag);
        }
        const dbMatch = EXERCISE_DB.find(d => S.normalizeName(d.name) === S.normalizeName(name));
        return calibrateExerciseFromContext({
          id: S.uid("ex"),
          catalogId: dbMatch ? dbMatch.catalogId : null,
          name,
          muscleGroup: mg,
          focus,
          stimulus: focus === "Forza" ? "Forza" : "Ipertrofia",
          progressionMethod: method,
          sets,
          repsTarget: String(rawEx.repsTarget || (focus === "Forza" ? "5–6" : "8–12")).trim(),
          defaultWeight: 0,
          weightStep: dbMatch ? dbMatch.step : null,
          restSec,
          supersetGroupId: ssGid,
          note: String(rawEx.note || "").trim().slice(0, 140),
          role: dbMatch ? dbMatch.role : "secondary"
        }, obj, context);
      }).filter(Boolean);

      const routineObj = {
        id: S.uid("routine"),
        name: String(r.name || `Giorno ${String.fromCharCode(65 + rIdx)}`).trim(),
        subtitle: String(r.subtitle || "").trim(),
        stimulus: ["Forza", "Ipertrofia", "Misto"].includes(r.stimulus) ? r.stimulus : obj.stimulus,
        exercises: exList
      };
      S.normalizeRoutineSupersets(routineObj.exercises);
      return routineObj;
    }).filter(r => r.exercises.length > 0);

    if (!routines.length) {
      throw new Error("Nessun esercizio valido restituito dall'AI");
    }

    const audit = computeProgramAudit(routines, profile, obj, String(data.splitName || "Programma AI Personalizzato"));
    if (data.summary) {
      audit.reasons.unshift({ icon: "🤖", label: "Nota Personal Trainer AI", detail: String(data.summary).trim() });
    }
    return {
      source: "ai",
      profile,
      routines,
      audit
    };
  }

  async function generateWithExternalAi(profile, customNotes, context, aiConfigOverride) {
    const cfg = aiConfigOverride || loadAiConfig();
    if (!cfg.apiKey) {
      throw new Error("Inserisci prima la tua chiave API nelle impostazioni AI esterna.");
    }
    if (typeof fetch !== "function") {
      throw new Error("Connessione fetch non disponibile in questo ambiente.");
    }

    const prompt = buildAiPrompt(profile, customNotes, context);
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 35000) : null;

    try {
      let rawText = "";
      if (cfg.provider === "gemini") {
        const model = encodeURIComponent(cfg.model || "gemini-2.5-flash");
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
        const resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cfg.apiKey
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.45,
              responseMimeType: "application/json"
            }
          }),
          signal: controller ? controller.signal : undefined
        });
        if (!resp.ok) {
          throw new Error(`Errore API Gemini (HTTP ${resp.status}). Verifica chiave, modello o quota.`);
        }
        const json = await resp.json();
        rawText = json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts
          ? json.candidates[0].content.parts.map(p => p.text || "").join("\n")
          : "";
      } else {
        const url = cfg.endpoint || "https://api.openai.com/v1/chat/completions";
        const resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.apiKey}`
          },
          body: JSON.stringify({
            model: cfg.model || "gpt-4o-mini",
            temperature: 0.45,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: "Rispondi solo con JSON valido conforme allo schema richiesto." },
              { role: "user", content: prompt }
            ]
          }),
          signal: controller ? controller.signal : undefined
        });
        if (!resp.ok) {
          throw new Error(`Errore API esterna (HTTP ${resp.status}). Verifica endpoint, chiave o modello.`);
        }
        const json = await resp.json();
        rawText = json && json.choices && json.choices[0] && json.choices[0].message
          ? (json.choices[0].message.content || "")
          : "";
      }
      return parseAiProgramResponse(rawText, profile, context);
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("Timeout richiesta AI (35s): riprova o usa il motore scientifico offline.");
      }
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  async function askAi(question, contextText, history) {
    const cfg = loadAiConfig();
    if (!cfg.apiKey) {
      throw new Error("Nessuna chiave API configurata: usa le risposte offline o salva una chiave nel Personal Trainer.");
    }
    const q = String(question || "").trim();
    if (!q) throw new Error("Scrivi una domanda.");
    if (typeof fetch !== "function") {
      throw new Error("Connessione non disponibile in questo ambiente.");
    }

    const systemText = [
      "Sei il coach di GymTracker ABC. Rispondi in italiano, in modo concreto e prudente, massimo 180 parole.",
      "Usa solo i dati del contesto fornito: se un dato manca, dillo invece di inventarlo.",
      "Non formulare diagnosi mediche: in caso di dolore o infortunio consiglia di fermarsi e rivolgersi a un professionista sanitario.",
      "Non ripetere il contesto e non usare markdown complesso: testo semplice, eventualmente con brevi elenchi.",
      contextText ? "CONTESTO:\n" + contextText : ""
    ].filter(Boolean).join("\n\n");

    const turns = (Array.isArray(history) ? history : [])
      .filter(h => h && (h.role === "user" || h.role === "assistant") && String(h.text || "").trim())
      .slice(-6)
      .map(h => ({ role: h.role, text: String(h.text).trim() }));

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 30000) : null;

    try {
      if (cfg.provider === "gemini") {
        const model = encodeURIComponent(cfg.model || "gemini-2.5-flash");
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
        const contents = turns.map(h => ({
          role: h.role === "assistant" ? "model" : "user",
          parts: [{ text: h.text }]
        }));
        contents.push({ role: "user", parts: [{ text: q }] });
        const resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cfg.apiKey
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemText }] },
            contents,
            generationConfig: { temperature: 0.4, maxOutputTokens: 800 }
          }),
          signal: controller ? controller.signal : undefined
        });
        if (!resp.ok) {
          throw new Error(`Errore API Gemini (HTTP ${resp.status}). Verifica chiave, modello o quota.`);
        }
        const json = await resp.json();
        const text = json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts
          ? json.candidates[0].content.parts.map(p => p.text || "").join("\n").trim()
          : "";
        if (!text) throw new Error("L'AI non ha restituito testo. Riprova o usa le risposte offline.");
        return text;
      }

      const url = cfg.endpoint || "https://api.openai.com/v1/chat/completions";
      const messages = [{ role: "system", content: systemText }]
        .concat(turns.map(h => ({ role: h.role, content: h.text })))
        .concat([{ role: "user", content: q }]);
      const resp = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`
        },
        body: JSON.stringify({
          model: cfg.model || "gpt-4o-mini",
          temperature: 0.4,
          messages
        }),
        signal: controller ? controller.signal : undefined
      });
      if (!resp.ok) {
        throw new Error(`Errore API esterna (HTTP ${resp.status}). Verifica endpoint, chiave o modello.`);
      }
      const json = await resp.json();
      const text = json && json.choices && json.choices[0] && json.choices[0].message
        ? String(json.choices[0].message.content || "").trim()
        : "";
      if (!text) throw new Error("L'AI non ha restituito testo. Riprova o usa le risposte offline.");
      return text;
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("Timeout richiesta AI (30s): riprova o usa le risposte offline.");
      }
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  global.GymTrainer = {
    OBJECTIVES,
    EQUIPMENT_PROFILES,
    LEVEL_CONFIG,
    EXERCISE_DB,
    generateProgram,
    getAlternativesForExercise,
    buildSwappedExercise,
    computeProgramAudit,
    estimateSessionMinutes,
    loadAiConfig,
    saveAiConfig,
    clearAiApiKey,
    buildAiPrompt,
    parseAiProgramResponse,
    generateWithExternalAi,
    askAi
  };
})(window);
