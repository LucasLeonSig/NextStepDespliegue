import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, LogOut, Map } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import MapView from './MapView.jsx';
import StatsView from './StatsView.jsx';
import PickupModal from './PickupModal.jsx';
import useGeolocation from '../hooks/useGeolocation.js';
import { getJwtToken } from '../services/authSession.js';
import { useTripRealtime } from '../context/TripRealtimeContext.jsx';
import {
  ORIGINAL_LOCATION_IDS,
} from '../data/locationIdTranslation.js';

const DRIVER_DEMO_POSITION = { lat: 40.7580, lng: -73.9855 };

function buildTaxiId(user) {
  const byFleet = String(user?.fleetId || '').trim();
  const byEmail = String(user?.name || '')
    .split('@')[0]
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();

  if (byFleet && byFleet !== '-1' && byFleet !== '0') {
    return `TX-${byFleet}`;
  }

  if (byEmail) {
    return `TX-${byEmail.slice(0, 6)}`;
  }

  return 'TX-DEMO';
}

function sanitizeWsParam(value, fieldName, maxLength = 64) {
  const normalized = String(value ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLength);

  if (!normalized) {
    throw new Error(`${fieldName} inválido`);
  }

  return normalized;
}

function sanitizeCoordinate(value, fieldName) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw new Error(`${fieldName} inválido`);
  }

  if (fieldName === 'lat' && (numeric < -90 || numeric > 90)) {
    throw new Error('lat fuera de rango');
  }

  if (fieldName === 'lng' && (numeric < -180 || numeric > 180)) {
    throw new Error('lng fuera de rango');
  }

  return numeric;
}

function hasValidCoords(point) {
  return Number.isFinite(Number(point?.lat)) && Number.isFinite(Number(point?.lng));
}

function createMessageId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function distanceMeters(a, b) {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * earthRadius * Math.asin(Math.sqrt(h));
}

function normalizeTripOfferPayload(rawPayload) {
  let payload = rawPayload;

  if (typeof payload?.body === 'string') {
    try {
      payload = JSON.parse(payload.body);
    } catch {
      // noop
    }
  }

  if (payload?.data && typeof payload.data === 'object') {
    payload = payload.data;
  }

  if (typeof payload?.body === 'string') {
    try {
      payload = JSON.parse(payload.body);
    } catch {
      // noop
    }
  }

  const tripId = String(payload?.tripId || payload?.trip_id || '').trim();
  if (!tripId) return null;

  const pickupLat = Number(payload?.pickup?.lat);
  const pickupLng = Number(payload?.pickup?.lng);
  const destinationLat = Number(payload?.destination?.lat);
  const destinationLng = Number(payload?.destination?.lng);

  return {
    tripId,
    distance: String(payload?.distance || payload?.distanceKm || '').trim() || 'n/d',
    pickup: {
      lat: Number.isFinite(pickupLat) ? pickupLat : null,
      lng: Number.isFinite(pickupLng) ? pickupLng : null,
    },
    destination: {
      lat: Number.isFinite(destinationLat) ? destinationLat : null,
      lng: Number.isFinite(destinationLng) ? destinationLng : null,
    },
    passenger: {
      name: String(payload?.passenger?.name || 'Pasajero').trim(),
      rating: Number(payload?.passenger?.rating || 0),
      photo: String(payload?.passenger?.photo || '').trim(),
      totalTrips: Number(payload?.passenger?.totalTrips || 0),
    },
    receivedAt: Date.now(),
  };
}

function normalizeWsRole(value) {
  const role = String(value || '').trim().toUpperCase();
  if (role === 'DRIVER') return 'DRIVER';
  if (role === 'FLEET' || role === 'FLEET_OWNER') return 'FLEET';
  return 'USUARIO';
}

function normalizeDemandPredictions(rawDemanda) {
  const normalized = {};

  for (const zoneId of ORIGINAL_LOCATION_IDS) {
    normalized[String(zoneId)] = 0;
  }

  if (!rawDemanda || typeof rawDemanda !== 'object') {
    return { map: normalized, receivedCount: 0 };
  }

  const entries = Object.entries(rawDemanda);
  for (const [key, value] of entries) {
    const zoneIdOriginal = Number.parseInt(String(key), 10);
    if (!Number.isInteger(zoneIdOriginal)) continue;

    const demand = Number(value);
    if (!Number.isFinite(demand)) continue;

    normalized[String(zoneIdOriginal)] = Math.max(0, Math.round(demand * 100) / 100);
  }

  return { map: normalized, receivedCount: entries.length };
}

