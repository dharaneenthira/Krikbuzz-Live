import { calculateRunRate, formatOvers } from '../services/cricketEngine.js';

// In-memory match-scoped pub/sub.
// Structured behind publishBall/subscribe so Redis Pub/Sub can be plugged in
// for multi-instance deployments without changing callers.
const matchSubscribers = new Map();

export function subscribe(matchId, client) {
  if (!matchSubscribers.has(matchId)) {
    matchSubscribers.set(matchId, new Set());
  }
  matchSubscribers.get(matchId).add(client);
}

export function unsubscribe(matchId, client) {
  const subs = matchSubscribers.get(matchId);
  if (!subs) return;
  subs.delete(client);
  if (subs.size === 0) {
    matchSubscribers.delete(matchId);
  }
}

export function getSubscriberCount(matchId) {
  return matchSubscribers.get(matchId)?.size || 0;
}

export function formatBallPayload(row) {
  return {
    type: 'ball',
    seq: row.seq,
    matchId: row.match_id,
    innings: row.innings,
    over: row.over_number,
    ball: row.ball_number ?? row.ball_in_over,
    runs: row.total_runs,
    batsmanRuns: row.batsman_runs,
    extras: row.extras,
    extraType: row.extra_type,
    isWicket: row.is_wicket,
    wicketType: row.wicket_type,
    legalDelivery: row.legal_delivery ?? row.is_legal,
    batsman: row.batsman,
    bowler: row.bowler,
    commentary: row.commentary,
    totalRunsAfter: row.total_runs_after,
    wicketsAfter: row.wickets_after,
    legalBallsAfter: row.legal_balls_after,
    oversAfter: formatOvers(row.legal_balls_after),
    runRateAfter: calculateRunRate(row.total_runs_after, row.legal_balls_after),
    createdAt: row.created_at,
  };
}

export function sendBallToClient(client, payload) {
  if (client.readyState !== 1) return;
  if (payload.seq <= client.lastSentSeq) return;
  client.lastSentSeq = payload.seq;
  client.send(JSON.stringify(payload));
}

export function publishBall(matchId, payload) {
  const subs = matchSubscribers.get(matchId);
  if (!subs || subs.size === 0) return;

  for (const client of subs) {
    if (client.replaying) {
      client.buffer.push(payload);
    } else {
      sendBallToClient(client, payload);
    }
  }
}

export function publishEvent(matchId, eventPayload) {
  const subs = matchSubscribers.get(matchId);
  if (!subs || subs.size === 0) return;

  const serialized = JSON.stringify(eventPayload);
  for (const client of subs) {
    if (client.readyState === 1 && !client.replaying) {
      client.send(serialized);
    }
  }
}
