import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';

const UserContext = createContext(null);
const isDev = import.meta.env.DEV;
const WORKFORCE_CLIENT_ID = String(import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID || '').trim();
const FLEET_OWNER_CLIENT_ID = String(import.meta.env.VITE_FLEET_OWNER_COGNITO_CLIENT_ID || '').trim();
const CLIENT_CLIENT_ID = String(import.meta.env.VITE_CLIENT_COGNITO_CLIENT_ID || '').trim();

function normalizeGroups(groupsClaim) {
  if (!groupsClaim) return [];
  return Array.isArray(groupsClaim) ? groupsClaim : [groupsClaim];
}

function getPayloadFromToken(token) {
  return token?.payload || {};
}

function resolveRole(payload, groups) {
  const tokenClientId = String(payload?.client_id || payload?.aud || '').trim();

  if (tokenClientId && tokenClientId === FLEET_OWNER_CLIENT_ID) {
    return {
      role: 'FLEET_OWNER',
      source: 'client_id_fleet_owner',
      diagnostics: { groups, tokenClientId },
    };
  }

  if (tokenClientId && tokenClientId === WORKFORCE_CLIENT_ID) {
    return {
      role: 'DRIVER',
      source: 'client_id_workforce',
      diagnostics: { groups, tokenClientId },
    };
  }

  if (tokenClientId && tokenClientId === CLIENT_CLIENT_ID) {
    return {
      role: 'USUARIOS',
      source: 'client_id_client',
      diagnostics: { groups, tokenClientId },
    };
  }

  if (groups.includes('DRIVER')) {
    return {
      role: 'DRIVER',
      source: 'group_DRIVER_fallback',
      diagnostics: { groups, tokenClientId },
    };
  }

  if (groups.includes('FLEET') || groups.includes('FLEET_OWNER')) {
    return {
      role: 'FLEET_OWNER',
      source: 'group_FLEET_fallback',
      diagnostics: { groups, tokenClientId },
    };
  }

  if (groups.includes('USUARIO') || groups.includes('USUARIOS') || groups.includes('CLIENT') || groups.includes('CUSTOMER')) {
    return {
      role: 'USUARIOS',
      source: 'group_USUARIO_fallback',
      diagnostics: { groups, tokenClientId },
    };
  }

  return {
    role: 'USUARIOS',
    source: 'default_usuario',
    diagnostics: { groups, tokenClientId },
  };
}

function mapSessionToUser(session) {
  const idPayload = getPayloadFromToken(session?.tokens?.idToken);
  const accessPayload = getPayloadFromToken(session?.tokens?.accessToken);
  const mergedPayload = { ...accessPayload, ...idPayload };

  if (!mergedPayload.sub) return null;

  const groups = normalizeGroups(mergedPayload['cognito:groups']).map((group) => String(group).trim().toUpperCase());
  const roleResolution = resolveRole(mergedPayload, groups);
  const role = roleResolution?.role || null;
  const fleetId = role !== 'USUARIOS' && mergedPayload['custom:fleet_id'] != null
    ? String(mergedPayload['custom:fleet_id']).trim()
    : null;

  const mappedUser = {
    sub: mergedPayload.sub,
    email: mergedPayload.email,
    name: mergedPayload.name,
    groups,
    customRole: role,
    fleetId,
    roleSource: roleResolution?.source || 'unresolved',
    roleDiagnostics: roleResolution?.diagnostics || {},
    rawClaims: mergedPayload,
  };

  if (isDev) {
    console.info('[auth-debug] user role mapping', {
      sub: mappedUser.sub,
      email: mappedUser.email,
      customRole: mappedUser.customRole,
      roleSource: mappedUser.roleSource,
      fleetId: mappedUser.fleetId,
      groups: mappedUser.groups,
      roleDiagnostics: mappedUser.roleDiagnostics,
    });
  }

  return mappedUser;
}
export function UserProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [error, setError] = useState(null);

  const refreshSession = useCallback(async (forceRefresh = false) => {
    try {
      setError(null);
      const session = await fetchAuthSession({ forceRefresh });
      const nextUser = mapSessionToUser(session);
      setUser(nextUser);
      return nextUser;
    } catch (sessionError) {
      if (isDev) {
        console.error('[auth-debug] refreshSession failed', {
          message: sessionError?.message,
          stack: sessionError?.stack,
        });
      }
      setUser(null);
      setError(sessionError);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession(true);
  }, [refreshSession]);

  const value = useMemo(
    () => ({
      loading,
      user,
      error,
      refreshSession,
    }),
    [loading, user, error, refreshSession],
  );

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useUser() {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser debe usarse dentro de UserProvider');
  }
  return context;
}
