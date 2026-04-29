import { useState } from 'react';
import { updateUserAttributes } from 'aws-amplify/auth';
import { useUser } from '../context/UserContext.jsx';

export default function OnboardingScreen() {
  const { user, refreshSession } = useUser();
  const [fleetCode, setFleetCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const updateFleetId = async (nextFleetId) => {
    try {
      setSaving(true);
      setError('');

      await updateUserAttributes({
        userAttributes: {
          'custom:fleet_id': nextFleetId,
        },
      });

      await refreshSession(true);
    } catch (submitError) {
      setError(submitError?.message || 'No se pudo vincular la flota.');
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    const trimmedCode = fleetCode.trim();

    if (!trimmedCode) {
      setError('Introduce un código de flota válido.');
      return;
    }

    await updateFleetId(trimmedCode);
  };

  const onSetAutonomo = async () => {
    await updateFleetId('-1');
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: 'var(--bg)',
      }}
    >
      <form
        onSubmit={onSubmit}
        className="glass"
        style={{
          width: 'min(460px, 100%)',
          borderRadius: 16,
          padding: 24,
          border: '0.5px solid rgba(84,84,88,0.35)',
          color: 'var(--label)',
        }}
      >
        <h1 style={{ margin: 0, fontSize: 22 }}>Bienvenido/a</h1>
        <p style={{ color: 'var(--label2)', marginTop: 8 }}>
          Completa tu configuración para continuar. Usuario: {user?.email || 'sin email'}
        </p>

        <label htmlFor="fleet-code" style={{ display: 'block', marginTop: 16, fontSize: 14, fontWeight: 600 }}>
          Código de Flota
        </label>
        <input
          id="fleet-code"
          type="text"
          value={fleetCode}
          onChange={(event) => setFleetCode(event.target.value)}
          placeholder="Ej: FLEET-1001"
          style={{
            marginTop: 8,
            width: '100%',
            background: 'var(--bg2)',
            border: '1px solid rgba(84,84,88,0.35)',
            color: 'var(--label)',
            borderRadius: 12,
            padding: '10px 12px',
            fontSize: 14,
          }}
        />

        {error && (
          <div style={{ marginTop: 10, color: 'var(--red)', fontSize: 13 }}>
            {error}
          </div>
        )}

        <button
          className="pressable"
          type="submit"
          disabled={saving}
          style={{
            marginTop: 16,
            width: '100%',
            background: 'var(--blue)',
            color: 'white',
            border: 'none',
            borderRadius: 12,
            padding: '12px 14px',
            fontWeight: 700,
            cursor: saving ? 'not-allowed' : 'pointer',
            opacity: saving ? 0.7 : 1,
          }}
        >
          {saving ? 'Vinculando…' : 'Vincular Flota'}
        </button>

        <button
          className="pressable"
          type="button"
          disabled={saving}
          onClick={onSetAutonomo}
          style={{
            marginTop: 10,
            width: '100%',
            background: 'transparent',
            color: 'var(--label)',
            border: '1px solid rgba(84,84,88,0.35)',
            borderRadius: 12,
            padding: '12px 14px',
            fontWeight: 700,
            cursor: saving ? 'not-allowed' : 'pointer',
            opacity: saving ? 0.7 : 1,
          }}
        >
          Soy autónomo
        </button>
      </form>
    </div>
  );
}
