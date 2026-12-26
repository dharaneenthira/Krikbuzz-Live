import { getStoredToken } from './auth';
import { apiUrl } from '../config/api';

function authHeaders() {
  const token = getStoredToken();
  return token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };
}

export async function submitPrediction(matchId, { innings, over, bucket }) {
  const res = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/predictions`), {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ innings, over, bucket }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to submit prediction');
  }
  return data.prediction;
}

export async function fetchMyPredictions(matchId = 'demo') {
  const res = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`), {
    headers: authHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load predictions');
  }
  return data.predictions || [];
}

export async function fetchMatchLeaderboard(matchId = 'demo') {
  const res = await fetch(
    apiUrl(`/api/matches/${encodeURIComponent(matchId)}/predictions/leaderboard`)
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load leaderboard');
  }
  return data.leaderboard || [];
}
