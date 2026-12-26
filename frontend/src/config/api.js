export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getWsUrl(matchId = 'demo', since = 0) {
  const configuredWs = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '');
  if (configuredWs) {
    return `${configuredWs}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}
