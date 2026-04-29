import locTradCsvRaw from './loc_trad.csv?raw';

function parseCsvCell(value) {
  return String(value ?? '').trim().replace(/^"|"$/g, '');
}

function buildLocationIdMap(csvRaw = '') {
  const map = {};
  const lines = String(csvRaw || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return map;

  const header = lines[0].split(',').map(parseCsvCell);
  const incomingIdxByName = header.findIndex((name) => name.toLowerCase() === 'location_id');
  const originalIdxByName = header.findIndex((name) => name.toLowerCase() === 'location_id_original');

  // Estructura esperada por el usuario:
  // col 0 = índice, col 1 = location_id (entrante), col 2 = location_id_original (mapa)
  const incomingIdx = incomingIdxByName >= 0 ? incomingIdxByName : 1;
  const originalIdx = originalIdxByName >= 0 ? originalIdxByName : 2;

  for (let i = 1; i < lines.length; i += 1) {
    const parts = lines[i].split(',').map(parseCsvCell);
    if (parts.length <= Math.max(incomingIdx, originalIdx)) continue;

    const locationIdIncoming = Number.parseInt(parts[incomingIdx], 10);
    const locationIdOriginal = Number.parseInt(parts[originalIdx], 10);

    if (!Number.isInteger(locationIdIncoming) || !Number.isInteger(locationIdOriginal)) continue;

    map[String(locationIdIncoming)] = locationIdOriginal;
  }

  return map;
}

export const LOCATION_ID_TO_ORIGINAL = buildLocationIdMap(locTradCsvRaw);

export const ORIGINAL_LOCATION_IDS = Object.values(LOCATION_ID_TO_ORIGINAL)
  .filter(Number.isInteger)
  .sort((a, b) => a - b);

export const ORIGINAL_LOCATION_IDS_SET = new Set(ORIGINAL_LOCATION_IDS);

export const MAX_ORIGINAL_LOCATION_ID = ORIGINAL_LOCATION_IDS.length > 0
  ? ORIGINAL_LOCATION_IDS[ORIGINAL_LOCATION_IDS.length - 1]
  : 0;

export function translateIncomingLocationId(locationId) {
  const normalized = Number.parseInt(String(locationId), 10);
  if (!Number.isInteger(normalized)) return null;

  const translated = LOCATION_ID_TO_ORIGINAL[String(normalized)];
  if (!Number.isInteger(translated)) return null;

  return translated;
}
