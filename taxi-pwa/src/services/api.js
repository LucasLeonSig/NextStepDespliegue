import axios from 'axios';
import { getJwtToken } from './authSession.js';

const isDev = import.meta.env.DEV;
const configuredApiBaseUrl = String(import.meta.env.VITE_API_GATEWAY_URL || '').trim();
let API_BASE_URL = '';
let apiConfigError = null;

if (!configuredApiBaseUrl) {
  apiConfigError = 'Falta la variable de entorno requerida: VITE_API_GATEWAY_URL';
} else {
  try {
    const parsedApiUrl = new URL(configuredApiBaseUrl);
    if (!isDev && parsedApiUrl.protocol !== 'https:') {
      apiConfigError = 'En producción, VITE_API_GATEWAY_URL debe usar HTTPS';
    } else {
      API_BASE_URL = parsedApiUrl.toString().replace(/\/$/, '');
    }
  } catch {
    apiConfigError = 'VITE_API_GATEWAY_URL no tiene un formato de URL válido';
  }
}

if (apiConfigError && isDev) {
  console.warn(`[api] ${apiConfigError}`);
}

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 10000,
});

const WS_OPEN_TIMEOUT_MS = 10000;
const WS_RECONNECT_BASE_MS = 1000;
const WS_RECONNECT_MAX_MS = 15000;
const WS_HEARTBEAT_INTERVAL_MS = 30000;

let wsSingleton = null;
let wsConnectPromise = null;
let wsReconnectTimer = null;
let wsReconnectAttempts = 0;
let wsHeartbeatTimer = null;
let wsLastActivityAt = 0;
let wsConnectRole = 'USUARIO';

const wsPendingRequests = new Map();
const wsMessageSubscribers = new Set();

