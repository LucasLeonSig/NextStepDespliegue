import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair } from 'lucide-react';

const NYC = { lng: -73.9855, lat: 40.758 };

function createUserMarker() {
  const el = document.createElement('div');
  el.style.cssText = [
    'width:46px',
    'height:46px',
    'border-radius:50%',
    'background:linear-gradient(135deg,#0A84FF,#30D158)',
    'border:2.5px solid rgba(255,255,255,0.95)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'font-size:22px',
    'box-shadow:0 0 0 6px rgba(10,132,255,0.22),0 4px 20px rgba(0,0,0,0.65)',
    'cursor:default',
    'user-select:none',
    'animation:taxiPulse 2.4s ease-in-out infinite',
  ].join(';');
  el.textContent = '👤';
  return el;
}

function createDriverMarker() {
  const el = document.createElement('div');
  el.style.cssText = [
    'width:42px',
    'height:42px',
    'border-radius:50%',
    'background:linear-gradient(135deg,#FF9F0A,#FF453A)',
    'border:2.5px solid rgba(255,255,255,0.95)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'font-size:20px',
    'box-shadow:0 0 0 6px rgba(255,159,10,0.2),0 4px 20px rgba(0,0,0,0.55)',
    'cursor:default',
    'user-select:none',
  ].join(';');
  el.textContent = '🚕';
  return el;
}

export default function ClientMapView({ position, accuracy, source, driverLocation = null }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const driverMarkerRef = useRef(null);

  const pos = position || NYC;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [pos.lng, pos.lat],
      zoom: 13,
      pitch: 42,
      bearing: -12,
      antialias: true,
      attributionControl: false,
    });

    mapRef.current = map;
    markerRef.current = new maplibregl.Marker({ element: createUserMarker(), anchor: 'center' })
      .setLngLat([pos.lng, pos.lat])
      .addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      driverMarkerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    markerRef.current.setLngLat([pos.lng, pos.lat]);
  }, [pos.lng, pos.lat]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const lat = Number(driverLocation?.lat);
    const lng = Number(driverLocation?.lng);
    const hasDriverLocation = Number.isFinite(lat) && Number.isFinite(lng);

    if (!hasDriverLocation) {
      if (driverMarkerRef.current) {
        driverMarkerRef.current.remove();
        driverMarkerRef.current = null;
      }
      return;
    }

    if (!driverMarkerRef.current) {
      driverMarkerRef.current = new maplibregl.Marker({ element: createDriverMarker(), anchor: 'center' })
        .setLngLat([lng, lat])
        .addTo(map);
      return;
    }

    driverMarkerRef.current.setLngLat([lng, lat]);
  }, [driverLocation?.lat, driverLocation?.lng]);

  const centerOnUser = () => {
    if (!mapRef.current) return;
    mapRef.current.easeTo({
      center: [pos.lng, pos.lat],
      zoom: Math.max(mapRef.current.getZoom(), 13.5),
      pitch: 48,
      duration: 600,
    });
  };

  return (
    <div style={{ position: 'relative', height: '100%', width: '100%' }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />

      <div
        className="glass-dark"
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          zIndex: 20,
          padding: '10px 12px',
          borderRadius: 14,
          border: '0.5px solid rgba(84,84,88,0.35)',
        }}
      >
        <div style={{ fontSize: 11, color: 'var(--label2)', fontWeight: 700 }}>Tu ubicación</div>
        <div style={{ marginTop: 2, fontSize: 13, fontWeight: 700 }}>
          {source === 'gps' ? 'GPS activo' : 'Modo demo'}
        </div>
      </div>

      <button
        className="pressable"
        onClick={centerOnUser}
        style={{
          position: 'absolute',
          right: 14,
          bottom: 18,
          zIndex: 20,
          width: 46,
          height: 46,
          minHeight: 46,
          borderRadius: 14,
          border: '1px solid rgba(84,84,88,0.35)',
          background: 'rgba(18,18,20,0.92)',
          color: '#fff',
          display: 'grid',
          placeItems: 'center',
          backdropFilter: 'blur(10px)',
        }}
      >
        <Crosshair size={18} />
      </button>
    </div>
  );
}
