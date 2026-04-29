import { useEffect, useRef, useCallback, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Plus, Crosshair, Layers, TrendingUp, TrendingDown,
  Minus, Search, X,
} from 'lucide-react';
import { demandColor, demandLabel } from '../data/nycZonesLoader.js';
import useZones from '../hooks/useZones.js';

const NYC = { lng: -73.9855, lat: 40.758 };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function quantile(sortedValues = [], q = 0.5) {
  if (!Array.isArray(sortedValues) || sortedValues.length === 0) return 0;
  const pos = (sortedValues.length - 1) * clamp(q, 0, 1);
  const base = Math.floor(pos);
  const rest = pos - base;
  const current = sortedValues[base];
  const next = sortedValues[Math.min(base + 1, sortedValues.length - 1)];
  return current + (next - current) * rest;
}

function formatLatentDemand(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return '0';

  if (numeric >= 1000000) return `${(numeric / 1000000).toFixed(1)}M`;
  if (numeric >= 1000) return `${(numeric / 1000).toFixed(1)}k`;
  if (numeric >= 100) return String(Math.round(numeric));
  return numeric.toFixed(1).replace(/\.0$/, '');
}

const BOROUGH_COLOR = {
  Manhattan:       '#0A84FF',
  Brooklyn:        '#30D158',
  Queens:          '#FF9F0A',
  Bronx:           '#BF5AF2',
  'Staten Island': '#5AC8FA',
  EWR:             '#FF453A',
};

function hasValidCoords(point) {
  return Number.isFinite(Number(point?.lat)) && Number.isFinite(Number(point?.lng));
}

// ── Taxi marker element ────────────────────────────────────────
function createTaxiEl() {
  const el = document.createElement('div');
  el.style.cssText = [
    'width:46px', 'height:46px', 'border-radius:50%',
    'background:linear-gradient(135deg,#0A84FF,#30D158)',
    'border:2.5px solid rgba(255,255,255,0.95)',
    'display:flex', 'align-items:center', 'justify-content:center',
    'font-size:22px',
    'box-shadow:0 0 0 6px rgba(10,132,255,0.22),0 4px 20px rgba(0,0,0,0.65)',
    'cursor:default', 'user-select:none',
    'animation:taxiPulse 2.4s ease-in-out infinite',
  ].join(';');
  el.textContent = '🚖';
  return el;
}

