import { fetchAuthSession } from 'aws-amplify/auth';

function isLikelyJwt(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

function safeGetStorageValues(storage) {
  if (!storage) return [];
  try {
    const values = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key) continue;
      const value = storage.getItem(key);
      if (!value) continue;
      values.push({ key, value });
    }
    return values;
  } catch {
    return [];
  }
}

function readTokenFromBrowserStorage() {
  if (typeof window === 'undefined') return '';

  const allEntries = [
    ...safeGetStorageValues(window.localStorage),
    ...safeGetStorageValues(window.sessionStorage),
  ];

  const preferredKeyPatterns = [
    /idToken$/i,
    /accessToken$/i,
    /LastAuthUser$/i,
  ];

  const sorted = allEntries.sort((a, b) => {
    const aScore = preferredKeyPatterns.findIndex((r) => r.test(a.key));
    const bScore = preferredKeyPatterns.findIndex((r) => r.test(b.key));
    const normalizedA = aScore === -1 ? 99 : aScore;
    const normalizedB = bScore === -1 ? 99 : bScore;
    return normalizedA - normalizedB;
  });

  for (const entry of sorted) {
    if (isLikelyJwt(entry.value)) {
      return entry.value;
    }
  }

  return '';
}

export async function getJwtToken() {
  try {
    const session = await fetchAuthSession();
    const idToken = session?.tokens?.idToken?.toString();
    const accessToken = session?.tokens?.accessToken?.toString();
    if (idToken || accessToken) {
      return idToken || accessToken || '';
    }
  } catch {
    // fallback below
  }

  return readTokenFromBrowserStorage();
}

export function withBearer(token) {
  if (!token) return {};
  return { Authorization: `Bearer ${token}` };
}
