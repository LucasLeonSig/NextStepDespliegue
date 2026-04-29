import { useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Sparkles } from 'lucide-react';
import ClientMapView from './ClientMapView.jsx';
import useGeolocation from '../hooks/useGeolocation.js';
import { useTripRealtime } from '../context/TripRealtimeContext.jsx';

export default function ClientDashboard({ user, onLogout }) {
  const isDev = import.meta.env.DEV;
  const tripFleetId = user?.fleetId && String(user.fleetId).trim() !== '-1' ? user.fleetId : 'GENERAL';
  const [requestingTaxi, setRequestingTaxi] = useState(false);
  const [nearbyDrivers, setNearbyDrivers] = useState([]);
  const [requestMessage, setRequestMessage] = useState('');
  const [destinationQuery, setDestinationQuery] = useState('');
  const [destinationResults, setDestinationResults] = useState([]);
  const [searchingDestination, setSearchingDestination] = useState(false);
  const [selectedDestination, setSelectedDestination] = useState(null);
  const [debugManualMode, setDebugManualMode] = useState(false);
  const [manualLat, setManualLat] = useState('40.7580');
  const [manualLng, setManualLng] = useState('-73.9855');
  const [manualDestLat, setManualDestLat] = useState('40.7615');
  const [manualDestLng, setManualDestLng] = useState('-73.9777');
  const requestAbortRef = useRef(null);
  const destinationAbortRef = useRef(null);
  const { requestTrip, clearTripState, requestTripState, trip } = useTripRealtime();
  const { position, accuracy, source, loading } = useGeolocation();
  const displayName = user?.name || user?.email || 'Cliente';
  const allowManualCoords = import.meta.env.DEV || String(import.meta.env.VITE_ENABLE_MANUAL_COORDS || '').trim().toLowerCase() === 'true';
  const CLIENT_DEMO_POSITION = { lat: 40.758, lng: -73.9855 };

  const manualPosition = useMemo(() => {
    const lat = Number(manualLat);
    const lng = Number(manualLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng };
  }, [manualLat, manualLng]);

  const manualDestination = useMemo(() => {
    const lat = Number(manualDestLat);
    const lng = Number(manualDestLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng };
  }, [manualDestLat, manualDestLng]);

  const effectivePosition = debugManualMode && allowManualCoords
    ? (manualPosition || CLIENT_DEMO_POSITION)
    : (position || CLIENT_DEMO_POSITION);
  const effectiveDestination = debugManualMode && allowManualCoords
    ? (selectedDestination || manualDestination)
    : selectedDestination;
  const effectiveSource = debugManualMode && allowManualCoords ? 'manual' : source;
  const hasAssignedTrip = trip?.phase === 'TRIP_ACCEPTED' || trip?.phase === 'TRACKING';

  useEffect(() => {
    return () => {
      if (requestAbortRef.current) {
        requestAbortRef.current.abort();
        requestAbortRef.current = null;
      }
      if (destinationAbortRef.current) {
        destinationAbortRef.current.abort();
        destinationAbortRef.current = null;
      }
    };
  }, []);

  useMemo(
    () => ({
      coords: effectivePosition ? `${effectivePosition.lat.toFixed(4)}, ${effectivePosition.lng.toFixed(4)}` : '—',
    }),
    [effectivePosition],
  );

  useEffect(() => {
    if (requestTripState?.loading) return;
    if (!requestingTaxi) return;
    setRequestingTaxi(false);
  }, [requestTripState?.loading, requestingTaxi]);

  useEffect(() => {
    if (!trip?.phase) return;

    if (trip.phase === 'SEARCHING') {
      setRequestingTaxi(true);
      setRequestMessage('Buscando taxi cercano…');
      return;
    }

    if (trip.phase === 'TRIP_ACCEPTED') {
      setRequestingTaxi(false);
      setRequestMessage('Taxi asignado. El conductor va hacia ti.');
      return;
    }

    if (trip.phase === 'TRIP_COMPLETED') {
      setRequestingTaxi(false);
      setRequestMessage('Viaje completado. ¡Gracias por viajar con nosotros!');
      setNearbyDrivers([]);
    }
  }, [trip]);

  const handleRequestTaxi = async () => {
    if (hasAssignedTrip) {
      setRequestMessage('Ya tienes un taxi asignado. Cancela el viaje actual para pedir otro.');
      return;
    }

    if (!effectivePosition) {
      setRequestMessage('Ubicación no disponible. Intenta de nuevo.');
      return;
    }

    if (!effectiveDestination) {
      setRequestMessage('Selecciona un destino antes de solicitar el taxi.');
      return;
    }

    const debugContext = {
      userSub: user?.sub,
      userEmail: user?.email,
      role: user?.customRole,
      roleSource: user?.roleSource,
      fleetId: user?.fleetId,
      source: effectiveSource,
      effectivePosition,
      effectiveDestination,
      destinationQuery,
    };

    if (isDev) {
      console.info('[client-trip-debug] requestTaxi:start', debugContext);
    }

    setRequestingTaxi(true);
    setRequestMessage('');
    const controller = new AbortController();
    requestAbortRef.current = controller;

    try {
      const response = await requestTrip(
        {
          lat: effectivePosition.lat,
          lng: effectivePosition.lng,
        },
        effectiveDestination || {
          lat: effectivePosition.lat,
          lng: effectivePosition.lng,
        },
        tripFleetId,
        { signal: controller.signal },
      );

      const nearbyFromResponse = Array.isArray(response?.raw?.nearbyDrivers)
        ? response.raw.nearbyDrivers
        : Array.isArray(response?.raw?.drivers)
          ? response.raw.drivers
          : [];

      if (isDev) {
        console.info('[client-trip-debug] requestTaxi:success', {
          ...debugContext,
          requestId: response?.tripId,
          driversCount: nearbyFromResponse.length,
          raw: response?.raw,
        });
      }

      setNearbyDrivers(nearbyFromResponse);
      setRequestMessage('Solicitud enviada. Buscando taxistas cercanos…');
    } catch (error) {
      if (error?.code === 'ERR_CANCELED') {
        setRequestMessage('Solicitud cancelada por el usuario.');
        if (isDev) {
          console.warn('[client-trip-debug] requestTaxi:cancelled', debugContext);
        }
        return;
      }

      if (isDev) {
        console.error('[client-trip-debug] requestTaxi:error', {
          ...debugContext,
          message: error?.message,
          stack: error?.stack,
          code: error?.code,
        });
      }

      setNearbyDrivers([]);
      setRequestMessage(error?.message || 'No se pudo solicitar taxi en este momento.');
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      setRequestingTaxi(false);
    }
  };

  const handleCancelRequest = () => {
    if (!requestAbortRef.current) return;
    requestAbortRef.current.abort();
    setRequestingTaxi(false);
    setRequestMessage('Solicitud cancelada por el usuario.');
  };

  const handleCancelAssignedTrip = () => {
    clearTripState();
    setNearbyDrivers([]);
    setRequestingTaxi(false);
    setRequestMessage('Viaje cancelado.');
  };

  const handleSearchDestination = async () => {
    const query = destinationQuery.trim();
    if (query.length < 3) {
      setRequestMessage('Escribe al menos 3 caracteres para buscar destino.');
      setDestinationResults([]);
      return;
    }

    if (destinationAbortRef.current) {
      destinationAbortRef.current.abort();
      destinationAbortRef.current = null;
    }

    const controller = new AbortController();
    destinationAbortRef.current = controller;
    setSearchingDestination(true);

    try {
      const params = new URLSearchParams({
        q: query,
        format: 'jsonv2',
        limit: '6',
        countrycodes: 'us',
      });

      const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`No se pudo buscar destino (${response.status})`);
      }

      const raw = await response.json();
      const normalized = Array.isArray(raw)
        ? raw
          .map((item, index) => ({
            id: String(item?.place_id || `dest-${index + 1}`),
            label: String(item?.display_name || 'Destino'),
            lat: Number(item?.lat),
            lng: Number(item?.lon),
          }))
          .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng))
        : [];

      setDestinationResults(normalized);
      if (normalized.length === 0) {
        setRequestMessage('No se encontraron resultados para ese destino.');
      } else {
        setRequestMessage('');
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
      setDestinationResults([]);
      setRequestMessage(error?.message || 'No se pudo buscar el destino.');
    } finally {
      if (destinationAbortRef.current === controller) {
        destinationAbortRef.current = null;
      }
      setSearchingDestination(false);
    }
  };

  const handleSelectDestination = (item) => {
    setSelectedDestination({ lat: item.lat, lng: item.lng, label: item.label });
    setDestinationQuery(item.label);
    setDestinationResults([]);
    setRequestMessage('');
  };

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
          gap: 10,
          padding: 'calc(env(safe-area-inset-top, 0px) + 10px) 14px 10px',
          borderBottom: '0.5px solid rgba(84,84,88,0.28)',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, color: 'var(--label2)' }}>Cliente conectado</div>
          <div style={{ fontWeight: 700, letterSpacing: '-0.02em', fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {displayName}
          </div>
        </div>
        <button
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
            flexShrink: 0,
            transition: 'background 0.2s',
          }}
        >
          <LogOut size={14} /> Salir
        </button>
      </header>

      <section
        style={{
          height: '100%',
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 68px)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 78px)',
        }}
      >
        <div style={{ position: 'relative', height: '100%' }}>
          <ClientMapView
            position={effectivePosition}
            accuracy={accuracy}
            source={effectiveSource}
            driverLocation={trip?.driverLocation}
          />

            <div
              className="glass-dark"
              style={{
                position: 'absolute',
                left: 12,
                right: 12,
                bottom: 12,
                zIndex: 30,
                borderRadius: 18,
                padding: '12px 14px',
                border: '1px solid rgba(84,84,88,0.28)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <Sparkles size={15} color="var(--blue)" /> Estado de viaje
              </div>
                {!hasAssignedTrip && <section style={{ marginTop: 10 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      value={destinationQuery}
                      onChange={(e) => setDestinationQuery(e.target.value)}
                      placeholder="¿A dónde quieres ir?"
                      style={{
                        flex: 1,
                        minHeight: 38,
                        borderRadius: 10,
                        border: '1px solid rgba(84,84,88,0.35)',
                        background: 'rgba(8,8,10,0.45)',
                        color: 'var(--label)',
                        padding: '0 10px',
                      }}
                    />
                    <button
                      className="pressable"
                      onClick={handleSearchDestination}
                      disabled={searchingDestination}
                      style={{
                        minHeight: 38,
                        borderRadius: 10,
                        border: '1px solid rgba(84,84,88,0.35)',
                        background: 'rgba(18,18,20,0.92)',
                        color: 'var(--label)',
                        fontWeight: 700,
                        padding: '0 12px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {searchingDestination ? 'Buscando…' : 'Buscar'}
                    </button>
                  </div>

                  {selectedDestination && (
                    <div style={{ marginTop: 6, fontSize: 12, color: 'var(--label2)' }}>
                      Destino: {selectedDestination.label}
                    </div>
                  )}

                  {destinationResults.length > 0 && (
                    <div
                      style={{
                        marginTop: 8,
                        borderRadius: 12,
                        border: '1px solid rgba(84,84,88,0.3)',
                        background: 'rgba(12,12,14,0.92)',
                        maxHeight: 160,
                        overflowY: 'auto',
                        display: 'grid',
                      }}
                    >
                      {destinationResults.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => handleSelectDestination(item)}
                          className="pressable"
                          style={{
                            textAlign: 'left',
                            border: 'none',
                            borderBottom: '1px solid rgba(84,84,88,0.18)',
                            background: 'transparent',
                            color: 'var(--label)',
                            padding: '10px 12px',
                            fontSize: 12,
                          }}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}
                </section>}

            {!hasAssignedTrip ? (
              <button
                className="pressable"
                onClick={handleRequestTaxi}
                disabled={requestingTaxi || (effectiveSource !== 'manual' && loading) || !effectiveDestination}
                style={{
                  marginTop: 12,
                  width: '100%',
                  minHeight: 48,
                  borderRadius: 'var(--radius)',
                  border: 'none',
                  background: 'linear-gradient(135deg, var(--blue), #60a5fa)',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 15,
                  opacity: requestingTaxi ? 0.78 : 1,
                  cursor: requestingTaxi ? 'not-allowed' : 'pointer',
                }}
              >
                {requestingTaxi ? 'Solicitando taxi…' : 'Pedir taxi'}
              </button>
            ) : (
              <button
                className="pressable"
                onClick={handleCancelAssignedTrip}
                style={{
                  marginTop: 10,
                  width: '100%',
                  minHeight: 44,
                  borderRadius: 12,
                  border: '1px solid rgba(255,69,58,0.5)',
                  background: 'rgba(255,69,58,0.14)',
                  color: '#ff8e86',
                  fontWeight: 800,
                  fontSize: 13,
                }}
              >
                Cancelar viaje
              </button>
            )}

              {requestMessage && (
                <div style={{ marginTop: 8, fontSize: 12, color: 'var(--label2)' }}>{requestMessage}</div>
              )}

            {trip?.phase === 'TRIP_ACCEPTED' && trip?.assignedDriver && (
              <div
                style={{
                  marginTop: 10,
                  borderRadius: 12,
                  border: '1px solid rgba(84,84,88,0.28)',
                  background: 'rgba(18,18,20,0.72)',
                  padding: '10px 12px',
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--label2)', fontWeight: 700 }}>CONDUCTOR ASIGNADO</div>
                <div style={{ marginTop: 4, fontSize: 14, fontWeight: 800, color: '#fff' }}>
                  {trip.assignedDriver.name}
                </div>
                <div style={{ marginTop: 4, fontSize: 12, color: 'var(--label2)' }}>
                  {trip.assignedDriver.car || 'Taxi'}
                  {trip.assignedDriver.plate ? ` · ${trip.assignedDriver.plate}` : ''}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {requestingTaxi && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 60,
            background: 'rgba(0,0,0,0.55)',
            backdropFilter: 'blur(6px)',
            display: 'grid',
            placeItems: 'center',
            padding: 20,
          }}
        >
          <section
            className="glass-dark"
            style={{
              width: 'min(420px, 100%)',
              borderRadius: 18,
              border: '1px solid rgba(84,84,88,0.35)',
              padding: 16,
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>Buscando taxi cercano…</div>
            <div style={{ marginTop: 8, color: 'var(--label2)', fontSize: 13 }}>
              Espera un momento mientras recibimos respuesta del servidor.
            </div>
            <button
              className="pressable"
              onClick={handleCancelRequest}
              style={{
                marginTop: 14,
                width: '100%',
                minHeight: 42,
                borderRadius: 12,
                border: '1px solid rgba(84,84,88,0.35)',
                background: 'transparent',
                color: 'var(--label)',
                fontWeight: 700,
              }}
            >
              Cancelar
            </button>
          </section>
        </div>
      )}

    </main>
  );
}
