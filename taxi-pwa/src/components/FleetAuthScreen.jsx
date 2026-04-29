import { useMemo, useState } from 'react';
import {
  completeNewPasswordChallenge,
  signInFleetOwnerWithCredentials,
} from '../auth/cognitoAuth.js';

export default function FleetAuthScreen({ error, onAuthenticated }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [requiresNewPassword, setRequiresNewPassword] = useState(false);
  const [credentials, setCredentials] = useState({ username: '', password: '' });
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const displayError = useMemo(() => {
    if (message) return message;
    if (!error) return '';
    return 'Error de autenticación Fleet Owner. Reintenta el acceso.';
  }, [error, message]);

  const handleLogin = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage('');

    try {
      const response = await signInFleetOwnerWithCredentials(credentials);

      const signInStep = String(response?.nextStep?.signInStep || '').trim();
      if (signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
        setRequiresNewPassword(true);
        setMessage('Debes cambiar la contraseña antes de continuar.');
        return;
      }

      await onAuthenticated?.();
    } catch {
      setMessage('Usuario o contraseña de Fleet Owner inválidos.');
    } finally {
      setBusy(false);
    }
  };

  const handleNewPassword = async (event) => {
    event.preventDefault();
    setMessage('');

    if (newPassword.length < 8) {
      setMessage('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setMessage('Las contraseñas no coinciden.');
      return;
    }

    setBusy(true);
    try {
      const response = await completeNewPasswordChallenge({ newPassword });
      const signInStep = String(response?.nextStep?.signInStep || '').trim();
      if (signInStep && signInStep !== 'DONE') {
        setMessage(`Paso adicional requerido por Cognito: ${signInStep}`);
        return;
      }

      await onAuthenticated?.();
    } catch {
      setMessage('No se pudo actualizar la contraseña. Revisa la política de Cognito.');
    } finally {
      setBusy(false);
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
          'radial-gradient(1200px 600px at 30% -20%, rgba(10,132,255,0.22), transparent 60%), radial-gradient(800px 420px at 110% -10%, rgba(191,90,242,0.16), transparent 60%), var(--bg)',
        color: 'var(--label)',
      }}
    >
      <div
        className="glass"
        style={{
          width: 'min(480px, 100%)',
          padding: 24,
          borderRadius: 20,
          border: '0.5px solid rgba(84,84,88,0.35)',
        }}
      >
        <h1 style={{ fontWeight: 800, fontSize: 22, letterSpacing: '-0.02em' }}>Acceso Fleet Owner</h1>
        <p style={{ color: 'var(--label2)', marginTop: 8, lineHeight: 1.5 }}>
          Inicia sesión con las credenciales del dueño de flota.
        </p>

        {displayError && <div style={{ marginTop: 12, fontSize: 12, color: 'var(--red)' }}>{displayError}</div>}

        {!requiresNewPassword ? (
          <form onSubmit={handleLogin} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
            <input
              value={credentials.username}
              onChange={(e) => setCredentials((prev) => ({ ...prev, username: e.target.value }))}
              placeholder="Usuario o email"
              style={inputStyle}
            />
            <input
              value={credentials.password}
              onChange={(e) => setCredentials((prev) => ({ ...prev, password: e.target.value }))}
              placeholder="Contraseña"
              type="password"
              style={inputStyle}
            />
            <button className="pressable" disabled={busy} type="submit" style={primaryButtonStyle}>
              {busy ? 'Accediendo…' : 'Entrar como Fleet Owner'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleNewPassword} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
            <input
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nueva contraseña"
              type="password"
              style={inputStyle}
            />
            <input
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Repetir nueva contraseña"
              type="password"
              style={inputStyle}
            />
            <button className="pressable" disabled={busy} type="submit" style={primaryButtonStyle}>
              {busy ? 'Actualizando…' : 'Cambiar contraseña y continuar'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

const inputStyle = {
  width: '100%',
  borderRadius: 12,
  border: '1px solid rgba(84,84,88,0.35)',
  background: 'rgba(18,18,20,0.9)',
  color: '#fff',
  padding: '11px 12px',
  fontSize: 14,
};

const primaryButtonStyle = {
  width: '100%',
  background: 'var(--blue)',
  color: 'white',
  border: 'none',
  padding: '12px 16px',
  borderRadius: 12,
  fontWeight: 700,
  fontSize: 14,
};