// ── Zone detail sheet ──────────────────────────────────────────
function ZoneSheet({ zone, onClose, onPickup }) {
  const { label, emoji } = demandLabel(zone.demand);
  const color      = demandColor(zone.demand);
  const boroughColor = BOROUGH_COLOR[zone.borough] || '#0A84FF';
  const TrendIcon  = zone.trend.startsWith('+') ? TrendingUp
                   : zone.trend.startsWith('-') ? TrendingDown : Minus;
  const latentDemand = Number(zone?.demandLatent ?? zone?.demand ?? 0);

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'tween', duration: 0.3, ease: [0.33, 1, 0.68, 1] }}
      style={{
        position: 'absolute', bottom: 90, left: 12, right: 12, zIndex: 35,
        background: 'rgba(14,14,16,0.99)',
        borderRadius: 28, overflow: 'hidden',
        boxShadow: '0 -4px 60px rgba(0,0,0,0.75), 0 0 0 0.5px rgba(84,84,88,0.45)',
        backdropFilter: 'blur(40px)', WebkitBackdropFilter: 'blur(40px)',
      }}
    >
      {/* colour accent bar */}
      <div style={{
        height: 4,
        background: `linear-gradient(90deg, ${color}, ${boroughColor})`,
      }} />

      <div style={{ padding: '16px 18px 18px' }}>
        {/* header row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          {/* icon badge */}
          <div style={{
            width: 48, height: 48, borderRadius: 16, flexShrink: 0,
            background: `${color}22`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 24, border: `1px solid ${color}33`,
          }}>
            {emoji}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.03em', color: '#fff', lineHeight: 1.25 }}>
              {zone.name}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 5, flexWrap: 'wrap' }}>
              <span style={{
                background: `${boroughColor}1a`, color: boroughColor,
                borderRadius: 8, padding: '2px 8px', fontSize: 11, fontWeight: 700,
              }}>
                {zone.borough}
              </span>
              <span style={{ fontSize: 11, color: 'rgba(235,235,245,0.38)' }}>
                TLC #{zone.locationId}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 32, height: 32, minHeight: 32, borderRadius: '50%',
              background: 'rgba(84,84,88,0.28)', border: 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'rgba(235,235,245,0.55)', cursor: 'pointer', flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        {/* demand bar */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 7 }}>
            <span style={{ fontSize: 12, color: 'rgba(235,235,245,0.45)', fontWeight: 600 }}>Demanda latente estimada</span>
            <span style={{ fontSize: 26, fontWeight: 900, color, letterSpacing: '-0.05em', lineHeight: 1 }}>
              {formatLatentDemand(latentDemand)}
            </span>
          </div>
          <div style={{
            height: 8, background: 'rgba(84,84,88,0.28)', borderRadius: 4, overflow: 'hidden',
          }}>
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${zone.demand}%` }}
              transition={{ duration: 0.7, ease: [0.34, 1.56, 0.64, 1] }}
              style={{
                height: '100%',
                background: `linear-gradient(90deg, ${color}bb, ${color})`,
                borderRadius: 4,
                boxShadow: `0 0 10px ${color}66`,
              }}
            />
          </div>
          <div style={{ marginTop: 6, fontSize: 11, color: 'rgba(235,235,245,0.42)' }}>
            Índice relativo IA: {Math.round(zone.demand)}/100
          </div>
        </div>

        {/* tags */}
        <div style={{ display: 'flex', gap: 7, marginBottom: 18, flexWrap: 'wrap' }}>
          <Tag color={color} bg={`${color}18`}>{label}</Tag>
          <Tag color="rgba(235,235,245,0.7)" bg="rgba(84,84,88,0.22)" icon={<TrendIcon size={11} />}>
            {zone.trend} vs ayer
          </Tag>
        </div>

        {/* CTA */}
        <button
          onClick={onPickup}
          className="pressable"
          style={{
            width: '100%', height: 52, minHeight: 52,
            background: `linear-gradient(135deg, ${color}ee, ${color}aa)`,
            border: 'none', borderRadius: 16,
            color: '#fff', fontWeight: 800, fontSize: 15,
            cursor: 'pointer', letterSpacing: '-0.01em',
            boxShadow: `0 4px 20px ${color}44`,
          }}
        >
          🚖 Registrar recogida aquí
        </button>
      </div>
    </motion.div>
  );
}

function Tag({ color, bg, icon, children }) {
  return (
    <span style={{
      background: bg, color,
      borderRadius: 20, padding: '5px 11px',
      fontSize: 12, fontWeight: 700,
      display: 'inline-flex', alignItems: 'center', gap: 4,
    }}>
      {icon}{children}
    </span>
  );
}

// ── Zone list side panel ───────────────────────────────────────
function ZoneListPanel({ isOpen, onClose, onSelectZone, zones, boroughs }) {
  const [query,      setQuery]      = useState('');
  const [activeBoro, setActiveBoro] = useState('Todas');
  const boroughTabs = useMemo(() => ['Todas', ...boroughs], [boroughs]);
  const normalizeText = useCallback(
    (value = '') => String(value)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, ''),
    []
  );

  const filtered = useMemo(() => {
    let list = zones;
    if (activeBoro !== 'Todas') list = list.filter(z => z.borough === activeBoro);
    if (query.trim()) {
      const q = normalizeText(query.trim());
      list = list.filter(z =>
        normalizeText(z.name || '').includes(q) ||
        normalizeText(z.borough || '').includes(q) ||
        String(z.locationId || '').includes(q)
      );
    }
    
    const uniqueMap = new Map();
    for (const z of list) {
      if (!uniqueMap.has(z.id)) {
        uniqueMap.set(z.id, z);
      }
    }
    
    return Array.from(uniqueMap.values()).sort(
      (a, b) => (Number(b.demandLatent ?? b.demand) - Number(a.demandLatent ?? a.demand))
    );
  }, [query, activeBoro, zones]);

  useEffect(() => {
    if (isOpen) { setQuery(''); setActiveBoro('Todas'); }
  }, [isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* backdrop */}
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
            style={{
              position: 'absolute', inset: 0, zIndex: 60,
              background: 'rgba(0,0,0,0.55)',
              backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
            }}
          />
          {/* panel */}
          <motion.div
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 280, damping: 32 }}
            style={{
              position: 'absolute', top: 0, right: 0, bottom: 0,
              width: '86%', maxWidth: 360, zIndex: 70,
              background: 'rgba(12,12,14,0.99)',
              display: 'flex', flexDirection: 'column',
              borderLeft: '0.5px solid rgba(84,84,88,0.4)',
              backdropFilter: 'blur(40px)', WebkitBackdropFilter: 'blur(40px)',
            }}
          >
            {/* header */}
            <div style={{
              padding: '20px 16px 12px',
              borderBottom: '0.5px solid rgba(84,84,88,0.3)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.03em', color: '#fff' }}>
                    Zonas NYC
                  </div>
                  <div style={{ fontSize: 11, color: 'rgba(235,235,245,0.38)', marginTop: 2 }}>
                    {zones.length} zonas TLC · {filtered.length} visibles
                  </div>
                </div>
                <button
                  onClick={onClose}
                  style={{
                    width: 32, height: 32, minHeight: 32, borderRadius: '50%',
                    background: 'rgba(84,84,88,0.28)', border: 'none',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'rgba(235,235,245,0.55)', cursor: 'pointer',
                  }}
                >
                  <X size={15} />
                </button>
              </div>

              {/* search */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8,
                background: 'rgba(44,44,46,0.85)',
                borderRadius: 13, padding: '9px 12px',
                border: '0.5px solid rgba(84,84,88,0.35)',
              }}>
                <Search size={14} color="rgba(235,235,245,0.35)" />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Buscar zona, borough o ID…"
                  style={{
                    flex: 1, background: 'transparent', border: 'none',
                    color: '#fff', fontSize: 14, fontFamily: 'inherit',
                  }}
                />
                {query && (
                  <button
                    onClick={() => setQuery('')}
                    style={{
                      background: 'none', border: 'none', cursor: 'pointer',
                      padding: 0, display: 'flex', color: 'rgba(235,235,245,0.35)',
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* borough tabs */}
            <div
              style={{
                display: 'flex', gap: 6, padding: '10px 16px',
                borderBottom: '0.5px solid rgba(84,84,88,0.25)',
                overflowX: 'auto', scrollbarWidth: 'none',
              }}
            >
              {boroughTabs.map(boro => {
                const active = activeBoro === boro;
                const c = boro === 'Todas' ? '#0A84FF' : (BOROUGH_COLOR[boro] || '#0A84FF');
                return (
                  <button
                    key={boro}
                    onClick={() => setActiveBoro(boro)}
                    style={{
                      flexShrink: 0, padding: '5px 12px', borderRadius: 20,
                      border: active ? `1px solid ${c}55` : '1px solid transparent',
                      background: active ? `${c}1e` : 'rgba(44,44,46,0.6)',
                      color: active ? c : 'rgba(235,235,245,0.45)',
                      fontSize: 12, fontWeight: active ? 700 : 500,
                      cursor: 'pointer', minHeight: 30,
                      transition: 'all 0.16s ease',
                    }}
                  >
                    {boro}
                  </button>
                );
              })}
            </div>

            {/* list */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px 28px' }} className="ios-scroll">
              {filtered.length === 0 ? (
                <div style={{
                  textAlign: 'center', color: 'rgba(235,235,245,0.28)',
                  padding: '60px 0', fontSize: 14,
                }}>
                  Sin resultados
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {filtered.map((zone, i) => {
                    const c  = demandColor(zone.demand);
                    const { emoji } = demandLabel(zone.demand);
                    const bc = BOROUGH_COLOR[zone.borough] || '#0A84FF';
                    return (
                      <motion.button
                        key={zone.id}
                        initial={{ opacity: 0, x: 16 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: Math.min(i * 0.015, 0.3), type: 'spring', stiffness: 400, damping: 34 }}
                        onClick={() => { onSelectZone(zone); onClose(); }}
                        className="pressable"
                        style={{
                          background: 'rgba(26,26,28,0.9)',
                          border: '0.5px solid rgba(84,84,88,0.2)',
                          borderLeft: `3px solid ${c}`,
                          borderRadius: 14, padding: '11px 12px',
                          display: 'flex', alignItems: 'center', gap: 10,
                          cursor: 'pointer', textAlign: 'left',
                          minHeight: 0, width: '100%',
                        }}
                      >
                        <div style={{
                          width: 32, height: 32, borderRadius: 10,
                          background: `${c}18`, flexShrink: 0,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 16,
                        }}>
                          {emoji}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{
                            fontWeight: 700, fontSize: 13, color: '#fff',
                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                          }}>
                            {zone.name}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
                            <span style={{ fontSize: 10, color: bc, fontWeight: 600 }}>{zone.borough}</span>
                            <span style={{ fontSize: 10, color: 'rgba(235,235,245,0.28)' }}>#{zone.locationId}</span>
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: 16, color: c, letterSpacing: '-0.03em' }}>
                            {formatLatentDemand(zone.demandLatent ?? zone.demand)}
                          </div>
                          <div style={{ fontSize: 10, color: 'rgba(235,235,245,0.3)' }}>
                            Índice {Math.round(zone.demand)}/100
                          </div>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

// ── Main component ─────────────────────────────────────────────
export default function MapView({
  position,
  accuracy,
  source,
  onOpenPickup,
  offerPreview = null,
  demandPredictions = null,
}) {
  const containerRef = useRef(null);
  const mapRef       = useRef(null);
  const markerRef    = useRef(null);
  const zonesRef     = useRef([]);
  const offerAnimationTimerRef = useRef(null);
  const lastOfferTripRef = useRef('');

  const { zones, boroughs } = useZones();
  const demandModel = useMemo(() => {
    if (!demandPredictions || typeof demandPredictions !== 'object') {
      return {
        zones,
        hasLiveDemand: false,
        scale: { p10: 0, p50: 0, p90: 0, max: 0 },
      };
    }

    const rawByZone = zones.map((zone) => {
      const locationId = Number(zone?.locationId);
      if (!Number.isInteger(locationId) || locationId < 1) {
        return 0;
      }
      const demand = Number(demandPredictions[String(locationId)]);
      return Number.isFinite(demand) ? Math.max(0, demand) : 0;
    });

    const sortedValues = rawByZone.slice().sort((a, b) => a - b);
    const p10 = quantile(sortedValues, 0.1);
    const p50 = quantile(sortedValues, 0.5);
    const p90 = quantile(sortedValues, 0.9);
    const max = sortedValues[sortedValues.length - 1] || 0;
    const spread = Math.max(1e-6, p90 - p10);
    const fallbackMax = Math.max(1, max);

    const normalizedZones = zones.map((zone, index) => {
      const demandLatent = rawByZone[index] || 0;

      let normalized = 0;
      if (max > 0) {
        if (p90 > p10 + 1e-6) {
          normalized = ((demandLatent - p10) / spread) * 100;
        } else {
          normalized = (demandLatent / fallbackMax) * 100;
        }
      }

      const demandIndex = Math.round(clamp(normalized, 0, 100));
      return {
        ...zone,
        demand: demandIndex,
        demandLatent,
      };
    });

    return {
      zones: normalizedZones,
      hasLiveDemand: true,
      scale: { p10, p50, p90, max },
    };
  }, [zones, demandPredictions]);

  const mergedZones = demandModel.zones;
  const hasLiveDemand = demandModel.hasLiveDemand;
  const demandScale = demandModel.scale;

  const [activeZone,   setActiveZone]   = useState(null);
  const [zoneListOpen, setZoneListOpen] = useState(false);
  const [mapReady,     setMapReady]     = useState(false);

  const pos = position || NYC;

  useEffect(() => {
    zonesRef.current = mergedZones;
  }, [mergedZones]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [pos.lng, pos.lat],
      zoom: 12.5, pitch: 40, bearing: -8,
      antialias: true,
      attributionControl: false,
      // no NavigationControl — we have our own buttons
    });
    mapRef.current = map;

    // taxi marker
    markerRef.current = new maplibregl.Marker({ element: createTaxiEl(), anchor: 'center' })
      .setLngLat([pos.lng, pos.lat])
      .addTo(map);

    map.on('load', () => {
      // 3-D buildings (best-effort)
      try {
        const style    = map.getStyle();
        const bldLayer = style.layers?.find(l => l['source-layer'] === 'building' || l.id?.includes('building'));
        const srcId    = bldLayer?.source || Object.keys(style.sources || {}).find(id => style.sources[id].type === 'vector') || 'composite';
        const srcLyr   = bldLayer?.['source-layer'] || 'building';
        map.addLayer({
          id: 'ns-3d-buildings', source: srcId, 'source-layer': srcLyr,
          type: 'fill-extrusion', minzoom: 13,
          paint: {
            'fill-extrusion-color': [
              'interpolate', ['linear'], ['get', 'height'],
              0, '#0a0a12', 50, '#14142e', 200, '#1a1a44',
            ],
            'fill-extrusion-height':  ['get', 'height'],
            'fill-extrusion-base':    ['get', 'min_height'],
            'fill-extrusion-opacity': 0.78,
          },
        });
      } catch (e) { /* 3D not available on this tile set */ }

      setMapReady(true);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mapReady || !mapRef.current || mergedZones.length === 0) return;

    const map = mapRef.current;
    const zonesGeoJSON = {
      type: 'FeatureCollection',
      features: mergedZones.map(z => ({
        type: 'Feature',
        properties: {
          id:     z.id,
          name:   z.name,
          demand: z.demand,
          demandLatent: Number(z.demandLatent ?? z.demand ?? 0),
          latentLabel: formatLatentDemand(z.demandLatent ?? z.demand),
          color:  demandColor(z.demand),
        },
        geometry: z.geometry || { type: 'Polygon', coordinates: [z.polygon] },
      })),
    };

    const existingSource = map.getSource('nyc-zones');
    if (existingSource && existingSource.setData) {
      existingSource.setData(zonesGeoJSON);
      return;
    }

    map.addSource('nyc-zones', { type: 'geojson', data: zonesGeoJSON });

    // Fill — opacity directly encodes demand intensity
    map.addLayer({
      id: 'nyc-zones-fill', type: 'fill', source: 'nyc-zones',
      paint: {
        'fill-color':   ['get', 'color'],
        // demand → opacity: cold zones barely visible, hot zones vivid
        'fill-opacity': [
          'interpolate', ['linear'], ['get', 'demand'],
          0,  0.04,
          30, 0.14,
          50, 0.32,
          68, 0.50,
          82, 0.64,
          100, 0.74,
        ],
      },
    });

    // Border — thicker/brighter for hot zones
    map.addLayer({
      id: 'nyc-zones-line', type: 'line', source: 'nyc-zones',
      paint: {
        'line-color': ['get', 'color'],
        'line-width': [
          'interpolate', ['linear'], ['get', 'demand'],
          0, 0.3, 45, 0.9, 70, 1.8, 100, 2.8,
        ],
        'line-opacity': [
          'interpolate', ['linear'], ['get', 'demand'],
          0, 0.15, 45, 0.55, 70, 0.85, 100, 1.0,
        ],
      },
    });

    // Latent demand label at high zoom
    map.addLayer({
      id: 'nyc-zones-label', type: 'symbol', source: 'nyc-zones', minzoom: 13.5,
      layout: {
        'text-field':          ['get', 'latentLabel'],
        'text-size':           11,
        'text-anchor':         'center',
        'text-allow-overlap':  false,
        'text-font':           ['Noto Sans Bold', 'Arial Unicode MS Bold'],
      },
      paint: {
        'text-color':        '#ffffff',
        'text-halo-color':   'rgba(0,0,0,0.9)',
        'text-halo-width':   1.5,
        'text-opacity': [
          'interpolate', ['linear'], ['get', 'demand'],
          0, 0.0, 50, 0.55, 70, 1.0,
        ],
      },
    });

    // click on zone
    map.on('click', 'nyc-zones-fill', (e) => {
      const props = e.features?.[0]?.properties;
      if (props) {
        const zone = zonesRef.current.find(z => z.id === props.id);
        if (zone) setActiveZone(zone);
      }
    });
    map.on('mouseenter', 'nyc-zones-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'nyc-zones-fill', () => { map.getCanvas().style.cursor = ''; });
  }, [mapReady, mergedZones]);

  useEffect(() => {
    if (!activeZone) return;
    const refreshed = mergedZones.find((zone) => zone.id === activeZone.id);
    if (!refreshed) return;
    if (refreshed.demand === activeZone.demand && refreshed.trend === activeZone.trend) return;
    setActiveZone(refreshed);
  }, [activeZone, mergedZones]);

  // keep marker synced with position
  useEffect(() => {
    markerRef.current?.setLngLat([pos.lng, pos.lat]);
  }, [pos.lng, pos.lat]);

  useEffect(() => {
    if (!mapRef.current || !mapReady) return;

    const map = mapRef.current;
    const hasOffer = Boolean(offerPreview && hasValidCoords(offerPreview.pickup) && hasValidCoords(offerPreview.destination));

    const removeOfferLayers = () => {
      if (map.getLayer('trip-offer-route-line')) map.removeLayer('trip-offer-route-line');
      if (map.getLayer('trip-offer-origin-point')) map.removeLayer('trip-offer-origin-point');
      if (map.getLayer('trip-offer-destination-point')) map.removeLayer('trip-offer-destination-point');
      if (map.getSource('trip-offer-route')) map.removeSource('trip-offer-route');
    };

    if (!hasOffer) {
      removeOfferLayers();
      if (offerAnimationTimerRef.current) {
        window.clearTimeout(offerAnimationTimerRef.current);
        offerAnimationTimerRef.current = null;
      }
      return;
    }

    const pickup = {
      lat: Number(offerPreview.pickup.lat),
      lng: Number(offerPreview.pickup.lng),
    };
    const destination = {
      lat: Number(offerPreview.destination.lat),
      lng: Number(offerPreview.destination.lng),
    };

    const routeGeoJson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { kind: 'route' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [pickup.lng, pickup.lat],
              [destination.lng, destination.lat],
            ],
          },
        },
        {
          type: 'Feature',
          properties: { kind: 'origin' },
          geometry: { type: 'Point', coordinates: [pickup.lng, pickup.lat] },
        },
        {
          type: 'Feature',
          properties: { kind: 'destination' },
          geometry: { type: 'Point', coordinates: [destination.lng, destination.lat] },
        },
      ],
    };

    const routeSource = map.getSource('trip-offer-route');
    if (routeSource && routeSource.setData) {
      routeSource.setData(routeGeoJson);
    } else {
      removeOfferLayers();
      map.addSource('trip-offer-route', { type: 'geojson', data: routeGeoJson });
      map.addLayer({
        id: 'trip-offer-route-line',
        type: 'line',
        source: 'trip-offer-route',
        filter: ['==', ['get', 'kind'], 'route'],
        paint: {
          'line-color': '#0A84FF',
          'line-width': 5,
          'line-opacity': 0.9,
          'line-blur': 0.25,
        },
      });
      map.addLayer({
        id: 'trip-offer-origin-point',
        type: 'circle',
        source: 'trip-offer-route',
        filter: ['==', ['get', 'kind'], 'origin'],
        paint: {
          'circle-radius': 7,
          'circle-color': '#30D158',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      });
      map.addLayer({
        id: 'trip-offer-destination-point',
        type: 'circle',
        source: 'trip-offer-route',
        filter: ['==', ['get', 'kind'], 'destination'],
        paint: {
          'circle-radius': 7,
          'circle-color': '#FF453A',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }

    const tripKey = String(offerPreview?.tripId || `${pickup.lat}-${pickup.lng}-${destination.lat}-${destination.lng}`);

    if (lastOfferTripRef.current !== tripKey) {
      lastOfferTripRef.current = tripKey;

      const bounds = new maplibregl.LngLatBounds();
      bounds.extend([pickup.lng, pickup.lat]);
      bounds.extend([destination.lng, destination.lat]);

      map.fitBounds(bounds, {
        padding: { top: 130, right: 60, bottom: 250, left: 60 },
        duration: 900,
        maxZoom: 14.8,
      });

      if (offerAnimationTimerRef.current) {
        window.clearTimeout(offerAnimationTimerRef.current);
      }

      offerAnimationTimerRef.current = window.setTimeout(() => {
        map.easeTo({
          center: [destination.lng, destination.lat],
          zoom: Math.max(map.getZoom(), 13.5),
          duration: 1100,
          pitch: 46,
        });
      }, 1250);
    }
  }, [mapReady, offerPreview]);

  useEffect(() => () => {
    if (offerAnimationTimerRef.current) {
      window.clearTimeout(offerAnimationTimerRef.current);
    }
  }, []);

  const handleCenter = useCallback(() => {
    mapRef.current?.flyTo({
      center: [pos.lng, pos.lat], zoom: 14,
      pitch: 40, bearing: -8, duration: 900,
    });
  }, [pos.lng, pos.lat]);

  const handleZoneSelect = useCallback((zone) => {
    setActiveZone(zone);
    mapRef.current?.flyTo({ center: zone.center, zoom: 14, pitch: 38, duration: 900 });
  }, []);

  const top3 = useMemo(
    () => mergedZones
      .slice()
      .sort((a, b) => Number(b.demandLatent ?? b.demand) - Number(a.demandLatent ?? a.demand))
      .slice(0, 3),
    [mergedZones]
  );

  const uiBlocked = zoneListOpen;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* map canvas */}
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />

      {/* ── Top-left: hot zones widget ───────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: mapReady && !uiBlocked ? 1 : 0, y: mapReady ? 0 : -12 }}
        transition={{ delay: 0.4, type: 'spring', stiffness: 380, damping: 30 }}
        style={{
          position: 'absolute', top: 14, left: 14, zIndex: 10,
          background: 'rgba(12,12,14,0.94)',
          backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
          borderRadius: 18, padding: '11px 14px',
          border: '0.5px solid rgba(84,84,88,0.32)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.45)',
          display: 'flex', flexDirection: 'column', gap: 6,
          pointerEvents: uiBlocked ? 'none' : 'auto',
        }}
      >
        <div style={{
          fontSize: 10, fontWeight: 700, color: 'rgba(235,235,245,0.38)',
          letterSpacing: '0.08em', textTransform: 'uppercase',
        }}>
          🔥 Demanda latente
        </div>
        {top3.map((z, i) => (
          <div key={z.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <motion.div
              animate={i === 0 ? { scale: [1, 1.45, 1], opacity: [1, 0.45, 1] } : {}}
              transition={{ repeat: Infinity, duration: 2.2, delay: i * 0.35 }}
              style={{
                width: 8, height: 8, borderRadius: '50%',
                background: demandColor(z.demand), flexShrink: 0,
                boxShadow: `0 0 7px ${demandColor(z.demand)}`,
              }}
            />
            <span style={{
              fontSize: 12, fontWeight: i === 0 ? 700 : 500,
              color: i === 0 ? '#fff' : 'rgba(235,235,245,0.52)',
              maxWidth: 112, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {z.name}
            </span>
            <span style={{
              fontSize: 12, fontWeight: 700, color: demandColor(z.demand),
              marginLeft: 'auto', paddingLeft: 6,
            }}>
              {formatLatentDemand(z.demandLatent ?? z.demand)}
            </span>
          </div>
        ))}
      </motion.div>

      {/* ── Top-right: GPS status ────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: mapReady && !uiBlocked ? 1 : 0, y: mapReady ? 0 : -12 }}
        transition={{ delay: 0.5 }}
        style={{
          position: 'absolute', top: 14, right: 14, zIndex: 10,
          background: 'rgba(12,12,14,0.94)',
          backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
          borderRadius: 20, padding: '7px 13px',
          border: `0.5px solid ${source === 'gps' ? 'rgba(48,209,88,0.35)' : 'rgba(84,84,88,0.35)'}`,
          fontSize: 11, fontWeight: 600,
          color: source === 'gps' ? '#30D158' : 'rgba(235,235,245,0.55)',
          pointerEvents: uiBlocked ? 'none' : 'auto',
        }}
      >
        {source === 'gps' ? '📡 GPS activo' : '📍 NYC demo'}
      </motion.div>

      {offerPreview && hasValidCoords(offerPreview.pickup) && hasValidCoords(offerPreview.destination) && (
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            position: 'absolute',
            top: 66,
            right: 14,
            zIndex: 12,
            borderRadius: 14,
            padding: '8px 10px',
            background: 'rgba(12,12,14,0.92)',
            border: '1px solid rgba(10,132,255,0.42)',
            color: '#fff',
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          Ruta del aviso activa
        </motion.div>
      )}

      {/* ── Right icon buttons ───────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: mapReady && !uiBlocked ? 1 : 0 }}
        transition={{ delay: 0.55 }}
        style={{
          position: 'absolute', right: 16, bottom: 160, zIndex: 10,
          display: 'flex', flexDirection: 'column', gap: 10,
          pointerEvents: uiBlocked ? 'none' : 'auto',
        }}
      >
        {/* Zones */}
        <button
          onClick={() => {
            setActiveZone(null);
            setZoneListOpen(true);
          }}
          aria-label="Ver zonas"
          className="pressable"
          style={{
            width: 44, height: 44, minHeight: 44, borderRadius: '50%',
            background: 'rgba(12,12,14,0.94)',
            backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
            border: '0.5px solid rgba(255,159,10,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 3px 16px rgba(0,0,0,0.5)', cursor: 'pointer',
          }}
        >
          <Layers size={18} color="#FF9F0A" />
        </button>

        {/* Center */}
        <button
          onClick={handleCenter}
          aria-label="Centrar mapa"
          className="pressable"
          style={{
            width: 44, height: 44, minHeight: 44, borderRadius: '50%',
            background: 'rgba(12,12,14,0.94)',
            backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
            border: '0.5px solid rgba(10,132,255,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 3px 16px rgba(0,0,0,0.5)', cursor: 'pointer',
          }}
        >
          <Crosshair size={18} color="#0A84FF" />
        </button>
      </motion.div>

      {/* ── Heat legend (bottom-left) ────────────────────────── */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: mapReady && !uiBlocked ? 1 : 0 }}
        transition={{ delay: 0.6 }}
        style={{
          position: 'absolute', bottom: 160, left: 14, zIndex: 10,
          background: 'rgba(12,12,14,0.94)',
          backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
          border: '0.5px solid rgba(84,84,88,0.3)',
          borderRadius: 16, padding: '10px 13px',
          pointerEvents: uiBlocked ? 'none' : 'auto',
        }}
      >
        <div style={{
          fontSize: 9, fontWeight: 700, letterSpacing: '0.09em',
          textTransform: 'uppercase', color: 'rgba(235,235,245,0.32)',
          marginBottom: 8,
        }}>
          Demanda latente IA
        </div>
        {[
          ['Alta', '#FF453A', hasLiveDemand ? `≥ ${formatLatentDemand(demandScale.p90)}` : 'Índice 82-100'],
          ['Media', '#FF9F0A', hasLiveDemand ? `~ ${formatLatentDemand(demandScale.p50)}` : 'Índice 62-81'],
          ['Baja', '#FFD60A', hasLiveDemand ? `~ ${formatLatentDemand(demandScale.p10)}` : 'Índice 42-61'],
          ['Mínima', '#30D158', hasLiveDemand ? '< p10' : 'Índice 0-41'],
        ].map(([lbl, c, hint]) => (
          <div key={lbl} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
            <div style={{
              width: 10, height: 10, borderRadius: 3,
              background: c, opacity: 0.88, flexShrink: 0,
            }} />
            <span style={{ fontSize: 11, color: 'rgba(235,235,245,0.58)', fontWeight: 500 }}>{lbl}</span>
            <span style={{ fontSize: 10, color: 'rgba(235,235,245,0.34)', marginLeft: 'auto' }}>{hint}</span>
          </div>
        ))}
        <div style={{ marginTop: 4, fontSize: 10, color: 'rgba(235,235,245,0.34)' }}>
          {hasLiveDemand
            ? `Máximo actual: ${formatLatentDemand(demandScale.max)}`
            : 'Escala relativa sin feed en tiempo real'}
        </div>
      </motion.div>

      {/* ── FAB — wrapper div centres it so Framer scale doesn't fight transform ── */}
      <div style={{
        position: 'absolute', bottom: 80,
        left: 0, right: 0, zIndex: 20,
        display: 'flex', justifyContent: 'center',
        pointerEvents: 'none',
        opacity: uiBlocked ? 0 : 1,
        transition: 'opacity 0.15s ease',
      }}>
        <motion.button
          initial={{ opacity: 0, scale: 0 }}
          animate={{ opacity: mapReady && !uiBlocked ? 1 : 0, scale: mapReady && !uiBlocked ? 1 : 0 }}
          transition={{ delay: 0.65, type: 'spring', stiffness: 320, damping: 26 }}
          className="fab pressable"
          onClick={onOpenPickup}
          aria-label="Registrar servicio"
          style={{ pointerEvents: 'auto' }}
        >
          <Plus size={27} color="#fff" strokeWidth={2.6} />
        </motion.button>
      </div>

      {/* zone detail sheet */}
      <AnimatePresence>
        {activeZone && (
          <ZoneSheet
            key={activeZone.id}
            zone={activeZone}
            onClose={() => setActiveZone(null)}
            onPickup={() => { setActiveZone(null); onOpenPickup(); }}
          />
        )}
      </AnimatePresence>

      {/* zone list panel */}
      <ZoneListPanel
        isOpen={zoneListOpen}
        onClose={() => setZoneListOpen(false)}
        onSelectZone={handleZoneSelect}
        zones={mergedZones}
        boroughs={boroughs}
      />
    </div>
  );
}
