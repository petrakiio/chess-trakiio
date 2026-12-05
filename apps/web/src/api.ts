let accessToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

function refreshAccessToken() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const response = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    });
    if (!response.ok) {
      accessToken = null;
      return false;
    }
    const data = await response.json() as { accessToken: string };
    accessToken = data.accessToken;
    return true;
  })().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !(typeof FormData !== 'undefined' && init.body instanceof FormData)
    && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  let response = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && retry && accessToken && await refreshAccessToken()) {
    return api<T>(path, init, false);
  }

  const data = await response.json().catch(() => ({})) as { message?: string } & T;
  if (!response.ok) {
    const message = Array.isArray(data.message) ? data.message.join(', ') : data.message;
    throw new Error(message || `Falha na requisição (${response.status})`);
  }
  return data;
}

export async function restoreSession() {
  return refreshAccessToken();
}
