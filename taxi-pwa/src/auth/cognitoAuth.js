import {
  confirmSignUp,
  confirmSignIn as amplifyConfirmSignIn,
  fetchAuthSession,
  resendSignUpCode,
  signIn as amplifySignIn,
  signInWithRedirect,
  signOut as amplifySignOut,
  signUp,
} from 'aws-amplify/auth';
import { Amplify } from 'aws-amplify';

function requireEnv(name) {
  const value = String(import.meta.env[name] || '').trim();
  if (!value) {
    const msg = `Falta la variable de entorno requerida: ${name}`;
    if (import.meta.env.DEV) console.error(`[auth] ${msg}`);
    throw new Error(msg);
  }
  return value;
}

const CLIENT_COGNITO_CLIENT_ID = requireEnv('VITE_CLIENT_COGNITO_CLIENT_ID');
const WORKFORCE_COGNITO_CLIENT_ID = requireEnv('VITE_COGNITO_USER_POOL_CLIENT_ID');
const FLEET_OWNER_COGNITO_CLIENT_ID = requireEnv('VITE_FLEET_OWNER_COGNITO_CLIENT_ID');
const USER_POOL_ID = requireEnv('VITE_COGNITO_USER_POOL_ID');
const COGNITO_DOMAIN = requireEnv('VITE_COGNITO_DOMAIN');
const WORKFORCE_REDIRECT_SIGN_IN = String(import.meta.env.VITE_COGNITO_REDIRECT_SIGN_IN || '').trim();
const FLEET_OWNER_ISSUER_URL = requireEnv('VITE_FLEET_OWNER_COGNITO_ISSUER_URL');
const CLIENT_REDIRECT_URL = String(import.meta.env.VITE_CLIENT_COGNITO_REDIRECT_URL || '').trim();
const CLIENT_ISSUER_URL = String(import.meta.env.VITE_CLIENT_COGNITO_ISSUER_URL || '').trim();
const WORKFORCE_REDIRECT_SIGN_OUT = String(import.meta.env.VITE_COGNITO_REDIRECT_SIGN_OUT || '').trim();
const CLIENT_SCOPES = String(import.meta.env.VITE_COGNITO_SCOPES || 'openid,email,profile,aws.cognito.signin.user.admin')
  .split(',')
  .map((scope) => scope.trim())
  .filter(Boolean);

function sanitizeRedirectUri(raw, fallback = '') {
  const value = String(raw || '').trim();
  if (!value) return fallback;
  try {
    return new URL(value).toString().replace(/\/$/, '');
  } catch {
    return fallback;
  }
}

function reconfigureAuthClient(userPoolClientId, redirectSignIn, redirectSignOut) {
  if (!USER_POOL_ID || !userPoolClientId) return;

  const signInUrl = sanitizeRedirectUri(redirectSignIn, typeof window !== 'undefined' ? window.location.origin : '');
  const signOutUrl = sanitizeRedirectUri(redirectSignOut, signInUrl);

  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: USER_POOL_ID,
        userPoolClientId,
        ...(COGNITO_DOMAIN
          ? {
              loginWith: {
                oauth: {
                  domain: COGNITO_DOMAIN,
                  scopes: CLIENT_SCOPES,
                  redirectSignIn: signInUrl ? [signInUrl] : [],
                  redirectSignOut: signOutUrl ? [signOutUrl] : [],
                  responseType: 'code',
                },
              },
            }
          : {}),
      },
    },
  });
}

function clearAuthStorage() {
  if (typeof window === 'undefined') return;

  const purge = (storage) => {
    if (!storage) return;
    const keys = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key) continue;
      if (/CognitoIdentityServiceProvider|amplify|LastAuthUser|auth_portal|client_issuer_url/i.test(key)) {
        keys.push(key);
      }
    }
    keys.forEach((key) => storage.removeItem(key));
  };

  purge(window.localStorage);
  purge(window.sessionStorage);
}

function redirectAfterLogout() {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem('auth_portal');
  window.sessionStorage.removeItem('client_issuer_url');
  window.location.assign('/');
}

function resolveHostedUiDomain() {
  const rawDomain = String(import.meta.env.VITE_COGNITO_DOMAIN || '').trim();
  if (!rawDomain) {
    throw new Error('Falta VITE_COGNITO_DOMAIN para construir el login de clientes');
  }
  if (rawDomain.startsWith('http://') || rawDomain.startsWith('https://')) {
    return rawDomain.replace(/\/$/, '');
  }
  return `https://${rawDomain.replace(/\/$/, '')}`;
}

export function signIn() {
  reconfigureAuthClient(WORKFORCE_COGNITO_CLIENT_ID, WORKFORCE_REDIRECT_SIGN_IN, WORKFORCE_REDIRECT_SIGN_OUT);
  return signInWithRedirect();
}

export function signInFleetOwner() {
  const domain = resolveHostedUiDomain();
  const redirectSignIn = sanitizeRedirectUri(
    WORKFORCE_REDIRECT_SIGN_IN,
    typeof window !== 'undefined' ? window.location.origin : '',
  );

  const authorizeUrl = new URL('/oauth2/authorize', domain);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', FLEET_OWNER_COGNITO_CLIENT_ID);
  authorizeUrl.searchParams.set('redirect_uri', redirectSignIn);
  authorizeUrl.searchParams.set('scope', CLIENT_SCOPES.join(' '));
  authorizeUrl.searchParams.set('identity_provider', 'COGNITO');

  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem('auth_portal', 'fleet_owner');
    window.sessionStorage.setItem('client_issuer_url', FLEET_OWNER_ISSUER_URL);
    window.location.assign(authorizeUrl.toString());
  }
}

