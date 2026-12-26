const PROD_API_URL = 'https://krikbuzz-live-5wdb.onrender.com';
const PROD_WS_URL = 'wss://krikbuzz-live-5wdb.onrender.com/ws';

const rawApiBase =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? PROD_API_URL : '');

export const API_BASE = rawApiBase.replace(/\/$/, '');

export function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalizedPath}`;
}

export function getWsUrl(matchId = 'demo', since = 0) {
  const rawWs =
    import.meta.env.VITE_WS_URL ||
    (import.meta.env.PROD ? PROD_WS_URL : '');

  if (rawWs) {
    const base = rawWs.replace(/\/$/, '');
    const wsEndpoint = base.endsWith('/ws') ? base : `${base}/ws`;
    return `${wsEndpoint}?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}
