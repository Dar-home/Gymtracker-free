# Changelog — GymTracker ABC

Tutte le versioni tracciabili dell'APK e della PWA. Il numero di build coincide con `android/app/build.gradle` (`versionCode`), con `APP_BUILD` in `www/js/app.js` e con il tag Git `v<versione>-build<versionCode>`.

## [1.1.1] — 2026-12-16 — Build 3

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
