import { useEffect, useRef, useState } from 'react';
import { postDriverLocationApi } from '../services/tripsApi.js';

const DRIVER_LOCATION_INTERVAL_MS = 60000;

export default function useDriverLocation(activeTripId, isOnline) {
  const intervalRef = useRef(null);
  const [tracking, setTracking] = useState(false);
  const [error, setError] = useState(null);
  const [lastSentAt, setLastSentAt] = useState(null);

  useEffect(() => {
    const canTrack = Boolean(isOnline);

    if (!canTrack) {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      setTracking(false);
      return undefined;
    }

    if (!navigator.geolocation) {
      setError('Geolocalización no disponible.');
      setTracking(false);
      return undefined;
    }

    let cancelled = false;

    const publishCurrentPosition = () => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (cancelled) return;

          try {
            await postDriverLocationApi({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              tripId: activeTripId,
            });
            setLastSentAt(Date.now());
            setError(null);
          } catch (publishError) {
            setError(publishError?.message || 'No se pudo enviar la ubicación del conductor.');
          }
        },
        (geoError) => {
          if (cancelled) return;
          setError(geoError?.message || 'No se pudo obtener la geolocalización.');
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 3000 },
      );
    };

    setTracking(true);
    publishCurrentPosition();
    intervalRef.current = window.setInterval(publishCurrentPosition, DRIVER_LOCATION_INTERVAL_MS);

    return () => {
      cancelled = true;
      setTracking(false);
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [activeTripId, isOnline]);

  return {
    tracking,
    error,
    lastSentAt,
  };
}