apiClient.interceptors.request.use(async (config) => {
  const idToken = await getJwtToken();

  if (idToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${idToken}`;
  }

  return config;
});

function sanitizeTaxiId(value) {
  const normalized = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);

  if (!normalized) {
    throw new Error('taxiId inválido');
  }

  return normalized;
}

function sanitizeDriverId(value) {
  const normalized = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);

  if (!normalized) {
    throw new Error('driverId inválido');
  }

  return normalized;
}

function sanitizeTripId(value) {
  const normalized = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);

  if (!normalized) {
    throw new Error('tripId inválido');
  }

  return normalized;
}

function sanitizeFleetId(value) {
  const normalized = String(value ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);

  if (!normalized) {
    throw new Error('fleetId inválido');
  }

  return normalized;
}

function normalizeTripFleetId(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '-1' || raw === '0' || raw.toLowerCase() === 'null' || raw.toLowerCase() === 'undefined') {
    return 'GENERAL';
  }
  return sanitizeFleetId(raw);
}

function sanitizeDriverStatus(value) {
  const normalized = String(value || 'AVAILABLE').trim().toUpperCase();
  if (!/^[A-Z_]{3,24}$/.test(normalized)) {
    throw new Error('status inválido');
  }
  return normalized;
}

function assertApiConfigured() {
  if (apiConfigError) {
    throw new Error('La API no está configurada. Revisa VITE_API_GATEWAY_URL.');
  }
}

function sanitizeCoordinate(value, key) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw new Error(`${key} inválido`);
  }

  if (key === 'lat' && (numeric < -90 || numeric > 90)) {
    throw new Error('lat fuera de rango');
  }

  if (key === 'lng' && (numeric < -180 || numeric > 180)) {
    throw new Error('lng fuera de rango');
  }

  return numeric;
}

function sanitizeHeadersForDebug(headers) {
  if (!headers || typeof headers !== 'object') return headers;
  const normalized = { ...headers };
  if (normalized.Authorization) normalized.Authorization = '[REDACTED]';
  if (normalized.authorization) normalized.authorization = '[REDACTED]';
  return normalized;
}

function createMessageId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeWsRole(value) {
  const normalized = String(value || '').trim().toUpperCase();

  if (normalized === 'DRIVER' || normalized === 'FLEET' || normalized === 'USUARIO') {
    return normalized;
  }

  if (normalized === 'USUARIOS' || normalized === 'CLIENTE' || normalized === 'CLIENT' || normalized === 'CUSTOMER') {
    return 'USUARIO';
  }

  if (normalized === 'FLEET_OWNER') {
    return 'FLEET';
  }

  return 'USUARIO';
}

function setWsConnectRole(role) {
  wsConnectRole = normalizeWsRole(role);
}

function clearPendingRequest(messageId) {
  const pending = wsPendingRequests.get(messageId);
  if (!pending) return;

  if (pending.timeoutId != null) {
    window.clearTimeout(pending.timeoutId);
  }
  if (pending.signal && pending.onAbort) {
    pending.signal.removeEventListener('abort', pending.onAbort);
  }
  wsPendingRequests.delete(messageId);
}

function rejectAllPendingRequests(error) {
  for (const [messageId, pending] of wsPendingRequests.entries()) {
    clearPendingRequest(messageId);
    pending.reject(error);
  }
}

function getCorrelationIdFromMessage(parsed) {
  if (!parsed || typeof parsed !== 'object') return '';

  const body = typeof parsed.body === 'string'
    ? (() => {
        try {
          return JSON.parse(parsed.body);
        } catch {
          return null;
        }
      })()
    : parsed.body;

  const nestedData = parsed?.data && typeof parsed.data === 'object' ? parsed.data : null;

  return String(
    parsed?.correlationId
      || parsed?.messageId
      || parsed?.requestId
      || nestedData?.correlationId
      || nestedData?.messageId
      || nestedData?.requestId
      || body?.correlationId
      || body?.messageId
      || body?.requestId
      || '',
  ).trim();
}

function isLikelyWsResponse(parsed) {
  if (!parsed || typeof parsed !== 'object') return false;

  const type = String(parsed?.type || parsed?.event || parsed?.eventType || parsed?.action || '').trim().toUpperCase();
  if (type === 'TRIP_OFFER' || type === 'DRIVER_LOCATION' || type === 'SEARCHING' || type === 'TRIP_ACCEPTED') {
    return false;
  }

  if (Object.prototype.hasOwnProperty.call(parsed, 'statusCode')) return true;
  if (Object.prototype.hasOwnProperty.call(parsed, 'success')) return true;
  if (Object.prototype.hasOwnProperty.call(parsed, 'message')) return true;
  if (Object.prototype.hasOwnProperty.call(parsed, 'data')) return true;

  return false;
}

function stopWsHeartbeat() {
  if (!wsHeartbeatTimer) return;
  window.clearInterval(wsHeartbeatTimer);
  wsHeartbeatTimer = null;
}

function startWsHeartbeat() {
  stopWsHeartbeat();

  wsHeartbeatTimer = window.setInterval(() => {
    if (!wsSingleton || wsSingleton.readyState !== WebSocket.OPEN) return;

    const idleMs = Date.now() - wsLastActivityAt;
    if (idleMs < WS_HEARTBEAT_INTERVAL_MS) return;

    const pingAction = String(import.meta.env.VITE_WS_ACTION_PING || 'ping').trim().replace(/^\/+/, '') || 'ping';

    try {
      wsSingleton.send(JSON.stringify({
        action: pingAction,
        type: 'PING',
        ts: Date.now(),
      }));
      wsLastActivityAt = Date.now();
    } catch {
      // noop
    }
  }, WS_HEARTBEAT_INTERVAL_MS);
}

function scheduleWsReconnect() {
  if (wsReconnectTimer) return;

  wsReconnectAttempts += 1;
  const delay = Math.min(WS_RECONNECT_BASE_MS * 2 ** (wsReconnectAttempts - 1), WS_RECONNECT_MAX_MS);

  wsReconnectTimer = window.setTimeout(() => {
    wsReconnectTimer = null;
    connectWsSingleton().catch(() => {
      scheduleWsReconnect();
    });
  }, delay);
}

function notifyWsMessageSubscribers(parsedMessage) {
  if (!wsMessageSubscribers.size) return;

  for (const listener of wsMessageSubscribers) {
    try {
      listener(parsedMessage);
    } catch {
      // noop
    }
  }
}

function attachWsGlobalListeners(socket) {
  if (socket.__managedWsListenersAttached) return;
  socket.__managedWsListenersAttached = true;

  socket.addEventListener('open', () => {
    wsReconnectAttempts = 0;
    wsLastActivityAt = Date.now();
    startWsHeartbeat();
  });

  socket.addEventListener('message', (event) => {
    wsLastActivityAt = Date.now();

    let parsed = null;
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }

    notifyWsMessageSubscribers(parsed);

    const correlationId = getCorrelationIdFromMessage(parsed);
    if (!correlationId) {
      // Fallback para backends WS que no devuelven correlationId.
      if (!isLikelyWsResponse(parsed)) return;

      const pendingEntries = Array.from(wsPendingRequests.entries())
        .sort(([, a], [, b]) => (a.createdAt || 0) - (b.createdAt || 0));
      if (pendingEntries.length !== 1) return;

      const [fallbackId, pending] = pendingEntries[0];
      clearPendingRequest(fallbackId);
      pending.resolve(parsed?.data ?? parsed);
      return;
    }

    const pending = wsPendingRequests.get(correlationId);
    if (!pending) return;

    clearPendingRequest(correlationId);
    pending.resolve(parsed?.data ?? parsed);
  });

  socket.addEventListener('close', (event) => {
    stopWsHeartbeat();
    wsConnectPromise = null;
    if (wsSingleton === socket) {
      wsSingleton = null;
    }

    rejectAllPendingRequests(new Error(`WebSocket cerrado (${event.code}${event.reason ? `: ${event.reason}` : ''})`));
    scheduleWsReconnect();
  });

  socket.addEventListener('error', () => {
    // El evento close posterior gestiona reconexión y limpieza.
  });
}

function waitForWsOpen(socket, timeoutMs = WS_OPEN_TIMEOUT_MS) {
  if (socket.readyState === WebSocket.OPEN) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timeout al abrir WebSocket')); 
    }, timeoutMs);

    const onOpen = () => {
      cleanup();
      resolve();
    };

    const onClose = (event) => {
      cleanup();
      reject(new Error(`WebSocket cerrado antes de abrir (${event.code}${event.reason ? `: ${event.reason}` : ''})`));
    };

    const onError = () => {
      cleanup();
      reject(new Error('Error al abrir WebSocket'));
    };

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('error', onError);
    };

    socket.addEventListener('open', onOpen, { once: true });
    socket.addEventListener('close', onClose, { once: true });
    socket.addEventListener('error', onError, { once: true });
  });
}

async function connectWsSingleton() {
  const wsBaseUrl = String(import.meta.env.VITE_WS_API_URL || '').trim();
  if (!wsBaseUrl) {
    throw new Error('Falta VITE_WS_API_URL para invocar acciones WebSocket');
  }

  if (wsSingleton && wsSingleton.readyState === WebSocket.OPEN) {
    return wsSingleton;
  }

  if (wsConnectPromise) {
    return wsConnectPromise;
  }

  wsConnectPromise = (async () => {
    const token = await getJwtToken();
    if (!token) {
      throw new Error('No se pudo obtener JWT para WebSocket');
    }

    const socketUrl = new URL(wsBaseUrl);
    socketUrl.searchParams.set('token', token);
    socketUrl.searchParams.set('role', wsConnectRole || 'USUARIO');

    const socket = new WebSocket(socketUrl.toString());
    wsSingleton = socket;
    attachWsGlobalListeners(socket);
    await waitForWsOpen(socket, WS_OPEN_TIMEOUT_MS);
    return socket;
  })().catch((error) => {
    wsConnectPromise = null;
    if (wsSingleton && wsSingleton.readyState !== WebSocket.OPEN) {
      wsSingleton = null;
    }
    throw error;
  });

  try {
    const socket = await wsConnectPromise;
    wsConnectPromise = null;
    return socket;
  } catch (error) {
    wsConnectPromise = null;
    throw error;
  }
}

export async function warmupRealtimeSocket(role) {
  setWsConnectRole(role);
  return connectWsSingleton();
}

export function subscribeRealtimeMessages(listener) {
  if (typeof listener !== 'function') {
    throw new Error('listener inválido para subscribeRealtimeMessages');
  }

  wsMessageSubscribers.add(listener);
  return () => {
    wsMessageSubscribers.delete(listener);
  };
}

export async function sendWsAction({ action, payload = {} }) {
  const normalizedAction = String(action || '').trim().replace(/^\/+/, '');
  if (!normalizedAction) {
    throw new Error('Acción WebSocket inválida');
  }

  const socket = await connectWsSingleton();
  if (socket.readyState !== WebSocket.OPEN) {
    throw new Error('WebSocket no está abierto para enviar acciones');
  }

  const correlationId = createMessageId();
  socket.send(JSON.stringify({
    action: normalizedAction,
    correlationId,
    messageId: correlationId,
    ...payload,
  }));
  wsLastActivityAt = Date.now();

  return {
    sent: true,
    correlationId,
    action: normalizedAction,
  };
}

function normalizeAxiosError(error, fallbackMessage) {
  if (!axios.isAxiosError(error)) {
    if (isDev) {
      const details = {
        isAxiosError: false,
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      };
      console.error('[api-debug] non-axios error', details);
      return new Error(`${fallbackMessage} | ${JSON.stringify(details)}`);
    }
    return new Error(error instanceof Error && error.message ? error.message : fallbackMessage);
  }

  const status = error.response?.status;
  if (isDev) {
    const debugDetails = {
      isAxiosError: true,
      message: error.message,
      code: error.code,
      status,
      statusText: error.response?.statusText,
      method: error.config?.method,
      url: error.config?.url,
      baseURL: error.config?.baseURL,
      requestReadyState: error.request?.readyState,
      requestStatus: error.request?.status,
      requestResponseURL: error.request?.responseURL,
      requestResponseType: error.request?.responseType,
      configHeaders: sanitizeHeadersForDebug(error.config?.headers),
      responseHeaders: error.response?.headers,
      responseData: error.response?.data,
      stack: error.stack,
      serialized: typeof error.toJSON === 'function' ? error.toJSON() : null,
    };

    console.error('[api-debug] axios error', debugDetails);

    return new Error(`${fallbackMessage} | ${JSON.stringify(debugDetails)}`);
  }

  return new Error(fallbackMessage);
}

/**
 * GET /prediccion
 * Obtiene el heatmap de demanda para la posición del taxista.
 * @param {string} taxiId
 * @param {number} lat
 * @param {number} lng
 */
export const getPrediction = async (taxiId, lat, lng) => {
  assertApiConfigured();
  try {
    const response = await apiClient.get('/prediccion', {
      params: {
        taxi_id: sanitizeTaxiId(taxiId),
        lat: sanitizeCoordinate(lat, 'lat'),
        lng: sanitizeCoordinate(lng, 'lng'),
      },
    });
    return response.data;
  } catch (error) {
    throw normalizeAxiosError(error, 'No se pudo obtener la predicción');
  }
};

/**
 * POST /recogida
 * Registra una recogida de pasajeros.
 * @param {string} taxiId
 * @param {number} pasajeros
 * @param {number} lat
 * @param {number} lng
 */
export const postPickup = async (taxiId, pasajeros, lat, lng) => {
  assertApiConfigured();
  const parsedPassengers = Number(pasajeros);
  const safePassengers = Number.isInteger(parsedPassengers) && parsedPassengers >= 0 && parsedPassengers <= 8
    ? parsedPassengers
    : 0;

  const payload = {
    taxi_id: sanitizeTaxiId(taxiId),
    pasajeros: safePassengers,
    lat: sanitizeCoordinate(lat, 'lat'),
    lng: sanitizeCoordinate(lng, 'lng'),
    timestamp: new Date().toISOString(),
  };

  try {
    const response = await apiClient.post('/recogida', payload);
    return response.data;
  } catch (error) {
    throw normalizeAxiosError(error, 'No se pudo registrar la recogida');
  }
};

function normalizeNearbyDrivers(data) {
  const rawList = data?.nearbyDrivers || data?.drivers || data?.taxis || [];
  if (!Array.isArray(rawList)) return [];

  return rawList.map((driver, index) => ({
    id: String(driver?.id || driver?.taxi_id || driver?.taxiId || `driver-${index + 1}`),
    name: String(driver?.name || driver?.driver_name || driver?.alias || 'Conductor cercano'),
    etaMin: Number(driver?.eta_min || driver?.eta || driver?.minutes || 0),
    distanceMeters: Number(driver?.distance_m || driver?.distance || driver?.meters || 0),
    rating: Number(driver?.rating || 0),
    vehicle: String(driver?.vehicle || driver?.car || 'Taxi'),
  }));
}

/**
 * POST endpoint cliente para pedir taxi
 * Preparado para respuesta con taxistas cercanos.
 */
export const requestTaxi = async ({ fleetId, lat, lng, pickup, destination, signal }) => {
  const rawTaxiAction = String(
    import.meta.env.VITE_WS_ACTION_REQUEST_TAXI
    || import.meta.env.VITE_CLIENT_REQUEST_TAXI_PATH
    || 'cliente/solicitar-taxi',
  ).trim();
  const action = rawTaxiAction.replace(/^\/+/, '') || 'cliente/solicitar-taxi';
  const pickupCoords = {
    lat: sanitizeCoordinate(pickup?.lat ?? lat, 'lat'),
    lng: sanitizeCoordinate(pickup?.lng ?? lng, 'lng'),
  };
  const destinationCoords = {
    lat: sanitizeCoordinate(destination?.lat ?? pickupCoords.lat, 'lat'),
    lng: sanitizeCoordinate(destination?.lng ?? pickupCoords.lng, 'lng'),
  };

  const payload = {
    fleetId: normalizeTripFleetId(fleetId),
    pickup: {
      lat: pickupCoords.lat,
      lng: pickupCoords.lng,
    },
    destination: {
      lat: destinationCoords.lat,
      lng: destinationCoords.lng,
    },
  };

  try {
    const data = await invokeWsAction({ action, payload, timeoutMs: 60000, signal }) || {};

    return {
      requestId: String(data.requestId || data.request_id || ''),
      etaMin: Number(data.eta_min || data.eta || 0),
      nearbyDrivers: normalizeNearbyDrivers(data),
      raw: data,
    };
  } catch (error) {
    if (axios.isAxiosError(error) && error.code === 'ERR_CANCELED') {
      throw error;
    }
    throw normalizeAxiosError(error, 'No se pudo solicitar taxi');
  }
};

/**
 * POST de ubicación de conductor cada 30s (AWS IoT bridge)
 * Payload requerido: { lat, lng, driverId, fleetId, status }
 */
export const publishDriverLocation = async ({ lat, lng, driverId, fleetId, status, signal }) => {
  assertApiConfigured();

  const endpoint = String(import.meta.env.VITE_DRIVER_LOCATION_PATH || '/taxis/ubicacion').trim();
  const topic = String(import.meta.env.VITE_AWSIOT_LOCATION_TOPIC || 'taxis/ubicacion').trim();

  const payload = {
    lat: sanitizeCoordinate(lat, 'lat'),
    lng: sanitizeCoordinate(lng, 'lng'),
    driverId: sanitizeTaxiId(driverId),
    fleetId: sanitizeFleetId(fleetId),
    status: sanitizeDriverStatus(status),
    topic,
    timestamp: new Date().toISOString(),
  };

  try {
    const response = await apiClient.post(endpoint, payload, { signal });
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.code === 'ERR_CANCELED') {
      throw error;
    }
    throw normalizeAxiosError(error, 'No se pudo publicar la ubicación del conductor');
  }
};

/**
 * Respuesta de oferta de viaje de conductor por WebSocket.
 * Nota: en WebSocket, `action` se reserva para el route key.
 * La decisión de negocio se envía como `decision` / `actionType`.
 */
export const respondToTripOffer = async ({ tripId, driverId, action, signal }) => {
  const wsAction = String(
    import.meta.env.VITE_WS_ACTION_DRIVER_TRIP_RESPONSE
    || import.meta.env.VITE_WS_ACTION_DRIVER_ACCEPT_OFFER
    || 'drivers/aceptar-oferta',
  ).trim().replace(/^\/+/, '');
  const normalizedAction = String(action || '').trim().toUpperCase();

  if (normalizedAction !== 'ACCEPT' && normalizedAction !== 'REJECT') {
    throw new Error('action inválida (usa ACCEPT o REJECT)');
  }

  const payload = {
    tripId: sanitizeTripId(tripId),
    driverId: sanitizeDriverId(driverId),
    decision: normalizedAction,
    actionType: normalizedAction,
  };

  try {
    return await invokeWsAction({
      action: wsAction,
      payload,
      timeoutMs: 30000,
      signal,
    });
  } catch (error) {
    if (axios.isAxiosError(error) && error.code === 'ERR_CANCELED') {
      throw error;
    }
    throw normalizeAxiosError(error, 'No se pudo procesar la oferta de viaje por WebSocket');
  }
};

/**
 * Invoca una acción sobre WebSocket API (request/response best-effort)
 * Espera primer mensaje JSON y resuelve con `data` o payload completo.
 */
export const invokeWsAction = async ({ action, payload = {}, timeoutMs = 10000, signal }) => {
  const normalizedAction = String(action || '').trim().replace(/^\/+/, '');
  if (!normalizedAction) {
    throw new Error('Acción WebSocket inválida');
  }

  const socket = await connectWsSingleton();
  if (socket.readyState !== WebSocket.OPEN) {
    throw new Error('WebSocket no está abierto para enviar acciones');
  }

  const correlationId = createMessageId();

  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      clearPendingRequest(correlationId);
      reject(new Error(`Timeout WebSocket action=${normalizedAction}`));
    }, timeoutMs);

    const onAbort = () => {
      clearPendingRequest(correlationId);
      reject(new axios.CanceledError(`WebSocket action cancelada: ${normalizedAction}`));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    wsPendingRequests.set(correlationId, {
      resolve,
      reject,
      timeoutId,
      signal,
      onAbort,
      action: normalizedAction,
      createdAt: Date.now(),
    });

    try {
      socket.send(JSON.stringify({
        action: normalizedAction,
        correlationId,
        messageId: correlationId,
        ...payload,
      }));
      wsLastActivityAt = Date.now();
    } catch (error) {
      clearPendingRequest(correlationId);
      reject(error instanceof Error ? error : new Error('No se pudo enviar mensaje WebSocket'));
    }
  });
};

export default apiClient;
