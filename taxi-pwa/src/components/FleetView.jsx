import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Car, MapPin, RefreshCcw, Wifi, WifiOff } from 'lucide-react';
import { sendWsAction, subscribeRealtimeMessages, warmupRealtimeSocket } from '../services/api.js';

const NYC = { lng: -73.9855, lat: 40.758 };
const WS_REFRESH_INTERVAL_MS = 30000;
const WS_ACTION_FLEET_AVAILABLE = 'fleet/available';

function sanitizeWsParam(value, fallback = '') {
  const normalized = String(value ?? fallback)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  return normalized || String(fallback || '').trim();
}

function asNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function isValidLatitude(value) {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

function isValidLongitude(value) {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

function createDriverMarkerElement() {
  const el = document.createElement('div');
  el.style.cssText = [
    'width:36px',
    'height:36px',
    'border-radius:50%',
    'background:linear-gradient(135deg,#30D158,#0A84FF)',
    'border:2px solid rgba(255,255,255,0.95)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'font-size:18px',
    'box-shadow:0 0 0 4px rgba(10,132,255,0.18),0 4px 14px rgba(0,0,0,0.55)',
    'user-select:none',
  ].join(';');
  el.textContent = '🚕';
  return el;
}

function normalizeFleetDrivers(payload) {
  const rows = Array.isArray(payload?.drivers) ? payload.drivers : [];
  return rows
    .map((driver) => {
      const rawLatitude = asNumber(driver?.latitude ?? driver?.lat);
      const rawLongitude = asNumber(driver?.longitude ?? driver?.lng);

      let lat = rawLatitude;
      let lng = rawLongitude;

      const hasValidPair = isValidLatitude(lat) && isValidLongitude(lng);
      const hasSwappedPair = isValidLatitude(rawLongitude) && isValidLongitude(rawLatitude);

      // Fallback defensivo: si llegan invertidas, las corregimos automáticamente.
      if (!hasValidPair && hasSwappedPair) {
        lat = rawLongitude;
        lng = rawLatitude;
      }

      if (!isValidLatitude(lat) || !isValidLongitude(lng)) return null;

      return {
        driverId: String(driver?.driverId || driver?.driver_id || '').trim() || 'driver-unknown',
        lat,
        lng,
      };
    })
    .filter(Boolean);
}

function parseRealtimePayload(rawMessage) {
  if (!rawMessage || typeof rawMessage !== 'object') return {};

  let body = rawMessage?.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }

  const data = rawMessage?.data && typeof rawMessage.data === 'object' ? rawMessage.data : null;
  return {
    type: String(rawMessage?.type || rawMessage?.event || rawMessage?.action || data?.type || body?.type || '').trim(),
    payload: {
      ...(body && typeof body === 'object' ? body : {}),
      ...(data && typeof data === 'object' ? data : {}),
      ...rawMessage,
    },
  };
}

export default function FleetView({ user }) {
  const isDev = import.meta.env.DEV;
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef(new Map());
  const pollTimerRef = useRef(null);
  const fetchInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const [drivers, setDrivers] = useState([]);
  const [lastUpdateAt, setLastUpdateAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isSocketConnected, setIsSocketConnected] = useState(false);

  const fleetId = useMemo(() => {
    const claimFleet = String(user?.rawClaims?.['custom:fleet_id'] || '').trim();
    const profileFleet = String(user?.fleetId || '').trim();
    const raw = claimFleet || profileFleet;
    if (!raw || raw === '-1' || raw === '0') return '';
    return sanitizeWsParam(raw, '');
  }, [user]);

  const userId = useMemo(
    () => sanitizeWsParam(user?.sub || user?.email || 'fleet-owner', 'fleet-owner'),
    [user?.sub, user?.email],
  );

  const requestFleetAvailability = useCallback(async (reason = 'auto') => {
    if (!fleetId || fetchInFlightRef.current) return;

    fetchInFlightRef.current = true;
    try {
      await warmupRealtimeSocket('FLEET');

      const ack = await sendWsAction({
        action: WS_ACTION_FLEET_AVAILABLE,
        payload: {
          fleetId,
          fleet_id: fleetId,
          userId,
        },
      });

      if (!mountedRef.current) return;
      setError('');
      setIsSocketConnected(true);

      if (isDev) {
        console.info('[fleet-ws-debug] fleet/available sent', {
          reason,
          fleetId,
          sent: ack?.sent,
          correlationId: ack?.correlationId,
        });
      }
    } catch (requestError) {
      if (!mountedRef.current) return;
      setIsSocketConnected(false);
      setError(requestError?.message || 'Error consultando fleet/available');

      if (isDev) {
        console.error('[fleet-ws-debug] fleet/available failed', {
          reason,
          fleetId,
          message: requestError?.message,
        });
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
      fetchInFlightRef.current = false;
    }
  }, [fleetId, isDev, userId]);

  useEffect(() => {
    const unsubscribe = subscribeRealtimeMessages((rawMessage) => {
      if (!mountedRef.current) return;

      const parsed = parseRealtimePayload(rawMessage);
      const eventType = String(parsed?.type || '').toLowerCase();

      if (eventType === 'availabledrivers') {
        const incomingFleetId = String(parsed?.payload?.fleetId || parsed?.payload?.fleet_id || '').trim();
        if (incomingFleetId && incomingFleetId !== fleetId) return;

        const normalized = normalizeFleetDrivers(parsed?.payload);
        setDrivers(normalized);
        setLastUpdateAt(Date.now());
        setError('');
        setIsSocketConnected(true);

        if (isDev) {
          console.info('[fleet-ws-debug] availableDrivers received', {
            fleetId,
            drivers: normalized.length,
          });
        }
        return;
      }

      if (eventType === 'error') {
        const message = String(parsed?.payload?.message || '').trim();
        if (message) {
          setError(message);
        }
      }
    });

    return () => {
      unsubscribe();
    };
  }, [fleetId, isDev]);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      fetchInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [NYC.lng, NYC.lat],
      zoom: 11,
      pitch: 38,
      bearing: -8,
      antialias: true,
      attributionControl: false,
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const nextIds = new Set(drivers.map((d) => d.driverId));

    markersRef.current.forEach((marker, id) => {
      if (!nextIds.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    });

    drivers.forEach((driver) => {
      const existing = markersRef.current.get(driver.driverId);
      if (existing) {
        existing.setLngLat([driver.lng, driver.lat]);
      } else {
        const marker = new maplibregl.Marker({ element: createDriverMarkerElement(), anchor: 'center' })
          .setLngLat([driver.lng, driver.lat])
          .setPopup(new maplibregl.Popup({ closeButton: false, offset: 20 }).setText(`Driver ${driver.driverId}`))
          .addTo(map);
        markersRef.current.set(driver.driverId, marker);
      }
    });

    if (drivers.length === 1) {
      map.easeTo({ center: [drivers[0].lng, drivers[0].lat], zoom: 13, duration: 500 });
      return;
    }

    if (drivers.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      drivers.forEach((driver) => bounds.extend([driver.lng, driver.lat]));
      map.fitBounds(bounds, { padding: 64, maxZoom: 14, duration: 600 });
    }
  }, [drivers]);

  useEffect(() => {
    if (!fleetId) {
      setLoading(false);
      setIsSocketConnected(false);
      setError('El usuario Fleet Owner no tiene fleetId asignado en Cognito.');
      return undefined;
    }

    setLoading(true);
    setError('');

    requestFleetAvailability('mount');

    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
    }
    pollTimerRef.current = window.setInterval(() => {
      requestFleetAvailability('interval-30s');
    }, WS_REFRESH_INTERVAL_MS);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [fleetId, requestFleetAvailability]);

  const lastUpdateText = lastUpdateAt
    ? new Date(lastUpdateAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'sin datos';

  const visibleDrivers = drivers.slice(0, 5);
  const fleetLabel = fleetId || 'SIN_FLEET_ID';

  return (
    <div style={{ position: 'relative', height: '100%', width: '100%', background: '#0b0b0c', overflow: 'hidden' }}>
      <div ref={mapContainerRef} style={{ position: 'absolute', inset: 0 }} />

      <section
        className="glass"
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          right: 10,
          zIndex: 20,
          borderRadius: 16,
          border: '0.5px solid rgba(84,84,88,0.34)',
          background: 'rgba(18,18,20,0.72)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          padding: '10px 12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--label2)', fontWeight: 700 }}>Fleet control center</div>
            <div style={{ marginTop: 1, color: '#fff', fontSize: 19, fontWeight: 900, letterSpacing: '-0.02em' }}>{fleetLabel}</div>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: isSocketConnected ? '#8ff5b7' : '#ffb3ac', fontSize: 12, fontWeight: 700 }}>
            {isSocketConnected ? <Wifi size={13} /> : <WifiOff size={13} />}
            {isSocketConnected ? 'Online' : 'Offline'}
          </div>
        </div>

        <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div style={{ color: 'var(--label2)', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Car size={12} /> {drivers.length} disponibles
          </div>
          <button
            className="pressable"
            onClick={() => requestFleetAvailability('manual-button')}
            style={{
              minHeight: 30,
              borderRadius: 10,
              border: '1px solid rgba(84,84,88,0.35)',
              background: 'rgba(255,255,255,0.06)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 9px',
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            <RefreshCcw size={12} /> Refrescar
          </button>
        </div>

        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--label2)' }}>
          Última actualización: {lastUpdateText} · auto refresh 30s
        </div>
      </section>

      <section
        style={{
          position: 'absolute',
          left: 10,
          right: 10,
          bottom: 10,
          zIndex: 20,
          borderRadius: 16,
          border: '0.5px solid rgba(84,84,88,0.34)',
          background: 'rgba(12,12,14,0.76)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          padding: 10,
          maxHeight: 190,
          overflowY: 'auto',
        }}
        className="ios-scroll"
      >
        {drivers.length === 0 ? (
          <div style={{ color: 'var(--label2)', fontSize: 12, padding: '4px 2px' }}>No hay taxistas disponibles para esta flota.</div>
        ) : (
          <div style={{ display: 'grid', gap: 7 }}>
            {visibleDrivers.map((driver) => (
              <div
                key={driver.driverId}
                style={{
                  borderRadius: 11,
                  border: '0.5px solid rgba(84,84,88,0.28)',
                  background: 'rgba(44,44,46,0.42)',
                  padding: '7px 9px',
                }}
              >
                <div style={{ color: '#fff', fontWeight: 700, fontSize: 13 }}>{driver.driverId}</div>
                <div style={{ marginTop: 2, color: 'var(--label2)', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <MapPin size={11} /> {driver.lat.toFixed(5)}, {driver.lng.toFixed(5)}
                </div>
              </div>
            ))}

            {drivers.length > visibleDrivers.length && (
              <div style={{ color: 'var(--label2)', fontSize: 11, textAlign: 'center', paddingTop: 2 }}>
                +{drivers.length - visibleDrivers.length} conductores más
              </div>
            )}
          </div>
        )}
      </section>

      {(loading || error) && (
        <div
          style={{
            position: 'absolute',
            top: 96,
            left: 10,
            right: 10,
            zIndex: 25,
            borderRadius: 12,
            border: '0.5px solid rgba(84,84,88,0.35)',
            padding: '8px 10px',
            background: loading ? 'rgba(10,132,255,0.22)' : 'rgba(255,69,58,0.2)',
            color: loading ? '#b8dbff' : '#ffc3bd',
            fontSize: 12,
            fontWeight: 700,
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
          }}
        >
          {loading ? 'Conectando con fleet/available…' : error}
        </div>
      )}
    </div>
  );
}
