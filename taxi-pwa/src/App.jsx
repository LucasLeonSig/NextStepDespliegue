import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import AuthScreen from './components/AuthScreen.jsx';
import FleetAuthScreen from './components/FleetAuthScreen.jsx';
import ClientDashboard from './components/ClientDashboard.jsx';
import DriverDashboard from './components/DriverDashboard.jsx';
import FleetOwnerDashboard from './components/FleetOwnerDashboard.jsx';
import OnboardingScreen from './components/OnboardingScreen.jsx';
import { signIn, signOutByUser } from './auth/cognitoAuth.js';
import { useUser } from './context/UserContext.jsx';
import { warmupRealtimeSocket } from './services/api.js';

function PublicHome({ error }) {
  const [loginError, setLoginError] = useState('');
  const navigate = useNavigate();

  const handleWorkforceLogin = async () => {
    setLoginError('');
    try {
      await signIn();
    } catch {
      setLoginError('No se pudo abrir Cognito. Revisa las variables VITE_COGNITO_* y reinicia el servidor.');
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background:
          'radial-gradient(1200px 600px at 30% -20%, rgba(59, 130, 246, 0.15), transparent 60%), radial-gradient(800px 420px at 110% -10%, rgba(139, 92, 246, 0.15), transparent 60%), var(--bg)',
        color: 'var(--label)',
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        style={{
          width: 'min(420px, 100%)',
          padding: 32,
          borderRadius: 24,
          background: 'var(--glass-bg)',
          border: '1px solid var(--glass-bd)',
          backdropFilter: 'blur(32px)',
          boxShadow: '0 24px 48px rgba(0, 0, 0, 0.4)',
        }}
      >
        <h1 style={{ fontWeight: 800, fontSize: 26, letterSpacing: '-0.03em' }}>Acceso</h1>
        <p style={{ color: 'var(--label2)', marginTop: 8, lineHeight: 1.5 }}>
          Elige el tipo de acceso para continuar.
        </p>
        {(error || loginError) && (
          <div style={{ marginTop: 10, fontSize: 12, color: 'var(--red)' }}>
            {loginError || 'Error de autenticación. Reintenta el acceso.'}
          </div>
        )}

        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97 }}
          className="pressable"
          onClick={handleWorkforceLogin}
          style={{
            marginTop: 24,
            width: '100%',
            background: 'linear-gradient(135deg, var(--blue), #60a5fa)',
            color: 'white',
            border: 'none',
            padding: '14px 16px',
            borderRadius: 14,
            fontWeight: 700,
            fontSize: 15,
            boxShadow: '0 8px 20px rgba(59, 130, 246, 0.3)',
          }}
        >
          Acceso empleados
        </motion.button>

        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97 }}
          className="pressable"
          onClick={() => navigate('/fleet/auth')}
          style={{
            marginTop: 12,
            width: '100%',
            background: 'rgba(59, 130, 246, 0.1)',
            color: 'var(--blue)',
            border: '1px solid rgba(59, 130, 246, 0.3)',
            padding: '14px 16px',
            borderRadius: 14,
            fontWeight: 700,
            fontSize: 15,
          }}
        >
          Acceso dueño de flota
        </motion.button>

        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97 }}
          className="pressable"
          onClick={() => navigate('/clientes/auth')}
          style={{
            marginTop: 12,
            width: '100%',
            background: 'transparent',
            color: 'var(--label)',
            border: '1px solid var(--glass-bd)',
            padding: '14px 16px',
            borderRadius: 14,
            fontWeight: 700,
            fontSize: 15,
          }}
        >
          Acceso clientes
        </motion.button>
      </motion.div>
    </div>
  );
}

function PublicRoutes({ error, onAuthenticated }) {
  return (
    <Routes>
      <Route path="/" element={<PublicHome error={error} />} />
      <Route path="/clientes/auth" element={<AuthScreen error={error} onAuthenticated={onAuthenticated} />} />
      <Route path="/fleet/auth" element={<FleetAuthScreen error={error} onAuthenticated={onAuthenticated} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function RoleRouter() {
  const { user } = useUser();
  const handleLogout = async () => {
    try {
      await signOutByUser(user);
    } catch {
      // noop
    }
  };

  const role = String(user?.customRole || '').trim().toUpperCase();
  const fleetId = String(user?.fleetId || '').trim();
  const isDriverWithoutFleet = role === 'DRIVER' && (!fleetId || fleetId === '0');

  if (isDriverWithoutFleet) {
    return <OnboardingScreen />;
  }

  if (role === 'DRIVER') {
    return <DriverDashboard user={user} onLogout={handleLogout} />;
  }

  if (role === 'USUARIOS' || role === 'CLIENT' || role === 'CUSTOMER') {
    return <ClientDashboard user={user} onLogout={handleLogout} />;
  }

  if (role === 'FLEET_OWNER' || role === 'FLEET') {
    return <FleetOwnerDashboard user={user} onLogout={handleLogout} />;
  }

  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div>
        <div>Rol no reconocido: {role || 'sin rol'}</div>
        <div style={{ marginTop: 8, color: 'var(--label2)', fontSize: 13 }}>Contacta con soporte para revisar tus permisos.</div>
        <button
          className="pressable"
          onClick={handleLogout}
          style={{
            marginTop: 14,
            width: '100%',
            background: 'transparent',
            color: 'var(--label)',
            border: '1px solid rgba(84,84,88,0.35)',
            padding: '10px 14px',
            borderRadius: 12,
            fontWeight: 700,
            fontSize: 13,
          }}
        >
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RoleRouter />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  const { loading, user, error, refreshSession } = useUser();

  useEffect(() => {
    if (!user) return;

    const role = String(user?.customRole || '').trim().toUpperCase();
    const isClientRole = role === 'USUARIO' || role === 'USUARIOS' || role === 'CLIENT' || role === 'CUSTOMER';
    if (!isClientRole) return;

    warmupRealtimeSocket(role).catch((wsError) => {
      if (import.meta.env.DEV) {
        console.warn('[app-ws-debug] warmupRealtimeSocket failed', {
          message: wsError?.message,
          role,
          sub: user?.sub,
        });
      }
    });
  }, [user?.sub, user?.customRole]);

  if (loading) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--bg)',
          color: 'var(--label)',
          fontWeight: 600,
        }}
      >
        <motion.div
          animate={{ opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            padding: '12px 24px',
            background: 'var(--glass-bg)',
            border: '1px solid var(--glass-bd)',
            borderRadius: 20,
            backdropFilter: 'blur(10px)'
          }}
        >
          Cargando sesión…
        </motion.div>
      </div>
    );
  }

  if (!user) {
    return <PublicRoutes error={error} onAuthenticated={() => refreshSession(false)} />;
  }

  return <AppRoutes />;
}
