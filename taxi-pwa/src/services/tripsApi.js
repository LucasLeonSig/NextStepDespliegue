import { invokeWsAction } from './api.js';

function sanitizeCoordinate(value, key) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) throw new Error(`${key} inválido`);
  if (key === 'lat' && (numeric < -90 || numeric > 90)) throw new Error('lat fuera de rango');
  if (key === 'lng' && (numeric < -180 || numeric > 180)) throw new Error('lng fuera de rango');
  return numeric;
}

function normalizeTripResponse(data) {
  return {
    tripId: String(data?.tripId || data?.trip_id || ''),
    status: String(data?.status || '').toUpperCase() || 'SEARCHING',
    raw: data || {},
  };
}

export async function requestTripApi({ pickupCoords, destinationCoords, fleetId }) {
  const action = String(import.meta.env.VITE_WS_ACTION_REQUEST_TRIP || 'requestTrip').trim();
  const payload = {
    pickup: {
      lat: sanitizeCoordinate(pickupCoords?.lat, 'lat'),
      lng: sanitizeCoordinate(pickupCoords?.lng, 'lng'),
    },
    destination: {
      lat: sanitizeCoordinate(destinationCoords?.lat, 'lat'),
      lng: sanitizeCoordinate(destinationCoords?.lng, 'lng'),
    },
    fleetId: String(fleetId || 'GLOBAL').trim(),
    timestamp: new Date().toISOString(),
  };

  const data = await invokeWsAction({ action, payload, timeoutMs: 15000 });
  return normalizeTripResponse(data);
}

export async function postDriverLocationApi({ lat, lng, tripId }) {
  const action = String(import.meta.env.VITE_WS_ACTION_DRIVER_LOCATION || 'postDriverLocation').trim();
  const payload = {
    lat: sanitizeCoordinate(lat, 'lat'),
    lng: sanitizeCoordinate(lng, 'lng'),
    tripId: String(tripId || '').trim() || null,
    timestamp: new Date().toISOString(),
  };

  return invokeWsAction({ action, payload, timeoutMs: 10000 });
}
