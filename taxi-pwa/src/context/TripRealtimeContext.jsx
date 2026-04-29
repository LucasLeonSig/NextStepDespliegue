import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useUser } from './UserContext.jsx';
import { getJwtToken } from '../services/authSession.js';

const TripRealtimeContext = createContext(null);
const BASE_RECONNECT_DELAY_MS = 1500;
const MAX_RECONNECT_DELAY_MS = 20000;
const isDev = import.meta.env.DEV;

function toDebugError(error, extra = {}) {
  if (!error) return { message: 'Unknown error', ...extra };

  const debugError = {
    name: error?.name,
    message: error?.message,
    stack: error?.stack,
    code: error?.code,
    status: error?.status || error?.response?.status,
    responseData: error?.response?.data,
    ...extra,
  };

  return debugError;
}

function normalizeWsRole(value) {
  const normalized = String(value || '').trim().toUpperCase();

  if (normalized === 'DRIVER' || normalized === 'FLEET' || normalized === 'USUARIO') {
    return normalized;
  }

  if (normalized === 'FLEET_OWNER') {
    return 'FLEET';
  }

  if (normalized === 'CLIENTE' || normalized === 'CLIENT' || normalized === 'USUARIOS' || normalized === 'CUSTOMER') {
    return 'USUARIO';
  }

  return 'USUARIO';
}

function isClientRole(role) {
  const normalized = normalizeWsRole(role);
  return normalized === 'USUARIO';
}

function buildWsUrl(rawBaseUrl, token, role = 'USUARIO') {
  const wsUrl = new URL(rawBaseUrl);
  wsUrl.searchParams.set('token', token);
  wsUrl.searchParams.set('role', normalizeWsRole(role));
  return wsUrl.toString();
}

function normalizeIncomingEvent(raw) {
  const type = String(raw?.type || raw?.event || '').trim().toUpperCase();
  return { type, data: raw || {} };
}

