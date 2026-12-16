const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const dir = __dirname;
const files = fs.readdirSync(dir).filter(f => f.endsWith("_test.js")).sort();
if (!files.length) {
  console.error("Nessun file *_test.js trovato in tests/");
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  console.log(`\n== ${file} ==`);
  const res = spawnSync(process.execPath, [path.join(dir, file)], { stdio: "inherit" });
  if (res.status !== 0) {
    failed += 1;
    console.error(`FAIL ${file} (exit ${res.status})`);
  }
}

if (failed) {
  console.error(`\n${failed} file di test falliti su ${files.length}`);
  process.exit(1);
}
console.log(`\nTutti i ${files.length} file di test superati.`);
