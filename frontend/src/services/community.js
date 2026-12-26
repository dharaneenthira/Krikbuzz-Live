import { getStoredToken } from './auth';
import { apiUrl } from '../config/api';

function authHeaders() {
  const token = getStoredToken();
  return token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };
}

export async function fetchCommentary(matchId = 'demo') {
  const res = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/commentary`));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to load commentary');
  return data;
}

export async function fetchChatMessages(matchId = 'demo') {
  const res = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/chat`));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to load chat');
  return data.messages || [];
}

export async function sendChatMessage(matchId = 'demo', text) {
  const res = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/chat`), {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ text }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to send message');
  return data.message;
}

export async function askMatchQuestion(matchId = 'demo', question) {
  const res = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/ask`), {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ question }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'AI assistant is unavailable');
  return data;
}
