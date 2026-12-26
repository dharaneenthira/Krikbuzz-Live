import { apiUrl } from '../config/api';

export async function fetchMatches() {
  const res = await fetch(apiUrl('/api/matches'));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load matches');
  }
  return data.matches || [];
}

export async function fetchMatchBalls(matchId = 'demo', since = 0) {
  const res = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load deliveries');
  }
  return data.balls || [];
}

export async function fetchLatestBalls(matchId = 'demo', limit = 12) {
  const res = await fetch(
    apiUrl(`/api/matches/${encodeURIComponent(matchId)}/balls?latest=true&limit=${limit}`)
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load latest deliveries');
  }
  return data.balls || [];
}
