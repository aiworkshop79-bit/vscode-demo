'use strict';

/**
 * Egyszerű JSON-fájl alapú adattár.
 * MVP-re teljesen elegendő – nincs szükség natív kompilációra.
 *
 * Az adatfájl automatikusan karbantartott:
 *   - Mindig csak az utolsó 24 óra bejegyzéseit tartja meg.
 *   - Atomi írás (tmp → rename) az adatveszteség ellen.
 */

const fs   = require('fs');
const path = require('path');

const DB_FILE        = path.join(__dirname, 'data.json');
const RETENTION_HOURS = 24;

/** Betölti az adatokat a fájlból, hibánál üres struktúrát ad vissza. */
function load() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { reports: [] };
  }
}

/** Atomi mentés: tmp fájlba ír, majd átnevezi. */
function save(data) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, DB_FILE);
}

/**
 * Új bejegyzés hozzáadása + 24 óránál régebbiek törlése.
 * @returns {Array} Az összes aktuális bejegyzés (mentés után).
 */
function insertReport({ latitude, longitude, headache, fatigue }) {
  const data   = load();
  const cutoff = new Date(Date.now() - RETENTION_HOURS * 3_600_000).toISOString();

  data.reports.push({
    timestamp: new Date().toISOString(),
    latitude,
    longitude,
    headache,
    fatigue,
  });

  // Régi bejegyzések automatikus törlése
  data.reports = data.reports.filter(r => r.timestamp >= cutoff);

  save(data);
  return data.reports;
}

/**
 * Az utolsó `hours` óra összes bejegyzése.
 */
function getRecentReports(hours) {
  const cutoff = new Date(Date.now() - hours * 3_600_000).toISOString();
  return load().reports.filter(r => r.timestamp >= cutoff);
}

module.exports = { insertReport, getRecentReports };
