// Load NYC taxi zones from zonas_ny.json and normalize into app-friendly objects.

const ZONES_URL = '/zonas_ny.json';
const NYC_FALLBACK_CENTER = [-73.9855, 40.758];

const BOROUGH_ORDER = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island', 'EWR'];

let cachedZones = null;
let pendingLoad = null;

const slugify = (name = '') => name
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

const seededRandom = (seed) => {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const flattenGeometryCoordinates = (geometry) => {
  if (!geometry || !geometry.type || !Array.isArray(geometry.coordinates)) return [];

  if (geometry.type === 'Polygon') {
    return geometry.coordinates.flat();
  }

  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.flat(2);
  }

  return [];
};

const computeCenter = (geometry) => {
  const coords = flattenGeometryCoordinates(geometry);
  if (!coords.length) return NYC_FALLBACK_CENTER;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  coords.forEach(([lng, lat]) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  });
  if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return NYC_FALLBACK_CENTER;
  return [(minLng + maxLng) / 2, (minLat + maxLat) / 2];
};

const parseRing = (ringText = '') => ringText
  .split(',')
  .map((pair) => {
    const cleanPair = pair.replace(/[()]/g, ' ').trim();
    const [lng, lat] = cleanPair.split(/\s+/).map(Number);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    return [lng, lat];
  })
  .filter(Boolean);

const extractParenGroups = (text = '') => {
  const groups = [];
  let depth = 0;
  let start = -1;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '(') {
      if (depth === 0) start = index + 1;
      depth += 1;
      continue;
    }

    if (char === ')') {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        groups.push(text.slice(start, index));
        start = -1;
      }
    }
  }

  return groups;
};

const extractRingTexts = (polygonBody = '') => {
  const groups = extractParenGroups(polygonBody);
  if (groups.length === 0) return [polygonBody];
  if (groups.length === 1 && groups[0].includes('(')) {
    return extractRingTexts(groups[0]);
  }

  return groups.flatMap((group) => (
    group.includes('(') ? extractRingTexts(group) : [group]
  ));
};

const parsePolygonBody = (polygonBody = '') => {
  const sourceRings = extractRingTexts(polygonBody);

  const rings = sourceRings
    .map(parseRing)
    .filter((ring) => ring.length >= 3);

  return rings.length > 0 ? rings : null;
};

const parseWktGeometry = (wkt = '') => {
  const text = String(wkt);
  const normalized = text.trim();
  const upper = normalized.toUpperCase();
  const firstParen = normalized.indexOf('(');
  const lastParen = normalized.lastIndexOf(')');

  if (firstParen === -1 || lastParen === -1 || lastParen <= firstParen) return null;

  const body = normalized.slice(firstParen + 1, lastParen);

  if (upper.startsWith('MULTIPOLYGON')) {
    const polygonTexts = extractParenGroups(body);
    const polygons = polygonTexts
      .map(parsePolygonBody)
      .filter(Boolean);

    if (polygons.length === 0) return null;
    if (polygons.length === 1) return { type: 'Polygon', coordinates: polygons[0] };
    return { type: 'MultiPolygon', coordinates: polygons };
  }

  if (upper.startsWith('POLYGON')) {
    const polygon = parsePolygonBody(body);
    if (!polygon) return null;
    return { type: 'Polygon', coordinates: polygon };
  }

  return null;
};

const demandFromSeed = (seed, area) => {
  const base = seededRandom(seed) * 100;
  const areaBoost = Number.isFinite(area) ? Math.min(1, Math.sqrt(area) * 10) : 0;
  const score = base * 0.8 + areaBoost * 20;
  return Math.round(clamp(score, 8, 98));
};

const trendFromSeed = (seed) => {
  const value = Math.round(seededRandom(seed + 42) * 30 - 15);
  return `${value >= 0 ? '+' : ''}${value}%`;
};

const normalizeZones = (raw) => {
  const zoneMap = raw?.Zone || {};
  const geometryMap = raw?.['Shape Geometry'] || {};
  const boroughMap = raw?.Borough || {};
  const locationMap = raw?.['Location ID'] || {};
  const areaMap = raw?.['Shape Area'] || {};

  return Object.keys(zoneMap)
    .map((idx) => {
      const name = zoneMap[idx];
      const locationId = Number(locationMap[idx]);
      const borough = boroughMap[idx] || 'Unknown';
      const geometry = parseWktGeometry(geometryMap[idx]);
      const center = computeCenter(geometry);
      const area = Number(areaMap[idx]);
      const seed = Number.isFinite(locationId) ? locationId : idx.length + String(name).length;
      const fallbackOuterRing = geometry?.type === 'Polygon'
        ? geometry.coordinates?.[0] || []
        : geometry?.coordinates?.[0]?.[0] || [];

      return {
        id: slugify(name),
        locationId: Number.isFinite(locationId) ? locationId : null,
        name,
        borough,
        demand: demandFromSeed(seed, area),
        trend: trendFromSeed(seed),
        center,
        geometry,
        polygon: fallbackOuterRing,
      };
    })
    .filter((zone) => zone.name && zone.geometry);
};

export async function loadZones() {
  if (cachedZones) return cachedZones;
  if (!pendingLoad) {
    pendingLoad = (async () => {
      const response = await fetch(ZONES_URL);
      if (!response.ok) throw new Error(`No se pudo cargar ${ZONES_URL}`);
      const text = await response.text();
      let data = JSON.parse(text);
      if (typeof data === 'string') data = JSON.parse(data);
      cachedZones = normalizeZones(data);
      return cachedZones;
    })();
  }
  return pendingLoad;
}

export function getBoroughs(zones = []) {
  const present = new Set(zones.map(z => z.borough));
  return BOROUGH_ORDER.filter(b => present.has(b));
}

/** Return fill colour for a demand score 0-100 */
export function demandColor(score) {
  if (score >= 82) return '#FF453A';
  if (score >= 62) return '#FF9F0A';
  if (score >= 42) return '#FFD60A';
  return '#30D158';
}

/** Human label + emoji for demand score */
export function demandLabel(score) {
  if (score >= 82) return { label: 'Presión latente alta', emoji: '🔥' };
  if (score >= 62) return { label: 'Presión latente media', emoji: '⚡' };
  if (score >= 42) return { label: 'Presión latente baja', emoji: '📊' };
  return { label: 'Presión latente mínima', emoji: '😴' };
}