function waitForDriverSocketOpen(socket, timeoutMs = 8000) {
  if (!socket) {
    return Promise.reject(new Error('WebSocket no disponible'));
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
      reject(new Error(`WebSocket cerrado antes de abrir (${event?.code || 'n/a'})`));
    };

    const onError = () => {
      cleanup();
      reject(new Error('Error al abrir WebSocket del conductor'));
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

export default function DriverDashboard({ user, onLogout }) {
  const isDev = import.meta.env.DEV;
  const wsDebug = isDev || String(import.meta.env.VITE_WS_VERBOSE || '').trim().toLowerCase() === 'true';
  const [activeTab, setActiveTab] = useState('map');
  const [isPickupOpen, setIsPickupOpen] = useState(false);
  const [todayServices, setTodayServices] = useState(0);
  const [driverStatus, setDriverStatus] = useState('AVAILABLE');
  const [debugManualMode, setDebugManualMode] = useState(false);
  const [manualLat, setManualLat] = useState('40.7580');
  const [manualLng, setManualLng] = useState('-73.9855');
  const [controlsOpen, setControlsOpen] = useState(false);
  const [publishState, setPublishState] = useState({
    running: false,
    sending: false,
    lastSentAt: null,
    error: null,
  });
  const [tripOffer, setTripOffer] = useState(null);
  const [activePickupTarget, setActivePickupTarget] = useState(null);
  const [activeBusyTripId, setActiveBusyTripId] = useState('');
  const [lastWsEventType, setLastWsEventType] = useState('');
  const [offerActionState, setOfferActionState] = useState({ loading: false, error: null });
  const [isInactive, setIsInactive] = useState(false);
  const [demandPredictions, setDemandPredictions] = useState(null);
  const [demandMeta, setDemandMeta] = useState({ lastUpdateAt: null, receivedCount: 0 });
  const wsRef = useRef(null);
  const wsConnectPromiseRef = useRef(null);
  const publishReconnectTimerRef = useRef(null);
  const lastActivityAtRef = useRef(Date.now());
  const lastPositionRef = useRef(null);
  const { trip } = useTripRealtime();

  const { position, accuracy, source, loading: geoLoading } = useGeolocation();
  const allowManualCoords = import.meta.env.DEV || String(import.meta.env.VITE_ENABLE_MANUAL_COORDS || '').trim().toLowerCase() === 'true';
  const taxiId = useMemo(() => buildTaxiId(user), [user]);
  const driverId = useMemo(() => String(user?.sub || user?.email || taxiId), [taxiId, user]);
  const wsRole = useMemo(() => normalizeWsRole(user?.customRole || user?.role), [user]);
  const fleetId = useMemo(() => {
    const raw = String(user?.fleetId || '').trim();
    if (!raw || raw === '-1' || raw === '0') return 'GENERAL';
    return raw;
  }, [user]);
  const fleetLabel = useMemo(() => {
    const claimFleetId = String(user?.rawClaims?.['custom:fleet_id'] || '').trim();
    if (claimFleetId && claimFleetId !== '-1' && claimFleetId !== '0') return claimFleetId;
    return fleetId;
  }, [fleetId, user]);
  const wsUrlBase = String(import.meta.env.VITE_DRIVER_WS_URL || 'wss://iaog1iiygi.execute-api.us-east-1.amazonaws.com/dev/').trim();
  const wsAction = String(
    import.meta.env.VITE_WS_ACTION_DRIVER_LOCATION
    || import.meta.env.VITE_DRIVER_WS_ACTION
    || 'drivers/location',
  ).trim() || 'drivers/location';
  const logWs = (...args) => {
    if (!wsDebug) return;
    console.info('[driver-ws-flow]', ...args);
  };

  const handleSocketMessage = (event) => {
    try {
      const payload = JSON.parse(event?.data || '{}');
      const bodyPayload = typeof payload?.body === 'string'
        ? (() => {
            try {
              return JSON.parse(payload.body);
            } catch {
              return null;
            }
          })()
        : payload?.body;

      const eventType = String(
        payload?.type
        || payload?.event
        || payload?.action
        || payload?.eventType
        || payload?.data?.type
        || payload?.data?.event
        || payload?.data?.action
        || bodyPayload?.type
        || bodyPayload?.event
        || bodyPayload?.action
        || bodyPayload?.eventType
        || '',
      ).trim().toUpperCase();

      const mergedPayload = payload?.data && typeof payload.data === 'object'
        ? { ...payload, ...payload.data }
        : payload;
      const incomingTripId = String(
        mergedPayload?.tripId
        || mergedPayload?.trip_id
        || bodyPayload?.tripId
        || bodyPayload?.trip_id
        || payload?.tripId
        || payload?.trip_id
        || '',
      ).trim();
      const rawAction = String(mergedPayload?.action || bodyPayload?.action || '').trim().toLowerCase();
      const isDemandPredictionMessage = eventType === 'PREDICCION_DEMANDA' || rawAction === 'prediccion_demanda';

      if (isDemandPredictionMessage) {
        const rawDemanda = mergedPayload?.demanda ?? bodyPayload?.demanda ?? payload?.demanda;
        const normalizedDemanda = normalizeDemandPredictions(rawDemanda);

        setDemandPredictions(normalizedDemanda.map);
        setDemandMeta({
          lastUpdateAt: Date.now(),
          receivedCount: normalizedDemanda.receivedCount,
        });
        setPublishState((prev) => ({ ...prev, error: null }));
        markActivity('prediccion_demanda');

        if (wsDebug) {
          logWs('demanda:prediccion-received', {
            receivedCount: normalizedDemanda.receivedCount,
            zonesExpected: ORIGINAL_LOCATION_IDS.length,
          });
        }
        return;
      }

      if (eventType) {
        setLastWsEventType(eventType);
      }

      if (incomingTripId && (eventType === 'TRIP_ACCEPTED' || eventType === 'TRIP_ASSIGNED' || eventType === 'TRIP_STARTED' || eventType === 'TRIP_OFFER')) {
        setActiveBusyTripId(incomingTripId);
      }

      const normalizedOffer = normalizeTripOfferPayload(payload);
      const looksLikeOffer = Boolean(
        normalizedOffer
        && (
          eventType === 'TRIP_OFFER'
          || eventType === 'OFFER'
          || eventType === 'NEW_TRIP'
          || eventType.includes('TRIP_OFFER')
          || !eventType
        )
      );

      if (looksLikeOffer) {
        const normalized = normalizedOffer;
        setTripOffer(normalized);
        setOfferActionState({ loading: false, error: null });
        setPublishState((prev) => ({ ...prev, error: null }));
        markActivity('trip_offer');
        logWs('trip-offer:received', normalized);
        return;
      }

      if (eventType === 'TRIP_ACCEPTED' || eventType === 'TRIP_ASSIGNED' || eventType === 'TRIP_OFFER_EXPIRED') {
        setTripOffer(null);
      }

      if (wsDebug && eventType) {
        logWs('socket:message', { eventType, payload });
      }
    } catch (error) {
      if (isDev) {
        console.error('[driver-ws] invalid message payload', {
          message: error?.message,
          raw: event?.data,
        });
      }
    }
  };

  const handleTripOfferDecision = async (decision) => {
    if (!tripOffer?.tripId) return;

    const normalizedDecision = String(decision || '').trim().toUpperCase() === 'REJECT' ? 'REJECT' : 'ACCEPT';

    setOfferActionState({ loading: true, error: null });

    try {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        throw new Error('WebSocket del conductor no está conectado. Reintenta en unos segundos.');
      }

      const wsAction = String(
        import.meta.env.VITE_WS_ACTION_DRIVER_TRIP_RESPONSE
        || import.meta.env.VITE_WS_ACTION_DRIVER_ACCEPT_OFFER
        || 'drivers/aceptar-oferta',
      ).trim().replace(/^\/+/, '') || 'drivers/aceptar-oferta';

      const correlationId = createMessageId();
      socket.send(JSON.stringify({
        action: wsAction,
        correlationId,
        messageId: correlationId,
        tripId: sanitizeWsParam(tripOffer.tripId, 'tripId', 80),
        driverId: sanitizeWsParam(driverId, 'driverId', 80),
        decision: normalizedDecision,
        actionType: normalizedDecision,
      }));

      if (normalizedDecision === 'ACCEPT') {
        setDriverStatus('BUSY');
        setActiveBusyTripId(String(tripOffer.tripId || '').trim());
        if (hasValidCoords(tripOffer?.pickup)) {
          setActivePickupTarget({
            tripId: tripOffer.tripId,
            lat: Number(tripOffer.pickup.lat),
            lng: Number(tripOffer.pickup.lng),
            receivedAt: Date.now(),
          });
        }
      }

      setTripOffer(null);
      setOfferActionState({ loading: false, error: null });
      markActivity('trip_offer_decision');
    } catch (error) {
      setOfferActionState({
        loading: false,
        error: error?.message || 'No se pudo enviar la decisión de la oferta.',
      });
    }
  };

  const manualPosition = useMemo(() => {
    const lat = Number(manualLat);
    const lng = Number(manualLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng };
  }, [manualLat, manualLng]);

  const effectivePosition = debugManualMode && allowManualCoords
    ? (manualPosition || position || DRIVER_DEMO_POSITION)
    : (position || DRIVER_DEMO_POSITION);
  const mapOfferPreview = useMemo(() => {
    if (tripOffer && hasValidCoords(tripOffer.pickup) && hasValidCoords(tripOffer.destination)) {
      return tripOffer;
    }

    if (
      driverStatus === 'BUSY'
      && hasValidCoords(effectivePosition)
      && hasValidCoords(activePickupTarget)
    ) {
      return {
        tripId: activePickupTarget?.tripId || 'busy-target',
        pickup: {
          lat: Number(effectivePosition.lat),
          lng: Number(effectivePosition.lng),
        },
        destination: {
          lat: Number(activePickupTarget.lat),
          lng: Number(activePickupTarget.lng),
        },
      };
    }

    return null;
  }, [activePickupTarget, driverStatus, effectivePosition, tripOffer]);
  const effectiveSource = debugManualMode && allowManualCoords ? 'manual' : source;
  const PUBLISH_INTERVAL_MS = 60000;
  const SOCKET_WATCHDOG_MS = 8000;
  const INACTIVITY_MS = 5 * 60 * 1000;
  const MOVEMENT_THRESHOLD_METERS = 20;

  const handlePickupSuccess = (passengers) => {
    setTodayServices((prev) => prev + 1);
    if (passengers > 0 && typeof window !== 'undefined' && window.navigator?.vibrate) {
      window.navigator.vibrate(40);
    }
  };

  const markActivity = (reason = null) => {
    lastActivityAtRef.current = Date.now();
    if (isInactive) {
      setIsInactive(false);
      setPublishState((prev) => ({ ...prev, error: reason ? `Actividad detectada (${reason}). Reanudado.` : null }));
    }
  };

  async function ensureDriverSocketConnection() {
    const currentSocket = wsRef.current;

    if (wsConnectPromiseRef.current) {
      return wsConnectPromiseRef.current;
    }

    if (currentSocket && currentSocket.readyState === WebSocket.OPEN) {
      return currentSocket;
    }

    if (currentSocket && currentSocket.readyState === WebSocket.CONNECTING) {
      await waitForDriverSocketOpen(currentSocket, 8000);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        return wsRef.current;
      }
      throw new Error('WebSocket del conductor no quedó abierto.');
    }

    const jwtToken = await getJwtToken();
    if (!jwtToken) {
      throw new Error('No se encontró JWT para conectar al WebSocket.');
    }

    const socketUrl = new URL(wsUrlBase);
    socketUrl.searchParams.set('token', jwtToken);
    socketUrl.searchParams.set('role', wsRole);
    socketUrl.searchParams.set('driverId', sanitizeWsParam(driverId, 'driverId'));
    socketUrl.searchParams.set('driver_id', sanitizeWsParam(driverId, 'driverId'));
    socketUrl.searchParams.set('fleetId', sanitizeWsParam(fleetId || 'GENERAL', 'fleetId'));
    socketUrl.searchParams.set('fleet_id', sanitizeWsParam(fleetId || 'GENERAL', 'fleetId'));

    wsConnectPromiseRef.current = (async () => {
      const socket = new WebSocket(socketUrl.toString());
      wsRef.current = socket;

      socket.onmessage = handleSocketMessage;

      socket.onerror = (event) => {
        if (isDev) {
          console.error('[driver-ws] socket.onerror (connect)', {
            event,
            readyState: socket.readyState,
            wsUrlBase,
            role: wsRole,
          });
        }
      };

      socket.onclose = (event) => {
        if (wsRef.current === socket) {
          wsRef.current = null;
        }
        wsConnectPromiseRef.current = null;

        if (event?.code !== 1000 && driverStatus !== 'OFFLINE' && !isInactive) {
          schedulePublishReconnect('connect_close');
        }
      };

      await waitForDriverSocketOpen(socket, 8000);

      if (wsRef.current !== socket || socket.readyState !== WebSocket.OPEN) {
        throw new Error('No se pudo establecer el WebSocket del conductor.');
      }

      return socket;
    })().finally(() => {
      wsConnectPromiseRef.current = null;
    });

    return wsConnectPromiseRef.current;
  }

  const publishLocationNow = async () => {
    logWs('publishLocationNow:invoke', {
      driverId,
      fleetId,
      status: driverStatus,
      isInactive,
      hasPosition: Boolean(effectivePosition),
      source: effectiveSource,
    });

    if (driverStatus === 'OFFLINE') {
      logWs('publishLocationNow:skip', { reason: 'driverStatus=OFFLINE' });
      cancelPublishingRequest();
      setPublishState((prev) => ({
        ...prev,
        running: false,
        sending: false,
        error: 'Conexión cerrada: conductor en estado OFFLINE.',
      }));
      return;
    }

    if (isInactive) {
      logWs('publishLocationNow:skip', { reason: 'inactive' });
      setPublishState((prev) => ({ ...prev, error: 'Conexión en pausa por inactividad (5 min).' }));
      return;
    }

    if (!effectivePosition) {
      logWs('publishLocationNow:skip', { reason: 'sin coordenadas' });
      setPublishState((prev) => ({ ...prev, error: 'Sin coordenadas válidas para publicar.' }));
      return;
    }

    if (!wsUrlBase) {
      logWs('publishLocationNow:skip', { reason: 'falta VITE_DRIVER_WS_URL' });
      setPublishState((prev) => ({ ...prev, error: 'Falta configurar VITE_DRIVER_WS_URL.' }));
      return;
    }

    if (!fleetId) {
      logWs('publishLocationNow:skip', { reason: 'fleetId vacío' });
      setPublishState((prev) => ({ ...prev, error: 'fleetId no disponible para el conductor.' }));
      return;
    }

    try {
      setPublishState((prev) => ({ ...prev, running: true, sending: true, error: 'Conectando WebSocket…' }));

      const sanitizedDriverId = sanitizeWsParam(driverId, 'driverId');
      const sanitizedFleetId = sanitizeWsParam(fleetId || 'GENERAL', 'fleetId');
      const lat = sanitizeCoordinate(effectivePosition.lat, 'lat');
      const lng = sanitizeCoordinate(effectivePosition.lng, 'lng');
      const status = sanitizeWsParam(driverStatus || 'AVAILABLE', 'status', 24).toUpperCase();

      const wsMessage = {
        action: wsAction,
        driver_id: sanitizedDriverId,
        fleet_id: sanitizedFleetId,
        lat,
        lng,
        status,
        timestamp: new Date().toISOString(),
      };

      const busyTripId = driverStatus === 'BUSY'
        ? String(
            activeBusyTripId
            || activePickupTarget?.tripId
            || trip?.activeTripId
            || tripOffer?.tripId
            || '',
          ).trim()
        : '';

      if (busyTripId) {
        wsMessage.tripId = busyTripId;
      }

      const socket = await ensureDriverSocketConnection();

      if (!socket || socket.readyState !== WebSocket.OPEN) {
        throw new Error('WebSocket del conductor no está abierto.');
      }

      socket.send(JSON.stringify(wsMessage));
      logWs('publishLocationNow:sent', {
        wsAction,
        driverId: sanitizedDriverId,
        fleetId: sanitizedFleetId,
        lat,
        lng,
        status,
      });

      setPublishState({
        running: true,
        sending: false,
        lastSentAt: Date.now(),
        error: null,
      });
      logWs('publishLocationNow:success', {
        lastSentAt: Date.now(),
        wsAction,
      });
    } catch (error) {
      if (isDev) {
        console.error('[driver-ws] publishLocationNow failed', {
          error,
          message: error?.message,
          stack: error?.stack,
          driverId,
          fleetId,
          status: driverStatus,
          effectivePosition,
          wsUrlBase,
          wsAction,
        });
      }

      const detailedMessage = error?.message || 'No se pudo enviar ubicación';

      setPublishState((prev) => ({
        running: true,
        sending: false,
        lastSentAt: prev.lastSentAt,
        error: detailedMessage,
      }));
      logWs('publishLocationNow:error', {
        message: error?.message,
      });
    }
  };

  const schedulePublishReconnect = (reason = 'socket_closed') => {
    if (publishReconnectTimerRef.current) return;
    if (driverStatus === 'OFFLINE' || isInactive) return;

    publishReconnectTimerRef.current = window.setTimeout(() => {
      publishReconnectTimerRef.current = null;
      if (driverStatus === 'OFFLINE' || isInactive) return;
      publishLocationNow();
    }, 2000);

    logWs('publishLocationNow:scheduled-reconnect', { reason });
  };

  const cancelPublishingRequest = () => {
    if (publishReconnectTimerRef.current) {
      window.clearTimeout(publishReconnectTimerRef.current);
      publishReconnectTimerRef.current = null;
    }
    if (!wsRef.current) return;
    try {
      wsRef.current.close(4001, 'Cancelado por el usuario');
    } catch {
      // noop
    }
    wsRef.current = null;
    setPublishState((prev) => ({ ...prev, sending: false, error: 'Envío cancelado por el usuario.' }));
  };

  useEffect(() => {
    if (driverStatus === 'BUSY') return;
    if (activePickupTarget) {
      setActivePickupTarget(null);
    }
    if (activeBusyTripId) {
      setActiveBusyTripId('');
    }
  }, [activeBusyTripId, activePickupTarget, driverStatus]);

  useEffect(() => {
    if (!effectivePosition) return;

    const previous = lastPositionRef.current;
    lastPositionRef.current = effectivePosition;

    if (!previous) {
      markActivity('inicio');
      return;
    }

    const moved = distanceMeters(previous, effectivePosition);
    logWs('position:update', {
      movedMeters: Math.round(moved),
      thresholdMeters: MOVEMENT_THRESHOLD_METERS,
    });
    if (moved >= MOVEMENT_THRESHOLD_METERS) {
      markActivity('movimiento');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePosition?.lat, effectivePosition?.lng]);

  useEffect(() => {
    const inactivityWatcher = window.setInterval(() => {
      const now = Date.now();
      const idleMs = now - lastActivityAtRef.current;

      if (idleMs >= INACTIVITY_MS && !isInactive) {
        setIsInactive(true);
        cancelPublishingRequest();
        setPublishState((prev) => ({
          ...prev,
          running: false,
          sending: false,
          error: 'Conexión cerrada por inactividad (5 min sin movimiento/uso).',
        }));
      }
    }, 15000);

    return () => {
      window.clearInterval(inactivityWatcher);
    };
  }, [isInactive]);

  useEffect(() => {
    let active = true;

    const tick = async () => {
      logWs('interval:tick', {
        active,
        driverStatus,
        isInactive,
      });
      if (!active) return;
      if (driverStatus === 'OFFLINE') return;
      if (isInactive) return;
      await publishLocationNow();
    };

    tick();
    const intervalId = window.setInterval(tick, PUBLISH_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverId, fleetId, driverStatus, isInactive]);

  useEffect(() => {
    if (!effectivePosition) return;
    if (driverStatus === 'OFFLINE') return;
    if (isInactive) return;

    const readyState = wsRef.current?.readyState;
    const hasLiveSocket = readyState === WebSocket.OPEN || readyState === WebSocket.CONNECTING;
    if (hasLiveSocket) return;

    publishLocationNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePosition?.lat, effectivePosition?.lng, driverStatus, isInactive]);

  useEffect(() => {
    const watchdog = window.setInterval(() => {
      if (driverStatus === 'OFFLINE' || isInactive) return;
      if (!effectivePosition) return;

      const state = wsRef.current?.readyState;
      const isOpenOrConnecting = state === WebSocket.OPEN || state === WebSocket.CONNECTING;
      if (isOpenOrConnecting) return;

      publishLocationNow();
    }, SOCKET_WATCHDOG_MS);

    return () => {
      window.clearInterval(watchdog);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverStatus, isInactive, effectivePosition?.lat, effectivePosition?.lng]);

  useEffect(() => () => {
    if (publishReconnectTimerRef.current) {
      window.clearTimeout(publishReconnectTimerRef.current);
      publishReconnectTimerRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'Unmount');
      } catch {
        // noop
      }
      wsRef.current = null;
    }
  }, []);

  return (
    <main style={{ height: '100dvh', background: 'var(--bg)', color: 'var(--label)', overflow: 'hidden' }}>
      <header
        className="glass"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 40,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'calc(env(safe-area-inset-top, 0px) + 10px) 14px 10px',
          borderBottom: '0.5px solid rgba(84,84,88,0.28)',
        }}
      >
        <div>
          <div style={{ fontSize: 12, color: 'var(--label2)' }}>Conectado como</div>
          <div style={{ fontWeight: 700, letterSpacing: '-0.02em', fontSize: 15 }}>{taxiId}</div>
          <div style={{ marginTop: 2, fontSize: 12, color: 'var(--label2)' }}>
            Flota: {fleetLabel}
          </div>
        </div>
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          className="pressable"
          onClick={onLogout}
          style={{
            minHeight: 38,
            borderRadius: 12,
            border: '1px solid var(--glass-bd)',
            background: 'rgba(255, 255, 255, 0.03)',
            color: 'var(--label)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 12px',
            fontWeight: 600,
            fontSize: 13,
            transition: 'background 0.2s',
          }}
        >
          <LogOut size={14} /> Salir
        </motion.button>
      </header>

      <section
        style={{
          height: '100%',
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 68px)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 78px)',
        }}
      >
        {activeTab === 'map' ? (
          <div style={{ position: 'relative', height: '100%' }}>
            <MapView
              position={effectivePosition}
              accuracy={accuracy}
              source={effectiveSource}
              offerPreview={mapOfferPreview}
              demandPredictions={demandPredictions}
              onOpenPickup={() => setIsPickupOpen(true)}
            />
            <section
              className="glass-dark"
              style={{
                position: 'absolute',
                left: 10,
                right: 10,
                bottom: 0,
                zIndex: 55,
                borderRadius: '22px 22px 0 0',
                border: '1px solid rgba(84,84,88,0.28)',
                padding: '10px 12px 16px',
                transform: controlsOpen ? 'translateY(0)' : 'translateY(calc(100% - 54px))',
                transition: 'transform 0.22s ease',
              }}
            >
              <button
                className="pressable"
                onClick={() => setControlsOpen((prev) => !prev)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  minHeight: 40,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--label2)',
                  fontWeight: 700,
                  fontSize: 12,
                }}
              >
                <span style={{ width: 36, height: 4, borderRadius: 999, background: 'rgba(84,84,88,0.6)' }} />
                {controlsOpen ? 'Ocultar controles' : 'Controles de conductor'}
              </button>

              {controlsOpen && (
                <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <select
                      value={driverStatus}
                      onChange={(e) => {
                        setDriverStatus(e.target.value);
                        markActivity('estado');
                      }}
                      style={{
                        minHeight: 34,
                        borderRadius: 10,
                        border: '1px solid rgba(84,84,88,0.35)',
                        background: 'rgba(8,8,10,0.45)',
                        color: 'var(--label)',
                        padding: '0 10px',
                      }}
                    >
                      <option value="AVAILABLE">AVAILABLE</option>
                      <option value="BUSY">BUSY</option>
                      <option value="OFFLINE">OFFLINE</option>
                    </select>

                    <button
                      className="pressable"
                      onClick={() => {
                        markActivity('envío manual');
                        publishLocationNow();
                      }}
                      disabled={publishState.sending}
                      style={{
                        minHeight: 34,
                        borderRadius: 10,
                        border: '1px solid rgba(10,132,255,0.5)',
                        background: 'rgba(10,132,255,0.14)',
                        color: 'var(--blue)',
                        fontWeight: 700,
                      }}
                    >
                      {publishState.sending ? 'Enviando…' : 'Enviar ahora'}
                    </button>
                  </div>

                  <button
                    className="pressable"
                    onClick={cancelPublishingRequest}
                    style={{
                      minHeight: 34,
                      borderRadius: 10,
                      border: '1px solid rgba(84,84,88,0.35)',
                      background: 'transparent',
                      color: 'var(--label)',
                      fontWeight: 700,
                    }}
                  >
                    Cancelar envío
                  </button>

                  {allowManualCoords && (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--label2)' }}>
                      <input
                        type="checkbox"
                        checked={debugManualMode}
                        onChange={(e) => setDebugManualMode(e.target.checked)}
                      />
                      Modo manual
                    </label>
                  )}

                  {allowManualCoords && debugManualMode && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <input
                        value={manualLat}
                        onChange={(e) => setManualLat(e.target.value)}
                        placeholder="Latitud"
                        style={{
                          minHeight: 34,
                          borderRadius: 10,
                          border: '1px solid rgba(84,84,88,0.35)',
                          background: 'rgba(8,8,10,0.45)',
                          color: 'var(--label)',
                          padding: '0 10px',
                        }}
                      />
                      <input
                        value={manualLng}
                        onChange={(e) => setManualLng(e.target.value)}
                        placeholder="Longitud"
                        style={{
                          minHeight: 34,
                          borderRadius: 10,
                          border: '1px solid rgba(84,84,88,0.35)',
                          background: 'rgba(8,8,10,0.45)',
                          color: 'var(--label)',
                          padding: '0 10px',
                        }}
                      />
                    </div>
                  )}

                  {isInactive && (
                    <button
                      className="pressable"
                      onClick={() => markActivity('manual')}
                      style={{
                        minHeight: 34,
                        borderRadius: 10,
                        border: '1px solid rgba(10,132,255,0.5)',
                        background: 'rgba(10,132,255,0.14)',
                        color: 'var(--blue)',
                        fontWeight: 700,
                      }}
                    >
                      Reanudar conexión
                    </button>
                  )}
                </div>
              )}
            </section>

            {tripOffer && (
              <section
                className="glass-dark"
                style={{
                  position: 'absolute',
                  left: 12,
                  right: 12,
                  bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)',
                  zIndex: 62,
                  borderRadius: 20,
                  border: '1px solid rgba(84,84,88,0.35)',
                  background: 'linear-gradient(180deg, rgba(26,26,28,0.96), rgba(10,10,12,0.96))',
                  boxShadow: '0 18px 36px rgba(0,0,0,0.45)',
                  padding: 14,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--label2)', letterSpacing: '0.03em' }}>NUEVO VIAJE</div>
                    <div style={{ marginTop: 2, fontSize: 18, fontWeight: 800, color: '#fff' }}>{tripOffer.distance}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 12, color: 'var(--label2)' }}>Pasajero</div>
                    <div style={{ marginTop: 2, fontSize: 14, fontWeight: 700, color: '#fff' }}>{tripOffer.passenger.name}</div>
                  </div>
                </div>

                <div style={{ marginTop: 10, borderRadius: 14, background: 'rgba(255,255,255,0.04)', padding: 10 }}>
                  <div style={{ fontSize: 12, color: 'var(--label2)' }}>
                    Recogida · {Number.isFinite(tripOffer.pickup.lat) && Number.isFinite(tripOffer.pickup.lng)
                      ? `${tripOffer.pickup.lat.toFixed(5)}, ${tripOffer.pickup.lng.toFixed(5)}`
                      : 'n/d'}
                  </div>
                  <div style={{ marginTop: 6, fontSize: 12, color: 'var(--label2)' }}>
                    Destino · {Number.isFinite(tripOffer.destination.lat) && Number.isFinite(tripOffer.destination.lng)
                      ? `${tripOffer.destination.lat.toFixed(5)}, ${tripOffer.destination.lng.toFixed(5)}`
                      : 'n/d'}
                  </div>
                  <div style={{ marginTop: 6, fontSize: 11, color: 'var(--label2)' }}>
                    ID viaje: {tripOffer.tripId}
                  </div>
                </div>

                <motion.button
                  whileHover={{ scale: 1.02, boxShadow: '0 8px 24px rgba(34, 197, 94, 0.4)' }}
                  whileTap={{ scale: 0.96 }}
                  className="pressable"
                  onClick={() => handleTripOfferDecision('ACCEPT')}
                  disabled={offerActionState.loading}
                  style={{
                    marginTop: 12,
                    width: '100%',
                    minHeight: 48,
                    borderRadius: 'var(--radius)',
                    border: 'none',
                    background: 'linear-gradient(135deg, var(--green), #4ade80)',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: 15,
                  }}
                >
                  {offerActionState.loading ? 'Procesando…' : 'Aceptar viaje'}
                </motion.button>

                <button
                  className="pressable"
                  onClick={() => handleTripOfferDecision('REJECT')}
                  disabled={offerActionState.loading}
                  style={{
                    marginTop: 8,
                    width: '100%',
                    minHeight: 42,
                    borderRadius: 14,
                    border: '1px solid rgba(255,255,255,0.18)',
                    background: 'transparent',
                    color: 'var(--label2)',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                >
                  No aceptar
                </button>

                {offerActionState.error && (
                  <div style={{ marginTop: 8, fontSize: 12, color: '#FF9F9A' }}>
                    {offerActionState.error}
                  </div>
                )}
              </section>
            )}
          </div>
        ) : (
          <StatsView todayPickups={todayServices} taxiId={taxiId} />
        )}
      </section>

      <nav
        className="tabbar"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 50,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          padding: '10px 14px calc(env(safe-area-inset-bottom, 0px) + 10px)',
          gap: 8,
        }}
      >
        <button
          className="pressable"
          onClick={() => setActiveTab('map')}
          style={{
            minHeight: 46,
            borderRadius: 12,
            border: activeTab === 'map' ? '1px solid rgba(10,132,255,0.5)' : '1px solid rgba(84,84,88,0.35)',
            background: activeTab === 'map' ? 'rgba(10,132,255,0.16)' : 'transparent',
            color: activeTab === 'map' ? 'var(--blue)' : 'var(--label2)',
            fontWeight: 700,
            display: 'inline-flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Map size={16} /> Mapa
        </button>

        <button
          className="pressable"
          onClick={() => setActiveTab('stats')}
          style={{
            minHeight: 46,
            borderRadius: 12,
            border: activeTab === 'stats' ? '1px solid rgba(10,132,255,0.5)' : '1px solid rgba(84,84,88,0.35)',
            background: activeTab === 'stats' ? 'rgba(10,132,255,0.16)' : 'transparent',
            color: activeTab === 'stats' ? 'var(--blue)' : 'var(--label2)',
            fontWeight: 700,
            display: 'inline-flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <BarChart3 size={16} /> Estadísticas
        </button>
      </nav>

      <PickupModal
        isOpen={isPickupOpen}
        onClose={() => setIsPickupOpen(false)}
        position={effectivePosition}
        taxiId={taxiId}
        onSuccess={handlePickupSuccess}
      />
    </main>
  );
}
