import { useState } from 'react';
import { motion, useMotionValue, animate } from 'framer-motion';
import { TrendingUp, CheckCircle, Cpu, ChevronUp } from 'lucide-react';

// ── Layout constants ──────────────────────────────────────────
// PEEK  = always-visible handle area (px). The tray is shifted
//         down by CONTENT when closed, so only PEEK is on screen.
// CONTENT = KPI section height. When closed, this part lives below
//           the viewport; dragging up reveals it.
const PEEK    = 58;   // handle bar + chevron label + padding
const CONTENT = 152;  // KPI cards + padding (must be fixed for y constraint)

export default function DashTray({ stats = {}, loading = false }) {
  const { todayEarnings = 0, todayServices = 0, aiAccuracy = 0 } = stats;
  const [isOpen, setIsOpen] = useState(false);

  // y = 0        → tray at natural bottom:0, fully visible (open)
  // y = CONTENT  → tray pushed down CONTENT px, only PEEK visible (closed)
  const y = useMotionValue(CONTENT);

  const openTray = () => {
    setIsOpen(true);
    animate(y, 0, { type: 'spring', stiffness: 280, damping: 34, mass: 0.9 });
  };
  const closeTray = () => {
    setIsOpen(false);
    animate(y, CONTENT, { type: 'spring', stiffness: 280, damping: 34, mass: 0.9 });
  };
  const toggle = () => (isOpen ? closeTray() : openTray());

  const handleDragEnd = (_, info) => {
    // velocity.y < 0 = dragging upward = open intent
    if (info.velocity.y < -150 || y.get() < CONTENT * 0.5) openTray();
    else closeTray();
  };

  return (
    <motion.div
      style={{
        y,
        position: 'absolute', bottom: 0, left: 0, right: 0,
        zIndex: 25,
        borderRadius: '26px 26px 0 0',
        background: 'linear-gradient(180deg, rgba(22,22,24,0.98), rgba(14,14,16,0.98))',
        backdropFilter: 'blur(40px) saturate(200%)',
        WebkitBackdropFilter: 'blur(40px) saturate(200%)',
        borderTop: '0.5px solid rgba(84,84,88,0.32)',
        boxShadow: '0 -10px 50px rgba(0,0,0,0.6)',
      }}
      drag="y"
      dragConstraints={{ top: 0, bottom: CONTENT }}
      dragElastic={0.06}
      dragMomentum={false}
      onDragEnd={handleDragEnd}
    >
      {/* ── Always-visible handle ─────────────────────────── */}
      <button
        onClick={toggle}
        aria-label={isOpen ? 'Ocultar resumen' : 'Ver resumen del día'}
        style={{
          width: '100%',
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          gap: 5, paddingTop: 14, paddingBottom: 10,
          background: 'transparent', border: 'none', cursor: 'pointer',
          minHeight: PEEK, touchAction: 'none',
        }}
      >
        {/* Pill */}
        <div style={{
          width: 42, height: 5,
          background: 'rgba(84,84,88,0.5)',
          borderRadius: 4,
        }} />
        {/* Label row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 3 }}>
          <motion.div
            animate={{ rotate: isOpen ? 180 : 0 }}
            transition={{ type: 'spring', stiffness: 280, damping: 30 }}
          >
            <ChevronUp size={12} color="rgba(235,235,245,0.45)" />
          </motion.div>
          <span style={{
            fontSize: 11, color: 'rgba(235,235,245,0.45)',
            letterSpacing: '0.07em', textTransform: 'uppercase', fontWeight: 600,
          }}>
            {isOpen ? 'Ocultar' : 'Resumen del día'}
          </span>
        </div>
      </button>

      {/* ── KPI row — fixed height keeps y-constraints predictable ── */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
        gap: 10, padding: '4px 14px 22px',
      }}>
        <KpiCard
          icon={<TrendingUp size={18} color="var(--green)" />}
          value={loading ? null : `$${todayEarnings}`}
          sub="ingresos" color="var(--green)"
        />
        <KpiCard
          icon={<CheckCircle size={18} color="var(--blue)" />}
          value={loading ? null : todayServices}
          sub="servicios" color="var(--blue)"
        />
        <KpiCard
          icon={<Cpu size={18} color="var(--purple)" />}
          value={loading ? null : `${aiAccuracy}%`}
          sub="precisión IA" color="var(--purple)"
        />
      </div>
    </motion.div>
  );
}

function KpiCard({ icon, value, sub, color }) {
  return (
    <div style={{
      background: 'linear-gradient(180deg, rgba(28,28,30,0.98), rgba(18,18,20,0.98))',
      borderRadius: 18,
      padding: '12px 10px 14px',
      display: 'flex', flexDirection: 'column', gap: 6,
      alignItems: 'center', textAlign: 'center',
      border: `0.5px solid ${color}26`,
      boxShadow: `0 10px 24px rgba(0,0,0,0.35)`,
    }}>
      <div style={{
        background: `${color}1a`, borderRadius: 12,
        padding: 8, display: 'flex',
        alignItems: 'center', justifyContent: 'center',
      }}>
        {icon}
      </div>
      {value === null ? (
        <div className="skeleton" style={{ width: 52, height: 24, borderRadius: 7 }} />
      ) : (
        <span style={{
          fontSize: 22, fontWeight: 800, color,
          lineHeight: 1, letterSpacing: '-0.04em',
        }}>
          {value}
        </span>
      )}
      <span style={{
        fontSize: 11, color: 'rgba(235,235,245,0.45)', fontWeight: 500,
        lineHeight: 1.2,
      }}>
        {sub}
      </span>
    </div>
  );
}
