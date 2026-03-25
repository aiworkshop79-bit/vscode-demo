'use strict';

const { getStore } = require('@netlify/blobs');

// ── Konfiguráció ──────────────────────────────────────────────────────────────
const TIME_WINDOW_HOURS  = 3;
const BASE_RADIUS_KM     = 30;
const EXTENDED_RADIUS_KM = 60;
const MIN_FOR_BASE       = 5;
const TOLERANCE          = 2;
const RETENTION_HOURS    = 24;

// ── Segédfüggvények ───────────────────────────────────────────────────────────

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

function toCategory(count) {
  if (count === 0) return 'senki';
  if (count < 5)   return 'kevesen';
  if (count < 20)  return 'páran';
  return 'sokan';
}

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

function isValidPayload({ latitude, longitude, headache, fatigue }) {
  return (
    typeof latitude  === 'number' && isFinite(latitude)  && latitude  >= -90  && latitude  <= 90  &&
    typeof longitude === 'number' && isFinite(longitude) && longitude >= -180 && longitude <= 180 &&
    Number.isInteger(headache) && headache >= 0 && headache <= 10 &&
    Number.isInteger(fatigue)  && fatigue  >= 0 && fatigue  <= 10
  );
}

// ── Netlify Function handler ──────────────────────────────────────────────────
exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: { ...headers, 'Access-Control-Allow-Headers': 'Content-Type' } };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Csak POST kérés engedélyezett.' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body ?? '{}');
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Érvénytelen JSON.' }) };
  }

  const { latitude, longitude, headache, fatigue } = body;

  if (!isValidPayload({ latitude, longitude, headache, fatigue })) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Érvénytelen adatok.' }) };
  }

  // ── Adatok betöltése Netlify Blobs-ból ────────────────────────────────────
  let data = { reports: [] };
  let store = null;
  try {
    store = getStore('reports');
    const raw = await store.get('all', { type: 'json' });
    if (raw) data = raw;
  } catch (err) {
    console.error('Blobs betöltési hiba:', err.message);
    // Folytatjuk üres adatokkal – az aktuális beküldés még feldolgozásra kerül
  }

  // ── Új bejegyzés + régi törlése ───────────────────────────────────────────
  const cutoff = new Date(Date.now() - RETENTION_HOURS * 3_600_000).toISOString();

  data.reports.push({
    timestamp: new Date().toISOString(),
    latitude,
    longitude,
    headache,
    fatigue,
  });

  data.reports = data.reports.filter(r => r.timestamp >= cutoff);

  if (store) {
    try {
      await store.set('all', JSON.stringify(data));
    } catch (err) {
      console.error('Blobs mentési hiba:', err.message);
    }
  }

  // ── Számítás ──────────────────────────────────────────────────────────────
  const windowCutoff = new Date(Date.now() - TIME_WINDOW_HOURS * 3_600_000).toISOString();
  const recent = data.reports.filter(r => r.timestamp >= windowCutoff);

  let count      = countSimilarNearby(recent, latitude, longitude, headache, fatigue, BASE_RADIUS_KM);
  let radiusUsed = BASE_RADIUS_KM;

  if (count < MIN_FOR_BASE) {
    count      = countSimilarNearby(recent, latitude, longitude, headache, fatigue, EXTENDED_RADIUS_KM);
    radiusUsed = EXTENDED_RADIUS_KM;
  }

  const othersCount = Math.max(0, count - 1);

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({
      count:             othersCount,
      category:          toCategory(othersCount),
      radius_km:         radiusUsed,
      time_window_hours: TIME_WINDOW_HOURS,
    }),
  };
};
