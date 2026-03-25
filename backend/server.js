'use strict';

const express = require('express');
const cors    = require('cors');
const path    = require('path');
const { insertReport, getRecentReports } = require('./db');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Konfiguráció ──────────────────────────────────────────────────────────────
const TIME_WINDOW_HOURS  = 3;   // Csak az utolsó N óra adatait vesszük figyelembe
const BASE_RADIUS_KM     = 30;  // Alap keresési sugár
const EXTENDED_RADIUS_KM = 60;  // Kiterjesztett sugár, ha nincs elég adat
const MIN_FOR_BASE       = 5;   // Ennyi találat alatt kiterjesztünk
const TOLERANCE          = 2;   // ±2 fejfájás / fáradtság különbség számít "hasonlónak"

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// ── Segédfüggvények ───────────────────────────────────────────────────────────

/** Haversine-formula: két GPS-koordináta közötti távolság kilométerben. */
function haversineKm(lat1, lon1, lat2, lon2) {
  const R     = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat  = toRad(lat2 - lat1);
  const dLon  = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Darabszámból egyszerű szöveges kategória. */
function toCategory(count) {
  if (count === 0) return 'senki';
  if (count < 5)   return 'kevesen';
  if (count < 20)  return 'páran';
  return 'sokan';
}

/** Hasonló + közeli bejegyzések megszámlálása. */
function countSimilarNearby(reports, lat, lon, headache, fatigue, radiusKm) {
  let count = 0;
  for (const r of reports) {
    if (
      haversineKm(lat, lon, r.latitude, r.longitude) <= radiusKm &&
      Math.abs(r.headache - headache) <= TOLERANCE &&
      Math.abs(r.fatigue  - fatigue)  <= TOLERANCE
    ) {
      count++;
    }
  }
  return count;
}

/** Inputvalidáció. */
function isValidPayload({ latitude, longitude, headache, fatigue }) {
  return (
    typeof latitude  === 'number' && isFinite(latitude)  && latitude  >= -90  && latitude  <= 90  &&
    typeof longitude === 'number' && isFinite(longitude) && longitude >= -180 && longitude <= 180 &&
    Number.isInteger(headache) && headache >= 0 && headache <= 10 &&
    Number.isInteger(fatigue)  && fatigue  >= 0 && fatigue  <= 10
  );
}

// ── API endpoint ──────────────────────────────────────────────────────────────
/**
 * POST /api/report
 * Body: { latitude, longitude, headache, fatigue }
 * Response: { count, category, radius_km, time_window_hours }
 */
app.post('/api/report', (req, res) => {
  const { latitude, longitude, headache, fatigue } = req.body ?? {};

  if (!isValidPayload({ latitude, longitude, headache, fatigue })) {
    return res.status(400).json({ error: 'Érvénytelen adatok.' });
  }

  // Elmentjük az új bejegyzést, visszakapjuk az összes mait
  const allRecent = insertReport({ latitude, longitude, headache, fatigue });

  // Az utolsó N óra bejegyzéseire szűkítünk
  const cutoff = new Date(Date.now() - TIME_WINDOW_HOURS * 3_600_000).toISOString();
  const recent = allRecent.filter(r => r.timestamp >= cutoff);

  // Keresés alap sugárral
  let count      = countSimilarNearby(recent, latitude, longitude, headache, fatigue, BASE_RADIUS_KM);
  let radiusUsed = BASE_RADIUS_KM;

  // Kiterjesztés, ha kevés az adat
  if (count < MIN_FOR_BASE) {
    count      = countSimilarNearby(recent, latitude, longitude, headache, fatigue, EXTENDED_RADIUS_KM);
    radiusUsed = EXTENDED_RADIUS_KM;
  }

  // A frissen beküldött saját bejegyzést levonjuk
  const othersCount = Math.max(0, count - 1);

  return res.json({
    count:             othersCount,
    category:          toCategory(othersCount),
    radius_km:         radiusUsed,
    time_window_hours: TIME_WINDOW_HOURS,
  });
});

// ── Indítás ───────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅  Fejfajas.hu backend fut: http://localhost:${PORT}`);
});
