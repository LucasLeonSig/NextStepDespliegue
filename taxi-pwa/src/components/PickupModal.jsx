import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Users, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';
import { postPickup } from '../services/api';

const PAX_OPTIONS = [1, 2, 3, 4, 5, 6];

export default function PickupModal({ isOpen, onClose, position, taxiId, onSuccess }) {
  const [passengers, setPassengers] = useState(1);
  const [status,     setStatus]     = useState('idle');
  const [errorMsg,   setErrorMsg]   = useState('');

  const handleSubmit = async () => {
    if (!position) {
      setErrorMsg('GPS no disponible — activa la localización para registrar un servicio.');
      setStatus('error');
      return;
    }
    setStatus('loading');
    try {
      await postPickup(taxiId, passengers, position.lat, position.lng);
      setStatus('success');
      if (onSuccess) onSuccess(passengers);
      setTimeout(() => {
        setStatus('idle');
        setPassengers(1);
        onClose(true);
      }, 1500);
    } catch (err) {
      console.error(err);
      setErrorMsg(err?.response?.data?.message || 'No se pudo conectar al servidor. Inténtalo de nuevo.');
      setStatus('error');
    }
  };

  const handleClose = () => {
    setStatus('idle');
    setPassengers(1);
    setErrorMsg('');
    onClose(false);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={handleClose}
            style={{
              position: 'fixed', inset: 0, zIndex: 1900,
              background: 'rgba(0,0,0,0.7)',
              backdropFilter: 'blur(10px)',
            }}
          />

          {/* Sheet */}
          <motion.div
            key="sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 280, damping: 34, mass: 0.9 }}
            style={{
              position: 'fixed', bottom: 0, left: 0, right: 0,
              zIndex: 2000,
              background: 'linear-gradient(180deg, rgba(22,22,24,0.99), rgba(14,14,16,0.99))',
              borderRadius: '30px 30px 0 0',
              padding: '0 20px',
              paddingBottom: 'max(2rem, env(safe-area-inset-bottom))',
              boxShadow: '0 -12px 90px rgba(0,0,0,0.75)',
              borderTop: '0.5px solid rgba(84,84,88,0.32)',
            }}
          >
            {/* Drag handle */}
            <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 12 }}>
              <div className="tray-handle" />
            </div>

            {/* Header */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '14px 0 20px',
            }}>
              <div>
                <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: '-0.04em' }}>🚖 Nuevo servicio</div>
                <div style={{ fontSize: 12, color: 'var(--label2)', marginTop: 3 }}>
                  Registra la recogida de pasajeros
                </div>
              </div>
              <button
                onClick={handleClose}
                style={{
                  background: 'rgba(44,44,46,0.9)', border: 'none', borderRadius: '50%',
                  width: 36, height: 36, minHeight: 36,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--label2)', cursor: 'pointer',
                  boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Passenger selector */}
            <div style={{ marginBottom: 24 }}>
              <div style={{
                fontSize: 13, fontWeight: 600, color: 'var(--label2)',
                textTransform: 'uppercase', letterSpacing: '0.06em',
                marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6,
              }}>
                <Users size={14} /> Pasajeros
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 8 }}>
                {PAX_OPTIONS.map(n => (
                  <motion.button
                    key={n}
                    onClick={() => setPassengers(n)}
                    whileTap={{ scale: 0.88 }}
                    style={{
                      minHeight: 52,
                      borderRadius: 14,
                      border: passengers === n
                        ? '2px solid var(--blue)'
                        : '1.5px solid rgba(84,84,88,0.32)',
                      background: passengers === n
                        ? 'linear-gradient(180deg, rgba(10,132,255,0.22), rgba(10,132,255,0.12))'
                        : 'rgba(36,36,38,0.95)',
                      color: passengers === n ? 'var(--blue)' : 'var(--label)',
                      fontWeight: 700, fontSize: 18,
                      cursor: 'pointer',
                      transition: 'background 0.15s, border-color 0.15s, color 0.15s',
                      boxShadow: passengers === n ? '0 8px 20px rgba(10,132,255,0.25)' : '0 6px 16px rgba(0,0,0,0.25)',
                    }}
                  >
                    {n}
                  </motion.button>
                ))}
              </div>
            </div>

            {/* Status feedback */}
            <AnimatePresence>
              {status === 'error' && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  style={{
                    background: 'rgba(255,69,58,0.15)',
                    border: '1px solid rgba(255,69,58,0.4)',
                    borderRadius: 14, padding: '12px 14px',
                    marginBottom: 16,
                    display: 'flex', alignItems: 'flex-start', gap: 10,
                    color: 'var(--red)', fontSize: 13,
                  }}
                >
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{errorMsg}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* CTA Button */}
            <motion.button
              onClick={status === 'idle' || status === 'error' ? handleSubmit : undefined}
              disabled={status === 'loading' || status === 'success'}
              whileTap={{ scale: 0.97 }}
              style={{
                width: '100%', minHeight: 60,
                borderRadius: 20, border: 'none',
                background: status === 'success'
                  ? 'linear-gradient(135deg, #30D158, #32D74B)'
                  : 'linear-gradient(135deg, #0A84FF, #5AC8FA)',
                color: '#fff', fontWeight: 800, fontSize: 17,
                cursor: status === 'loading' || status === 'success' ? 'default' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
                transition: 'all 0.3s ease',
                opacity: status === 'loading' ? 0.85 : 1,
                boxShadow: status === 'success'
                  ? '0 4px 24px rgba(48,209,88,0.4)'
                  : '0 6px 26px rgba(10,132,255,0.45)',
                letterSpacing: '-0.01em',
              }}
            >
              {status === 'loading' && (
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 0.75, ease: 'linear' }}
                >
                  <Loader2 size={22} />
                </motion.div>
              )}
              {status === 'success' && <CheckCircle size={22} />}
              {status === 'idle' || status === 'error'
                ? `Registrar ${passengers} pasajero${passengers > 1 ? 's' : ''}`
                : status === 'loading'
                  ? 'Guardando…'
                  : '¡Registrado!'}
            </motion.button>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
