import { Amplify } from 'aws-amplify';

const appOrigin = window.location.origin;
const isDev = import.meta.env.DEV;
function getRequiredEnv(name) {
  const value = String(import.meta.env[name] || '').trim();
  if (!value) {
    const msg = `Falta la variable de entorno requerida: ${name}`;
    if (isDev) console.error(`[auth] ${msg}`);
  }
  return value;
}

function resolveRedirectUri(rawValue) {
  if (!rawValue || !String(rawValue).trim()) {
    return appOrigin;
  }

  try {
    const candidate = new URL(String(rawValue).trim());
    if (!isDev && candidate.protocol !== 'https:') {
      throw new Error('En producción, los redirects deben usar HTTPS');
    }
    return candidate.toString().replace(/\/$/, '');
  } catch {
    return appOrigin;
  }
}

function resolveScopes() {
  const rawScopes = import.meta.env.VITE_COGNITO_SCOPES || 'openid,email,profile,aws.cognito.signin.user.admin';
  return String(rawScopes)
    .split(',')
    .map((scope) => scope.trim())
    .filter(Boolean);
}

const redirectSignIn = resolveRedirectUri(import.meta.env.VITE_COGNITO_REDIRECT_SIGN_IN);
const redirectSignOut = resolveRedirectUri(import.meta.env.VITE_COGNITO_REDIRECT_SIGN_OUT);
const cognitoDomain = getRequiredEnv('VITE_COGNITO_DOMAIN');
const userPoolId = getRequiredEnv('VITE_COGNITO_USER_POOL_ID');
const userPoolClientId = getRequiredEnv('VITE_COGNITO_USER_POOL_CLIENT_ID');

const hasRequiredAuthEnv = Boolean(cognitoDomain && userPoolId && userPoolClientId);

const amplifyConfig = hasRequiredAuthEnv
  ? {
      Auth: {
        Cognito: {
          userPoolId,
          userPoolClientId,
          loginWith: {
            oauth: {
              domain: cognitoDomain,
              scopes: resolveScopes(),
              redirectSignIn: [redirectSignIn],
              redirectSignOut: [redirectSignOut],
              responseType: 'code',
            },
          },
        },
      },
    }
  : {};

if (!hasRequiredAuthEnv && isDev) {
  console.warn(
    '[auth] Faltan variables de Cognito (VITE_COGNITO_DOMAIN, VITE_COGNITO_USER_POOL_ID, VITE_COGNITO_USER_POOL_CLIENT_ID).',
  );
}

Amplify.configure(amplifyConfig);

export default amplifyConfig;
