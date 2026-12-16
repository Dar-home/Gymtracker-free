const assert = require("node:assert");

global.window = global;
global.localStorage = {
  _m: new Map(),
  get length() { return this._m.size; },
  key(i) { return Array.from(this._m.keys())[i] ?? null; },
  getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
  setItem(k, v) { this._m.set(String(k), String(v)); },
  removeItem(k) { this._m.delete(k); },
  clear() { this._m.clear(); }
};
require("../www/js/storage.js");
const S = global.GymStorage;

// 1. Export CSV + round-trip (incluso peso custom dello step)
const sample = [
  { id: "a", name: 'Panca "Piana"; test', muscleGroup: "Petto", defaultStimulus: "Forza", defaultRestSec: 120, weightStep: 1.25, note: "Nota; con virgola, e\nriga" },
  { id: "b", name: "Crunch", muscleGroup: "Core", defaultStimulus: "Forza", defaultRestSec: 60, note: "" },
  { id: "c", name: "=FORMULA", muscleGroup: "Altro", defaultStimulus: "Ipertrofia", defaultRestSec: 90, note: "" }
];
const csv = S.buildCatalogCsv(sample);
assert.ok(csv.startsWith("\uFEFF"));
assert.ok(csv.includes("Nome;Gruppo muscolare;Stimolo;Step (kg);Recupero (s);Note"));
assert.ok(csv.includes('"Panca ""Piana""; test"'));
const round = S.parseCatalogText(csv);
assert.equal(round.items.length, 3);
const panca = round.items.find(i => i.name === 'Panca "Piana"; test');
assert.equal(panca.defaultRestSec, 120);
assert.equal(panca.weightStep, 1.25);
assert.equal(panca.note, "Nota; con virgola, e\nriga");
assert.equal(round.items.find(i => i.name === "Crunch").defaultStimulus, "Ipertrofia");
assert.equal(round.items.find(i => i.name === "Crunch").weightStep, null);
assert.ok(round.items.some(i => i.name === "=FORMULA"), "formula guard non deve perdere il nome");

// 2. CSV con virgola e header inglese, senza colonna step
const comma = S.parseCatalogText("name,muscle,stimulus,rest,note\nSquat,Quadricipiti,Forza,180,Gambe\nCurl,Petto,,999,");
assert.equal(comma.items.length, 2);
assert.equal(comma.items[0].name, "Squat");
assert.equal(comma.items[0].defaultRestSec, 180);
assert.equal(comma.items[1].muscleGroup, "Petto");
assert.equal(comma.items[1].defaultRestSec, 600);
assert.equal(comma.items[1].weightStep, null);

// 2b. Vecchio formato export (senza Step) resta importabile
const oldHeader = S.parseCatalogText("Nome;Gruppo muscolare;Stimolo;Recupero (s);Note\r\nLeg Press;Quadricipiti;Forza;180;Vecchio formato\r\n");
assert.equal(oldHeader.items.length, 1);
assert.equal(oldHeader.items[0].defaultRestSec, 180);
assert.equal(oldHeader.items[0].note, "Vecchio formato");

// 3. CSV senza header (posizionale)
const noHeader = S.parseCatalogText("Leg Press;Quadricipiti;Forza;180;Nota");
assert.equal(noHeader.items.length, 1);
assert.equal(noHeader.items[0].muscleGroup, "Quadricipiti");
assert.equal(noHeader.items[0].defaultStimulus, "Forza");

// 4. JSON: array, {catalog}, backup completo, {exercises}, step
const arr = S.parseCatalogText(JSON.stringify([{ name: "Alzate", muscleGroup: "Spalle", defaultRestSec: 75, weightStep: 2.5 }]));
assert.equal(arr.items[0].name, "Alzate");
assert.equal(arr.items[0].weightStep, 2.5);
const cat = S.parseCatalogText(JSON.stringify({ catalog: [{ name: "Rematore", muscle: "Schiena" }] }));
assert.equal(cat.items[0].name, "Rematore");
assert.equal(cat.items[0].muscleGroup, "Schiena");
const full = S.parseCatalogText(JSON.stringify({ app: "GymTracker ABC", data: { catalog: [{ name: "Calf", muscleGroup: "Polpacci" }] } }));
assert.equal(full.items[0].name, "Calf");
const exList = S.parseCatalogText(JSON.stringify({ exercises: [{ nome: "Trazioni", gruppo: "Schiena", recupero: 120 }] }));
assert.equal(exList.items[0].defaultRestSec, 120);

// 5. Duplicati nel file e righe senza nome
const dirty = S.parseCatalogText("Nome;Gruppo\nSquat;Quadricipiti\nsquat;Quadricipiti\n;Petto\nPanca;Petto");
assert.equal(dirty.items.length, 2);
assert.equal(dirty.skipped, 2);
assert.ok(dirty.errors.length >= 2);

// 6. Muscolo sconosciuto viene inferito, recupero minimo 10, step fuori scala
const inferred = S.parseCatalogText("Nome;Gruppo;Stimolo;Step (kg);Recupero\nLeg Extension;Sconosciuto;Forza;99;1");
assert.equal(inferred.items[0].muscleGroup, "Quadricipiti");
assert.equal(inferred.items[0].defaultRestSec, 10);
assert.equal(inferred.items[0].weightStep, 50);

// 7. File vuoto / JSON invalido (deve restare un errore JSON, non CSV)
assert.equal(S.parseCatalogText("").items.length, 0);
assert.ok(S.parseCatalogText("{bad json").errors.length > 0);
assert.ok(S.parseCatalogText('[{"name": "X",]').errors[0].startsWith("JSON non valido"));

// 8. CSV il cui primo nome inizia con "[" non deve essere scambiato per JSON
const bracket = S.parseCatalogText("[WIP] Panca;Petto;Forza;90;");
assert.equal(bracket.items.length, 1);
assert.equal(bracket.items[0].name, "[WIP] Panca");
assert.equal(bracket.items[0].muscleGroup, "Petto");

// 9. TSV / copia-incolla da Excel
const tsv = S.parseCatalogText("Nome\tGruppo muscolare\tRecupero (s)\nSquat\tQuadricipiti\t180\nPanca\tPetto\t90");
assert.equal(tsv.items.length, 2);
assert.equal(tsv.items[0].name, "Squat");
assert.equal(tsv.items[0].defaultRestSec, 180);
assert.equal(tsv.items[1].muscleGroup, "Petto");

// 10. Excel .xlsx (ZIP) e binari rifiutati con messaggio chiaro
const xlsx = S.parseCatalogText("PK\u0003\u0004\u0014\u0000\u0006\u0000\b\u0000test\u0000\u0000");
assert.equal(xlsx.items.length, 0);
assert.ok(/xlsx|binario/i.test(xlsx.errors[0]));
const binary = S.parseCatalogText("abc\u0000def");
assert.equal(binary.items.length, 0);
assert.ok(/xlsx|binario/i.test(binary.errors[0]));

// 11. Testo non UTF-8 (U+FFFD) rifiutato con istruzione
const broken = S.parseCatalogText("Nome;Gruppo\nPanca;Pett\uFFFD");
assert.equal(broken.items.length, 0);
assert.ok(/UTF-8/i.test(broken.errors[0]));

console.log("OK: catalogo CSV/TSV/JSON passa tutti i controlli");
