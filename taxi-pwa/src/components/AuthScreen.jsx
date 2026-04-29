import { useMemo, useState } from 'react';
import {
  confirmSignUpCode,
  resendCode,
  signInWithCredentials,
  signUpWithProfile,
} from '../auth/cognitoAuth.js';

const initialRegister = {
  preferredUsername: '',
  email: '',
  name: '',
  password: '',
  confirmPassword: '',
};

export default function AuthScreen({ error, onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [loginData, setLoginData] = useState({ username: '', password: '' });
  const [registerData, setRegisterData] = useState(initialRegister);
  const [confirmUsername, setConfirmUsername] = useState('');
  const [confirmCode, setConfirmCode] = useState('');

  const displayError = useMemo(() => {
    if (message) return message;
    if (!error) return '';
    return 'Error de autenticación. Reintenta el acceso.';
  }, [error, message]);

  const handleCredentialsLogin = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('auth_portal', 'client');
      }
      await signInWithCredentials(loginData);
      await onAuthenticated?.();
    } catch {
      setMessage('Usuario o contraseña inválidos.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (event) => {
    event.preventDefault();
    setMessage('');

    if (registerData.password.length < 8) {
      setMessage('La contraseña debe tener al menos 8 caracteres.');
      return;
    }

    if (registerData.password !== registerData.confirmPassword) {
      setMessage('Las contraseñas no coinciden.');
      return;
    }

    setBusy(true);
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('auth_portal', 'client');
      }
      await signUpWithProfile(registerData);
      setConfirmUsername(registerData.preferredUsername);
      setMode('confirm');
      setMessage('Cuenta creada. Introduce el código de verificación enviado por email.');
    } catch(error) {
    
        setMessage(`Error: ${error.message}`);
      //setMessage('No se pudo crear la cuenta. Revisa los datos.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (event) => {
    event.preventDefault();
    if (!confirmUsername || !confirmCode) {
      setMessage('Introduce usuario y código de verificación.');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      await confirmSignUpCode({ username: confirmUsername, code: confirmCode });
      setMode('login');
      setLoginData((prev) => ({ ...prev, username: confirmUsername }));
      setMessage('Cuenta verificada. Ya puedes iniciar sesión.');
    } catch(error) {
        
        setMessage(error.message);
      //setMessage('Código inválido o expirado.');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (!confirmUsername) {
      setMessage('Indica el usuario para reenviar código.');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      await resendCode({ username: confirmUsername });
      setMessage('Código reenviado. Revisa tu correo.');
    } catch {
      setMessage('No se pudo reenviar el código.');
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
        <h1 style={{ fontWeight: 800, fontSize: 22, letterSpacing: '-0.02em' }}>Acceso</h1>
        <p style={{ color: 'var(--label2)', marginTop: 8, lineHeight: 1.5 }}>
          Portal de clientes: inicia sesión o crea tu usuario con Cognito.
        </p>

        {displayError && <div style={{ marginTop: 12, fontSize: 12, color: 'var(--red)' }}>{displayError}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}>
          <button className="pressable" onClick={() => setMode('login')} style={tabStyle(mode === 'login')}>
            Iniciar sesión
          </button>
          <button className="pressable" onClick={() => setMode('register')} style={tabStyle(mode === 'register')}>
            Crear usuario
          </button>
        </div>

        {mode === 'login' && (
          <form onSubmit={handleCredentialsLogin} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
            <input value={loginData.username} onChange={(e) => setLoginData((p) => ({ ...p, username: e.target.value }))} placeholder="Usuario o email" style={inputStyle} />
            <input value={loginData.password} onChange={(e) => setLoginData((p) => ({ ...p, password: e.target.value }))} placeholder="Contraseña" type="password" style={inputStyle} />
            <button className="pressable" disabled={busy} type="submit" style={primaryButtonStyle}>
              {busy ? 'Accediendo…' : 'Entrar'}
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
            <input value={registerData.preferredUsername} onChange={(e) => setRegisterData((p) => ({ ...p, preferredUsername: e.target.value }))} placeholder="preferred_username" style={inputStyle} />
            <input value={registerData.email} onChange={(e) => setRegisterData((p) => ({ ...p, email: e.target.value }))} placeholder="email" type="email" style={inputStyle} />
            <input value={registerData.name} onChange={(e) => setRegisterData((p) => ({ ...p, name: e.target.value }))} placeholder="name" style={inputStyle} />
            <input value={registerData.password} onChange={(e) => setRegisterData((p) => ({ ...p, password: e.target.value }))} placeholder="Contraseña" type="password" style={inputStyle} />
            <input value={registerData.confirmPassword} onChange={(e) => setRegisterData((p) => ({ ...p, confirmPassword: e.target.value }))} placeholder="Repetir contraseña" type="password" style={inputStyle} />
            <button className="pressable" disabled={busy} type="submit" style={primaryButtonStyle}>
              {busy ? 'Creando…' : 'Crear cuenta'}
            </button>
          </form>
        )}

        {mode === 'confirm' && (
          <form onSubmit={handleConfirm} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
            <input value={confirmUsername} onChange={(e) => setConfirmUsername(e.target.value)} placeholder="preferred_username" style={inputStyle} />
            <input value={confirmCode} onChange={(e) => setConfirmCode(e.target.value)} placeholder="Código de confirmación" style={inputStyle} />
            <button className="pressable" disabled={busy} type="submit" style={primaryButtonStyle}>
              {busy ? 'Verificando…' : 'Confirmar cuenta'}
            </button>
            <button className="pressable" disabled={busy} type="button" onClick={handleResend} style={secondaryButtonStyle}>
              Reenviar código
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

const secondaryButtonStyle = {
  width: '100%',
  background: 'transparent',
  color: 'var(--label)',
  border: '1px solid rgba(84,84,88,0.35)',
  padding: '11px 14px',
  borderRadius: 12,
  fontWeight: 700,
  fontSize: 13,
};

function tabStyle(active) {
  return {
    background: active ? 'rgba(10,132,255,0.2)' : 'rgba(84,84,88,0.16)',
    border: active ? '1px solid rgba(10,132,255,0.5)' : '1px solid rgba(84,84,88,0.24)',
    color: active ? 'var(--blue)' : 'var(--label2)',
    minHeight: 40,
    borderRadius: 10,
    fontWeight: 700,
    fontSize: 13,
  };
}