function parseEtaMinutes(value) {
  if (Number.isFinite(Number(value))) {
    const asNumber = Number(value);
    return asNumber > 0 ? asNumber : null;
  }

  const text = String(value || '').trim();
  const match = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return null;

  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function createMessageId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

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

function createCanceledError(message = 'Solicitud cancelada') {
  const error = new Error(message);
  error.name = 'CanceledError';
  error.code = 'ERR_CANCELED';
  return error;
}

function waitForSocketOpen(socket, timeoutMs = 10000) {
  if (!socket) {
    return Promise.reject(new Error('Socket no disponible'));
  }

  if (socket.readyState === WebSocket.OPEN) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timeout esperando WebSocket OPEN'));
    }, timeoutMs);

    const onOpen = () => {
      cleanup();
      resolve();
    };

    const onClose = (event) => {
      cleanup();
      reject(new Error(`WebSocket cerrado antes de enviar (${event?.code || 'n/a'})`));
    };

    const onError = () => {
      cleanup();
      reject(new Error('Error de WebSocket antes de enviar solicitud'));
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

function parseBody(payload) {
  if (typeof payload?.body === 'string') {
    try {
      return JSON.parse(payload.body);
    } catch {
      return null;
    }
  }
  if (payload?.body && typeof payload.body === 'object') {
    return payload.body;
  }
  return null;
}

function getCorrelationIdFromMessage(payload) {
  const body = parseBody(payload);
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : null;

  return String(
    payload?.correlationId
      || payload?.messageId
      || payload?.requestId
      || data?.correlationId
      || data?.messageId
      || data?.requestId
      || body?.correlationId
      || body?.messageId
      || body?.requestId
      || '',
  ).trim();
}

function isRealtimeEventPayload(payload) {
  const body = parseBody(payload);
  const type = String(
    payload?.type
      || payload?.event
      || payload?.eventType
      || payload?.action
      || payload?.data?.type
      || payload?.data?.event
      || payload?.data?.eventType
      || payload?.data?.action
      || body?.type
      || body?.event
      || body?.eventType
      || body?.action
      || '',
  ).trim().toUpperCase();

  return type === 'SEARCHING'
    || type === 'TRIP_ACCEPTED'
    || type === 'DRIVER_ACCEPTED'
    || type === 'DRIVER_LOCATION'
    || type === 'TRIP_COMPLETED'
    || type === 'TRIP_OFFER';
}

const INITIAL_TRIP_STATE = {
  phase: 'IDLE',
  activeTripId: null,
  assignedDriver: null,
  etaMinutes: null,
  driverLocation: null,
  finalFare: null,
};

function parseDriverLocation(data) {
  const lat = Number(data?.lat ?? data?.location?.lat);
  const lng = Number(data?.lng ?? data?.location?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, updatedAt: Date.now() };
}

export function TripRealtimeProvider({ children }) {
  const { user } = useUser();
  const socketRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const manualCloseRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const connectingRef = useRef(false);
  const pendingRequestsRef = useRef(new Map());

  const [connection, setConnection] = useState({
    connected: false,
    reconnecting: false,
    attempts: 0,
    lastMessageAt: null,
    error: null,
    errorDetails: null,
  });

  const [trip, setTrip] = useState({
    ...INITIAL_TRIP_STATE,
  });

  const [requestTripState, setRequestTripState] = useState({ loading: false, error: null, errorDetails: null });

  const wsUrlBase = String(import.meta.env.VITE_WS_API_URL || 'wss://iaog1iiygi.execute-api.us-east-1.amazonaws.com/dev/').trim();
  const userRole = String(user?.customRole || user?.role || '').trim();
  const isClientSession = isClientRole(userRole);

  const clearPendingRequest = useCallback((messageId) => {
    const pending = pendingRequestsRef.current.get(messageId);
    if (!pending) return;

    if (pending.timeoutId != null) {
      window.clearTimeout(pending.timeoutId);
    }

    if (pending.signal && pending.onAbort) {
      pending.signal.removeEventListener('abort', pending.onAbort);
    }

    pendingRequestsRef.current.delete(messageId);
  }, []);

  const rejectAllPendingRequests = useCallback((error) => {
    for (const [messageId, pending] of pendingRequestsRef.current.entries()) {
      clearPendingRequest(messageId);
      pending.reject(error);
    }
  }, [clearPendingRequest]);

  const cleanupSocket = useCallback(() => {
    connectingRef.current = false;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    if (socketRef.current) {
      try {
        socketRef.current.close(1000, 'Closing socket');
      } catch {
        // noop
      }
      socketRef.current = null;
    }

    rejectAllPendingRequests(new Error('Socket limpiado'));
  }, [rejectAllPendingRequests]);

  const handleIncoming = useCallback((payload) => {
    const { type, data } = normalizeIncomingEvent(payload);

    if (!type) return;

    setConnection((prev) => ({
      ...prev,
      lastMessageAt: Date.now(),
      error: null,
    }));

    if (type === 'SEARCHING') {
      setTrip((prev) => ({
        ...prev,
        phase: 'SEARCHING',
        activeTripId: String(data?.tripId || data?.trip_id || prev.activeTripId || ''),
        finalFare: null,
      }));
      return;
    }

    if (type === 'TRIP_ACCEPTED' || type === 'DRIVER_ACCEPTED') {
      const driver = data?.driver || data?.assignedDriver || null;
      const driverId = String(data?.driverId || data?.driver_id || '').trim();
      const eta = parseEtaMinutes(data?.eta ?? data?.etaMinutes ?? data?.eta_min);
      const location = parseDriverLocation(data);
      const normalizedDriver = driver
        ? {
            name: String(driver?.name || 'Conductor asignado'),
            rating: Number(driver?.rating || 0),
            photo: String(driver?.photo || ''),
            car: String(driver?.car || driver?.vehicle || ''),
            plate: String(driver?.plate || ''),
            totalTrips: Number(driver?.totalTrips || 0),
          }
        : (driverId
          ? {
              id: driverId,
              name: `Conductor ${driverId}`,
              rating: 0,
              photo: '',
              car: '',
              plate: '',
              totalTrips: 0,
            }
          : null);
      setTrip((prev) => ({
        ...prev,
        phase: 'TRIP_ACCEPTED',
        assignedDriver: normalizedDriver,
        etaMinutes: eta,
        activeTripId: String(data?.tripId || data?.trip_id || prev.activeTripId || ''),
        driverLocation: location || prev.driverLocation,
      }));
      return;
    }

    if (type === 'DRIVER_LOCATION') {
      const location = parseDriverLocation(data);
      if (!location) return;

      setTrip((prev) => ({
        ...prev,
        phase: prev.phase === 'IDLE' || prev.phase === 'SEARCHING' ? 'TRACKING' : prev.phase,
        activeTripId: String(data?.tripId || data?.trip_id || prev.activeTripId || ''),
        driverLocation: location,
      }));
      return;
    }

    if (type === 'TRIP_COMPLETED') {
      const fare = Number(data?.fare || data?.finalFare || data?.total || 0);
      setTrip((prev) => ({
        ...prev,
        phase: 'TRIP_COMPLETED',
        finalFare: Number.isFinite(fare) ? fare : null,
        etaMinutes: null,
      }));
    }
  }, []);

  const connect = useCallback(async () => {
    if (!user || !wsUrlBase || !isClientSession) return;

    const existingSocket = socketRef.current;
    if (existingSocket && (existingSocket.readyState === WebSocket.OPEN || existingSocket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (connectingRef.current) {
      return;
    }

    connectingRef.current = true;

    const token = await getJwtToken();
    if (!token) {
      const details = toDebugError(new Error('No se pudo obtener JWT para WebSocket.'), { phase: 'connect_precheck' });
      if (isDev) {
        console.error('[trip-ws-debug] missing JWT', details);
      }
      setConnection((prev) => ({ ...prev, error: details.message, errorDetails: details }));
      connectingRef.current = false;
      return;
    }

    cleanupSocket();
    manualCloseRef.current = false;

    const socket = new WebSocket(buildWsUrl(wsUrlBase, token, userRole));
    socketRef.current = socket;

    socket.onopen = () => {
      connectingRef.current = false;
      reconnectAttemptsRef.current = 0;
      setConnection({
        connected: true,
        reconnecting: false,
        attempts: 0,
        lastMessageAt: Date.now(),
        error: null,
        errorDetails: null,
      });
    };

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);

        const correlationId = getCorrelationIdFromMessage(payload);
        if (correlationId) {
          const pending = pendingRequestsRef.current.get(correlationId);
          if (pending) {
            clearPendingRequest(correlationId);
            pending.resolve(payload?.data ?? parseBody(payload) ?? payload);
          }
        } else if (!isRealtimeEventPayload(payload)) {
          const entries = Array.from(pendingRequestsRef.current.entries())
            .sort(([, a], [, b]) => (a.createdAt || 0) - (b.createdAt || 0));

          if (entries.length === 1) {
            const [fallbackId, pending] = entries[0];
            clearPendingRequest(fallbackId);
            pending.resolve(payload?.data ?? parseBody(payload) ?? payload);
          }
        }

        handleIncoming(payload);
      } catch (parseError) {
        if (isDev) {
          console.error('[trip-ws-debug] malformed message', toDebugError(parseError, { raw: event?.data }));
        }
      }
    };

    socket.onerror = (event) => {
      connectingRef.current = false;
      const details = toDebugError(new Error('Error de conexión WebSocket.'), {
        phase: 'socket_onerror',
        eventType: event?.type,
        readyState: socket.readyState,
        wsBaseUrl: wsUrlBase,
      });

      if (isDev) {
        console.error('[trip-ws-debug] onerror', details);
      }

      setConnection((prev) => ({
        ...prev,
        connected: false,
        error: details.message,
        errorDetails: details,
      }));
    };

    socket.onclose = (event) => {
      connectingRef.current = false;
      const shouldReconnect = !manualCloseRef.current && Boolean(user);
      const closeDetails = {
        phase: 'socket_onclose',
        code: event?.code,
        reason: event?.reason,
        wasClean: event?.wasClean,
      };

      if (isDev) {
        console.warn('[trip-ws-debug] onclose', closeDetails);
      }

      rejectAllPendingRequests(new Error(`WebSocket cerrado (${event?.code || 'n/a'})`));

      setConnection((prev) => ({ ...prev, connected: false, errorDetails: prev.errorDetails || closeDetails }));

      if (!shouldReconnect) return;

      const attempt = reconnectAttemptsRef.current + 1;
      reconnectAttemptsRef.current = attempt;
      const delay = Math.min(BASE_RECONNECT_DELAY_MS * 2 ** (attempt - 1), MAX_RECONNECT_DELAY_MS);

      setConnection((prev) => ({
        ...prev,
        reconnecting: true,
        attempts: attempt,
      }));

      reconnectTimerRef.current = window.setTimeout(() => {
        connect();
      }, delay);
    };
  }, [cleanupSocket, clearPendingRequest, handleIncoming, isClientSession, rejectAllPendingRequests, user, userRole, wsUrlBase]);

  const disconnect = useCallback(() => {
    manualCloseRef.current = true;
    connectingRef.current = false;
    cleanupSocket();
    setConnection((prev) => ({
      ...prev,
      connected: false,
      reconnecting: false,
      attempts: 0,
    }));
  }, [cleanupSocket]);

  useEffect(() => {
    if (!user || !isClientSession) {
      disconnect();
      return;
    }

    connect();

    return () => {
      disconnect();
    };
  }, [connect, disconnect, isClientSession, user?.sub]);

  const requestTrip = useCallback(async (pickupCoords, destinationCoords, fleetId, options = {}) => {
    if (!isClientSession) {
      throw new Error('Solo usuarios cliente pueden solicitar viaje desde este canal.');
    }

    setRequestTripState({ loading: true, error: null, errorDetails: null });

    try {
      await connect();

      let socket = socketRef.current;
      if (!socket) {
        throw new Error('WebSocket de usuario no está disponible');
      }

      if (socket.readyState !== WebSocket.OPEN) {
        await waitForSocketOpen(socket, 10000);
        socket = socketRef.current;
      }

      if (!socket || socket.readyState !== WebSocket.OPEN) {
        throw new Error('WebSocket de usuario no está en estado OPEN');
      }

      const action = String(
        import.meta.env.VITE_WS_ACTION_REQUEST_TAXI
        || import.meta.env.VITE_CLIENT_REQUEST_TAXI_PATH
        || 'cliente/solicitar-taxi',
      ).trim().replace(/^\/+/, '') || 'cliente/solicitar-taxi';
      const correlationId = createMessageId();
      const pickupLat = sanitizeCoordinate(pickupCoords?.lat, 'lat');
      const pickupLng = sanitizeCoordinate(pickupCoords?.lng, 'lng');
      const destinationLat = sanitizeCoordinate(destinationCoords?.lat, 'lat');
      const destinationLng = sanitizeCoordinate(destinationCoords?.lng, 'lng');

      const payload = {
        action,
        correlationId,
        messageId: correlationId,
        pickup: {
          lat: pickupLat,
          lng: pickupLng,
        },
        destination: {
          lat: destinationLat,
          lng: destinationLng,
        },
        fleetId: String(fleetId || 'GLOBAL').trim(),
      };

      const responseData = await new Promise((resolve, reject) => {
        const timeoutId = window.setTimeout(() => {
          clearPendingRequest(correlationId);
          reject(new Error('Timeout solicitando viaje por WebSocket'));
        }, 60000);

        const signal = options?.signal;
        const onAbort = () => {
          clearPendingRequest(correlationId);
          reject(createCanceledError('Solicitud cancelada por el usuario'));
        };

        if (signal) {
          if (signal.aborted) {
            onAbort();
            return;
          }
          signal.addEventListener('abort', onAbort, { once: true });
        }

        pendingRequestsRef.current.set(correlationId, {
          resolve,
          reject,
          timeoutId,
          createdAt: Date.now(),
          signal,
          onAbort,
        });

        try {
          socket.send(JSON.stringify(payload));
        } catch (sendError) {
          clearPendingRequest(correlationId);
          reject(sendError);
        }
      });

      const tripResponse = normalizeTripResponse(responseData);

      setTrip((prev) => ({
        ...prev,
        phase: 'SEARCHING',
        activeTripId: tripResponse.tripId || prev.activeTripId,
        finalFare: null,
      }));

      setRequestTripState({ loading: false, error: null, errorDetails: null });
      return tripResponse;
    } catch (error) {
      const details = toDebugError(error, {
        phase: 'requestTrip',
        pickupCoords,
        destinationCoords,
        fleetId,
      });

      if (isDev) {
        console.error('[trip-request-debug] requestTrip failed', details);
      }

      setRequestTripState({
        loading: false,
        error: details.message || 'No se pudo solicitar el viaje.',
        errorDetails: details,
      });
      throw error;
    }
  }, [clearPendingRequest, connect, isClientSession]);

  const clearTripState = useCallback(() => {
    setTrip({ ...INITIAL_TRIP_STATE });
  }, []);

  const value = useMemo(
    () => ({
      connection,
      trip,
      requestTrip,
      clearTripState,
      requestTripState,
      connect,
      disconnect,
    }),
    [connection, trip, requestTrip, clearTripState, requestTripState, connect, disconnect],
  );

  return <TripRealtimeContext.Provider value={value}>{children}</TripRealtimeContext.Provider>;
}

export function useTripRealtime() {
  const context = useContext(TripRealtimeContext);
  if (!context) {
    throw new Error('useTripRealtime debe usarse dentro de TripRealtimeProvider');
  }
  return context;
}
