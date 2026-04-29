import { useMemo, useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Pagination } from 'swiper/modules';
import { Sparkles } from 'lucide-react';
import 'swiper/css';
import 'swiper/css/pagination';

const UI = {
  panel: 'linear-gradient(180deg, rgba(18,18,20,0.98), rgba(12,12,14,0.98))',
  card: 'linear-gradient(180deg, rgba(27,27,30,0.95), rgba(16,16,18,0.95))',
  border: 'rgba(84,84,88,0.28)',
  softLabel: 'rgba(235,235,245,0.58)',
};

const PERIODS = [
  { key: 'day', label: 'Día', multiplier: 1 },
  { key: 'week', label: 'Semana', multiplier: 6.2 },
  { key: 'month', label: 'Mes', multiplier: 27.5 },
  { key: 'year', label: 'Año', multiplier: 327 },
];

function formatMoney(value) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}

function formatHours(value) {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k h`;
  if (value >= 100) return `${Math.round(value)} h`;
  return `${value.toFixed(1)} h`;
}

function MetricScene({ emoji }) {
  return (
    <div
      style={{
        width: '100%',
        height: 230,
        borderRadius: 16,
        border: `1px solid ${UI.border}`,
        background: 'linear-gradient(180deg, rgba(255,255,255,0.03), rgba(255,255,255,0.01))',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <span style={{ fontSize: 108, lineHeight: 1 }}>{emoji}</span>
    </div>
  );
}

function SegmentedControl({ value, onChange }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, 1fr)',
        gap: 6,
        background: 'rgba(255,255,255,0.06)',
        border: `1px solid ${UI.border}`,
        borderRadius: 14,
        padding: 4,
      }}
    >
      {PERIODS.map((period) => {
        const isActive = value === period.key;
        return (
          <button
            key={period.key}
            type="button"
            onClick={() => onChange(period.key)}
            style={{
              minHeight: 34,
              border: 'none',
              borderRadius: 10,
              background: isActive
                ? 'linear-gradient(180deg, rgba(255,255,255,0.24), rgba(255,255,255,0.12))'
                : 'transparent',
              color: isActive ? '#fff' : 'rgba(235,235,245,0.66)',
              fontSize: 13,
              fontWeight: isActive ? 700 : 600,
              letterSpacing: '-0.01em',
              transition: 'all 0.2s ease',
              boxShadow: isActive ? '0 4px 16px rgba(0,0,0,0.28)' : 'none',
              cursor: 'pointer',
            }}
          >
            {period.label}
          </button>
        );
      })}
    </div>
  );
}

export default function StatsView({ todayPickups = 0, taxiId }) {
  const [periodKey, setPeriodKey] = useState('day');

  const selectedPeriod = PERIODS.find((p) => p.key === periodKey) || PERIODS[0];
  const basePickups = Math.max(todayPickups, 1);

  const metrics = useMemo(() => {
    const pickups = Math.round(basePickups * selectedPeriod.multiplier);
    const money = pickups * 16.8;
    const hours = Math.max(2.5, pickups * 0.72);

    return [
      {
        id: 'money',
        emoji: '💵',
        title: 'Ingresos estimados',
        value: formatMoney(money),
        sub: `${selectedPeriod.label.toLowerCase()} actual`,
      },
      {
        id: 'pickups',
        emoji: '🚕',
        title: 'Recogidas realizadas',
        value: `${pickups}`,
        sub: 'servicios completados',
      },
      {
        id: 'hours',
        emoji: '📅',
        title: 'Horas trabajadas',
        value: formatHours(hours),
        sub: 'tiempo de conducción',
      },
    ];
  }, [basePickups, selectedPeriod]);

  const today = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });

  return (
    <div className="min-h-full ios-scroll" style={{ height: '100%', overflowY: 'auto', background: 'var(--ios-bg)', padding: '16px 14px 94px' }}>
      <div
        style={{
          borderRadius: 24,
          border: `1px solid ${UI.border}`,
          background: 'radial-gradient(650px 180px at 15% -20%, rgba(10,132,255,0.2), transparent 60%), radial-gradient(640px 180px at 85% 0%, rgba(191,90,242,0.16), transparent 60%), linear-gradient(180deg, rgba(22,22,24,0.98), rgba(12,12,14,0.98))',
          boxShadow: '0 14px 34px rgba(0,0,0,0.36)',
          padding: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.02em' }}>Estadísticas</h1>
            <p style={{ color: UI.softLabel, fontSize: 12, marginTop: 4, textTransform: 'capitalize' }}>
              {taxiId} · {today}
            </p>
          </div>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              border: `1px solid ${UI.border}`,
              background: 'rgba(10,132,255,0.1)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Sparkles size={15} color="var(--blue)" />
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <span style={{ display: 'block', fontSize: 11, color: UI.softLabel, marginBottom: 6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Periodo
          </span>
          <SegmentedControl value={periodKey} onChange={setPeriodKey} />
        </div>

        <p style={{ marginBottom: 10, color: UI.softLabel, fontSize: 12, fontWeight: 600 }}>Desliza entre tarjetas para cambiar de métrica</p>

        <Swiper
          modules={[Pagination]}
          slidesPerView={1}
          spaceBetween={12}
          pagination={{ clickable: true }}
          grabCursor
          style={{ paddingBottom: 24 }}
        >
          {metrics.map((item) => (
            <SwiperSlide key={item.id}>
              <section
                style={{
                  minHeight: 396,
                  borderRadius: 20,
                  border: `1px solid ${UI.border}`,
                  background: 'linear-gradient(180deg, rgba(30,30,33,0.95), rgba(18,18,20,0.95))',
                  display: 'grid',
                  alignContent: 'start',
                  justifyItems: 'center',
                  textAlign: 'center',
                  padding: '14px 14px 20px',
                }}
              >
                <MetricScene emoji={item.emoji} />
                <h2 style={{ marginTop: 12, fontSize: 18, fontWeight: 700, letterSpacing: '-0.01em' }}>{item.title}</h2>
                <p style={{ fontSize: 38, fontWeight: 800, marginTop: 8, letterSpacing: '-0.02em' }}>{item.value}</p>
                <p style={{ fontSize: 13, color: UI.softLabel, marginTop: 5 }}>{item.sub}</p>
              </section>
            </SwiperSlide>
          ))}
        </Swiper>
      </div>
    </div>
  );
}
