# Changelog — GymTracker ABC

Tutte le versioni tracciabili dell'APK e della PWA. Il numero di build coincide con `android/app/build.gradle` (`versionCode`), con `APP_BUILD` in `www/js/app.js` e con il tag Git `v<versione>-build<versionCode>`.

## [1.2.1] - 2026-12-18 - Build 5

- `versionCode` 5, `versionName` 1.2.1, `APP_BUILD` `1.2.1 (2026-12-18.1)`, cache service worker `gymtracker-abc-v36`, schema dati `v4`.
- **Riprendi da immediato**: pulsante “Riprendi · …”/“Prossimo · …”, banner di recovery “Riprendi”, riapertura seduta dallo storico e import backup con sessione attiva portano subito la schermata sull’esercizio corretto (primo o ultimo) sotto l’header sticky; scroll istantaneo con calcolo del margine e clamp ai bordi del documento.
- **Header sticky ripristinato**: `overflow-x: clip` su `html, body` (con fallback `hidden`) non crea più un contenitore di scorrimento che annullava `position: sticky`; `fadeIn` ora agisce solo sull’opacità per non spostare il contenuto durante il cambio tab.
- **Schede predefinite riequilibrate**: Giorno A + Calf alla Leg Press (3×12–15) → 10 esercizi / 32 serie; Giorno B + Leg Curl (3×10–12) → 9 esercizi / 30 serie; Giorno C + Crunch al cavo / Abdominal Machine (3×12–15) → 10 esercizi / 31 serie. Volume settimanale diretto: Core 6 (MEV 4), Polpacci 6 (MEV 6), Femorali/Glutei 9 (MEV 6); tutti i gruppi almeno a MEV. Le schede già salvate non vengono modificate automaticamente (usare “Ripristina A-B-C” per riapplicare i default).
- **Test**: nuovo `tests/resume_jump_test.js` (scroll primo/ultimo esercizio, clamp, header sticky) e `tests/default_routines_balance_test.js` (composizione schede, adiacenza superserie, copertura e MEV settimanali). `npm test`: 11 file superati.

## [1.2.0] - 2026-12-17 - Build 4

- `versionCode` 4, `versionName` 1.2.0, `APP_BUILD` `1.2.0 (2026-12-17.1)`, cache service worker `gymtracker-abc-v35`, schema dati `v4`.
- **Limite peso massimo macchina**: nuovo campo “Peso massimo macchina (kg)” in Modifica Esercizio e nel Catalogo (vuoto = nessun limite). Default precompilato solo per Lat Machine (presa avanti) a 100 kg, modificabile. Sincronizzazione su catalogo e tutte le schede collegate come `weightStep`.
- **Coach al limite**: raggiunto il massimo (o se il prossimo salto lo supererebbe), GymCoach non propone più aumenti oltre il tetto, mostra un avviso dedicato e consiglia di passare a **Ipertrofia** (più ripetizioni, recupero adeguato) con azione 1-click, oppure di scegliere un esercizio alternativo dello stesso muscolo. Nessun carico suggerito o applicato oltre il massimo.
- **Badge e parametri in seduta**: badge `Max … kg` (evidenziato al raggiungimento, rosso se il peso inserito supera il limite), quarta cella “Max” nella barra parametri esercizio, stepper bloccato al limite con avviso, evidenziazione dei campi fuori soglia.
- **Alternative stesso muscolo**: elenco di esercizi alternativi direttamente nello spazio consiglio; il tocco apre la scelta tra sostituzione “Solo oggi” (temporanea) e “In scheda (permanente)”.
- **Modifica permanente della scheda in seduta**: nuovo pulsante ✏️ accanto a “Sostituisci solo oggi”; il selettore sostituzione distingue chiaramente “Solo oggi” da “In scheda (permanente)”, aggiorna scheda e riferimento al catalogo preservando serie svolte e bozza. Il ripristino dell’esercizio originale resta disponibile per le sostituzioni temporanee.
- **Catalogo CSV/JSON**: esportazione e importazione includono la colonna `Peso massimo (kg)` (compatibile con i file senza colonna; alias JSON `maxWeight`, `pesoMassimo`, `maxWeightKg`).
- **Test**: nuovo `tests/max_weight_test.js` (normalizzazione, migrazione v3→v4, default Lat 100, sync schede, CSV/JSON, backup, coach limite e clamp) e aggiornamento dei test esistenti allo schema v4.

- `versionCode` 3, `versionName` 1.1.1, `APP_BUILD` `1.1.1 (2026-12-16.1)`, cache service worker `gymtracker-abc-v34`.
- **Long-press più affidabile**: piccoli movimenti del dito (fino a ~26px) non annullano più la pressione di 1,5s; i campi bloccati non aprono focus/selezione nativa al tocco breve.
- **Modifica mobile**: allo sblocco il valore viene selezionato (anche su touch), così la digitazione lo sostituisce subito invece di accodarsi; il focus resta attivo dopo il rilascio.
- **Scorrimento**: trascinando su un campo bloccato la pagina scorre comunque, senza sbloccare il campo.

## [1.1.0] — 2026-12-16 — Build 2

- `versionCode` 2, `versionName` 1.1.0, `APP_BUILD` `1.1.0 (2026-12-16.1)`, cache service worker `gymtracker-abc-v33`.
- **Volume 28 giorni**: media settimanale su finestra scorrevole di 28 giorni confrontata con MEV/MAV/MRV, con gestione storico insufficiente e indicatore "Dati in raccolta".
- **Pulsante Riprendi**: sempre visibile quando c'è un esercizio attivo, ignora esercizi saltati/dati bloccati e resta sopra la barra recupero.
- **Protezione modifiche 1,5s**: nuova preferenza `Protezione modifiche (pressione 1,5s)` attiva di default; se disattivata Kg/Reps tornano modificabili con un tocco. Hint discreto sui campi bloccati.
- **Backup robusto**: export JSON con data (`exportedAt`), checksum FNV-1a 32 bit e validazione struttura; anteprima completa prima di importare; pulsante `Ripristina auto-backup esterno`.
- **Rotazione backup**: Android mantiene gli ultimi 3 backup in `Download/GymTracker`; PWA/browser ruota fino a 3 copie locali in IndexedDB (con limite esplicito in UI).
- **Soglia storage 75%**: avviso con proposta di export CSV dello storico e archiviazione delle sedute oltre 12 mesi (nessuna cancellazione automatica, azione annullabile).
- **Pulizia bozze**: rimozione assistita all'avvio delle bozze inattive da oltre 30 giorni senza serie completate, preservando sempre quelle con serie spuntate; toast con `Annulla`.
- **Toast con Annulla**: azioni distruttive (ripristino schede, salvataggio seduta, scarto/azzeramento bozza, importazione backup, archiviazione, pulizia bozze) offrono `Annulla`; `aria-live` coerente (`status`/`polite` per info, `alert`/`assertive` per errori).
- **Accessibilità**: supporto `prefers-reduced-motion`, contrasto migliorato dei badge, toast con `role`/`aria-live`/`aria-atomic`.
- **Qualità**: test automatici Node in `tests/` eseguiti con `npm test` prima della build APK in CI.

## [1.0.0] — Build 1

- Rilascio iniziale: schede Full Body A-B-C, superserie, 1RM Epley, RIR, progressioni, deload, timer recupero con allarme in background, backup JSON/CSV e catalogo esercizi.
