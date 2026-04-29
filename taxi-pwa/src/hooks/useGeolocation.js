import { useState, useEffect, useCallback } from 'react';

export const useGeolocation = () => {
  const isDev = import.meta.env.DEV;
  const [position, setPosition] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [source, setSource] = useState('demo'); // 'gps' | 'demo'
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const handleSuccess = useCallback((pos) => {
    setPosition({
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
    });
    setAccuracy(pos.coords.accuracy);
    setSource('gps');
    setLoading(false);
    setError(null);
  }, []);

  const handleError = useCallback((err) => {
    if (isDev) {
      console.warn('Geolocation error:', err.message);
    }
    setError(err.message);
    // Don't set a fixed position — let callers apply their own fallback
    setPosition(null);
    setSource('demo');
    setLoading(false);
  }, [isDev]);

  useEffect(() => {
    if (!navigator.geolocation) {
      setError('Geolocation no disponible en este dispositivo');
      setPosition(null);
      setSource('demo');
      setLoading(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      handleSuccess,
      handleError,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [handleSuccess, handleError]);

  return { position, accuracy, source, error, loading };
};

export default useGeolocation;
