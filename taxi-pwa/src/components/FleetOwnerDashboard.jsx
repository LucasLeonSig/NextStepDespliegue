import { LogOut } from 'lucide-react';
import { motion } from 'framer-motion';
import FleetView from './FleetView.jsx';

export default function FleetOwnerDashboard({ user, onLogout }) {
  const fleetId = String(user?.rawClaims?.['custom:fleet_id'] || user?.fleetId || '').trim();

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
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, color: 'var(--label2)' }}>Fleet owner</div>
          <div style={{ fontWeight: 700, letterSpacing: '-0.02em', fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {user?.email || 'sin email'}
          </div>
          <div style={{ marginTop: 2, fontSize: 11, color: 'var(--label2)' }}>
            Fleet ID: {fleetId || 'SIN_FLEET_ID'}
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
            flexShrink: 0,
            transition: 'background 0.2s',
          }}
        >
          <LogOut size={14} /> Salir
        </motion.button>
      </header>

      <section
        style={{
          height: '100%',
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 62px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <FleetView user={user} />
      </section>
    </main>
  );
}