export function signInWithCredentials({ username, password }) {
  reconfigureAuthClient(CLIENT_COGNITO_CLIENT_ID, CLIENT_REDIRECT_URL, CLIENT_REDIRECT_URL);
  return amplifySignIn({
    username: String(username || '').trim(),
    password,
  });
}

export function signInFleetOwnerWithCredentials({ username, password }) {
  reconfigureAuthClient(FLEET_OWNER_COGNITO_CLIENT_ID, WORKFORCE_REDIRECT_SIGN_IN, WORKFORCE_REDIRECT_SIGN_OUT);
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem('auth_portal', 'fleet_owner');
    window.sessionStorage.setItem('client_issuer_url', FLEET_OWNER_ISSUER_URL);
  }
  return amplifySignIn({
    username: String(username || '').trim(),
    password,
  });
}

export function completeNewPasswordChallenge({ newPassword }) {
  return amplifyConfirmSignIn({
    challengeResponse: String(newPassword || ''),
  });
}

export function signUpWithProfile({ preferredUsername, email, name, password }) {
  reconfigureAuthClient(CLIENT_COGNITO_CLIENT_ID, CLIENT_REDIRECT_URL, CLIENT_REDIRECT_URL);
  const normalizedPreferred = String(preferredUsername || '').trim();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedName = String(name || '').trim();

  return signUp({
    username: normalizedPreferred,
    password,
    options: {
      userAttributes: {
        preferred_username: normalizedPreferred,
        email: normalizedEmail,
        name: normalizedName,
      },
      autoSignIn: true,
    },
  });
}

export function confirmSignUpCode({ username, code }) {
  reconfigureAuthClient(CLIENT_COGNITO_CLIENT_ID, CLIENT_REDIRECT_URL, CLIENT_REDIRECT_URL);
  return confirmSignUp({
    username: String(username || '').trim(),
    confirmationCode: String(code || '').trim(),
  });
}

export function resendCode({ username }) {
  reconfigureAuthClient(CLIENT_COGNITO_CLIENT_ID, CLIENT_REDIRECT_URL, CLIENT_REDIRECT_URL);
  return resendSignUpCode({ username: String(username || '').trim() });
}

export function signInClient() {
  const domain = resolveHostedUiDomain();
  const authorizeUrl = new URL('/oauth2/authorize', domain);

  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', CLIENT_COGNITO_CLIENT_ID);
  authorizeUrl.searchParams.set('redirect_uri', CLIENT_REDIRECT_URL);
  authorizeUrl.searchParams.set('scope', 'openid email profile aws.cognito.signin.user.admin');
  authorizeUrl.searchParams.set('identity_provider', 'COGNITO');

  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem('auth_portal', 'client');
    window.sessionStorage.setItem('client_issuer_url', CLIENT_ISSUER_URL);
    window.location.assign(authorizeUrl.toString());
  }
}

export function signOut() {
  return amplifySignOut();
}

export function signOutWorkforce() {
  reconfigureAuthClient(WORKFORCE_COGNITO_CLIENT_ID, WORKFORCE_REDIRECT_SIGN_IN, WORKFORCE_REDIRECT_SIGN_OUT);
  if (WORKFORCE_REDIRECT_SIGN_OUT) {
    return amplifySignOut({ oauth: { redirectUrl: WORKFORCE_REDIRECT_SIGN_OUT } });
  }
  return amplifySignOut();
}

export function signOutClient() {
  reconfigureAuthClient(CLIENT_COGNITO_CLIENT_ID, CLIENT_REDIRECT_URL, CLIENT_REDIRECT_URL);
  if (CLIENT_REDIRECT_URL) {
    return amplifySignOut({ oauth: { redirectUrl: CLIENT_REDIRECT_URL } });
  }
  return amplifySignOut();
}

export async function signOutByUser(user) {
  const role = String(user?.customRole || '').trim().toUpperCase();
  const clientId = String(user?.rawClaims?.client_id || user?.rawClaims?.aud || '').trim();
  const authPortal = typeof window !== 'undefined' ? String(window.sessionStorage.getItem('auth_portal') || '').trim() : '';
  const isClientRole = role === 'USUARIOS' || role === 'CLIENT' || role === 'CUSTOMER' || role === 'USUARIO';
  const isClientApp = Boolean(CLIENT_COGNITO_CLIENT_ID && clientId === CLIENT_COGNITO_CLIENT_ID);
  const isClientPortal = authPortal === 'client';

  try {
    if (isClientRole || isClientApp || isClientPortal) {
      await signOutClient();
    } else {
      await signOutWorkforce();
    }
    clearAuthStorage();
    redirectAfterLogout();
    return;
  } catch {
    try {
      await amplifySignOut({ global: false });
    } catch {
      // noop
    }
    clearAuthStorage();
    redirectAfterLogout();
  }
}

export function getAuthSession(options) {
  return fetchAuthSession(options);
}

export async function getUser() {
  try {
    const session = await fetchAuthSession();
    const idPayload = session?.tokens?.idToken?.payload || {};
    const accessPayload = session?.tokens?.accessToken?.payload || {};
    const merged = { ...accessPayload, ...idPayload };

    if (!merged?.sub) {
      return null;
    }

    const exp = Number(merged?.exp || 0);
    const nowSeconds = Math.floor(Date.now() / 1000);

    return {
      profile: merged,
      expired: exp > 0 ? exp <= nowSeconds : false,
    };
  } catch {
    return null;
  }
}
