import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import {
  calculatePredictionPoints,
  getBucketForRuns,
  lockPredictionsForOver,
  scorePredictionsForOver,
} from '../src/services/predictionService.js';

const mockMatches = [{ id: 'demo', status: 'live', innings: 1, legal_balls: 12 }]; // over 2
const mockDeliveries = [
  { match_id: 'demo', innings: 1, over_number: 2, total_runs: 4 },
  { match_id: 'demo', innings: 1, over_number: 3, total_runs: 4 },
  { match_id: 'demo', innings: 1, over_number: 3, total_runs: 1 }, // wide/extra
  { match_id: 'demo', innings: 1, over_number: 3, total_runs: 2 }, // bye/runs -> total 7
];
const mockPredictions = [];
const mockUsers = [
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' },
];
let nextPredId = 1;

const mockClient = {
  query: jest.fn(async (sql, params = []) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.includes('FROM matches WHERE id = $1')) {
      return { rows: mockMatches.filter((m) => m.id === params[0]) };
    }
    if (sql.includes('FROM deliveries') && sql.includes('LIMIT 1')) {
      const [matchId, innings, over] = params;
      return {
        rows: mockDeliveries
          .filter((d) => d.match_id === matchId && d.innings === innings && d.over_number === over)
          .slice(0, 1),
      };
    }
    if (sql.includes('INSERT INTO predictions')) {
      const [match_id, user_id, innings, over_number, bucket] = params;
      if (
        mockPredictions.some(
          (p) =>
            p.user_id === user_id &&
            p.match_id === match_id &&
            p.innings === innings &&
            p.over_number === over_number
        )
      ) {
        const err = new Error('duplicate');
        err.code = '23505';
        throw err;
      }
      const pred = {
        id: nextPredId++,
        match_id,
        user_id,
        innings,
        over_number,
        bucket,
        actual_runs: null,
        points: 0,
        status: 'pending',
        created_at: new Date().toISOString(),
        locked_at: null,
        scored_at: null,
      };
      mockPredictions.push(pred);
      return { rows: [pred] };
    }
    if (sql.includes("SET status = 'locked'")) {
      const [matchId, innings, over] = params;
      const locked = [];
      for (const p of mockPredictions) {
        if (p.match_id === matchId && p.innings === innings && p.over_number === over && p.status === 'pending') {
          p.status = 'locked';
          p.locked_at = new Date().toISOString();
          locked.push(p);
        }
      }
      return { rows: locked };
    }
    if (sql.includes("status IN ('pending', 'locked')")) {
      const [matchId, innings, over] = params;
      return {
        rows: mockPredictions.filter(
          (p) =>
            p.match_id === matchId &&
            p.innings === innings &&
            p.over_number === over &&
            (p.status === 'pending' || p.status === 'locked')
        ),
      };
    }
    if (sql.includes('COALESCE(SUM(total_runs), 0)')) {
      const [matchId, innings, over] = params;
      const sum = mockDeliveries
        .filter((d) => d.match_id === matchId && d.innings === innings && d.over_number === over)
        .reduce((acc, d) => acc + d.total_runs, 0);
      return { rows: [{ actual_runs: sum }] };
    }
    if (sql.includes('SET actual_runs = $1')) {
      const [actual_runs, points, id] = params;
      const p = mockPredictions.find((x) => x.id === id);
      if (p) {
        p.actual_runs = actual_runs;
        p.points = points;
        p.status = 'scored';
        p.scored_at = new Date().toISOString();
      }
      return { rows: p ? [p] : [] };
    }
    return { rows: [] };
  }),
  release: jest.fn(),
};

jest.unstable_mockModule('../src/config/db.js', () => ({
  query: jest.fn(async (sql, params = []) => {
    if (sql.includes('FROM predictions p') && sql.includes('WHERE p.match_id = $1')) {
      const matchId = params[0];
      const map = new Map();
      for (const p of mockPredictions.filter((x) => x.match_id === matchId)) {
        const u = mockUsers.find((usr) => usr.id === p.user_id);
        const cur = map.get(p.user_id) || { username: u?.name || 'User', total_points: 0, predictions_count: 0 };
        cur.total_points += p.points;
        cur.predictions_count += 1;
        map.set(p.user_id, cur);
      }
      const rows = [...map.values()].sort(
        (a, b) => b.total_points - a.total_points || a.username.localeCompare(b.username)
      );
      return { rows };
    }
    if (sql.includes('FROM predictions p')) {
      const map = new Map();
      for (const p of mockPredictions) {
        const u = mockUsers.find((usr) => usr.id === p.user_id);
        const cur = map.get(p.user_id) || { username: u?.name || 'User', total_points: 0, predictions_count: 0 };
        cur.total_points += p.points;
        cur.predictions_count += 1;
        map.set(p.user_id, cur);
      }
      const rows = [...map.values()].sort(
        (a, b) => b.total_points - a.total_points || a.username.localeCompare(b.username)
      );
      return { rows };
    }
    return { rows: [] };
  }),
  pool: {
    connect: jest.fn(async () => mockClient),
    query: jest.fn(),
    end: jest.fn(),
  },
  testConnection: jest.fn(async () => true),
}));

const { default: request } = await import('supertest');
const { default: app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');

const aliceToken = jwt.sign({ id: 1, name: 'Alice', email: 'alice@example.com', role: 'fan' }, env.jwtSecret);
const bobToken = jwt.sign({ id: 2, name: 'Bob', email: 'bob@example.com', role: 'fan' }, env.jwtSecret);

describe('Phase 5: Prediction System & Leaderboard', () => {
  beforeEach(() => {
    mockPredictions.length = 0;
    nextPredId = 1;
  });

  it('calculates exact (10), adjacent (3), and incorrect (0) points accurately', () => {
    expect(getBucketForRuns(0)).toBe('0-5');
    expect(getBucketForRuns(7)).toBe('6-10');
    expect(getBucketForRuns(14)).toBe('11+');

    expect(calculatePredictionPoints('6-10', 7)).toBe(10);
    expect(calculatePredictionPoints('0-5', 7)).toBe(3);
    expect(calculatePredictionPoints('11+', 7)).toBe(3);
    expect(calculatePredictionPoints('0-5', 14)).toBe(0);
  });

  it('enforces auth (401), bucket validation (400), duplicate (409), and started-over rejection (400)', async () => {
    const unauth = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 4, bucket: '6-10' });
    expect(unauth.statusCode).toBe(401);

    const badBucket = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ innings: 1, over: 4, bucket: '99+' });
    expect(badBucket.statusCode).toBe(400);

    const startedOver = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
    expect(startedOver.statusCode).toBe(400);

    const valid = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ innings: 1, over: 4, bucket: '6-10' });
    expect(valid.statusCode).toBe(201);

    const dup = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ innings: 1, over: 4, bucket: '0-5' });
    expect(dup.statusCode).toBe(409);
  });

  it('locks predictions, scores once including extras, and ranks match & overall leaderboards', async () => {
    // Alice predicts 6-10 (exact for 7 runs = 10 pts), Bob predicts 0-5 (adjacent = 3 pts)
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ innings: 1, over: 3, bucket: '6-10' });

    // Remove over 3 from deliveries temporarily? No, over 3 is in mockDeliveries, so use over 4 for API and test locking/scoring on over 3 directly
    mockPredictions.push({
      id: nextPredId++,
      match_id: 'demo',
      user_id: 1,
      innings: 1,
      over_number: 3,
      bucket: '6-10',
      actual_runs: null,
      points: 0,
      status: 'pending',
    });
    mockPredictions.push({
      id: nextPredId++,
      match_id: 'demo',
      user_id: 2,
      innings: 1,
      over_number: 3,
      bucket: '0-5',
      actual_runs: null,
      points: 0,
      status: 'pending',
    });

    const locked = await lockPredictionsForOver(mockClient, 'demo', 1, 3);
    expect(locked).toHaveLength(2);

    const scoredFirst = await scorePredictionsForOver(mockClient, 'demo', 1, 3);
    expect(scoredFirst).toHaveLength(2);
    expect(scoredFirst[0].actual_runs).toBe(7); // 4 + 1 (wide) + 2 (bye)
    expect(scoredFirst[0].points).toBe(10);
    expect(scoredFirst[1].points).toBe(3);

    // Calling scorePredictionsForOver again must not duplicate scoring
    const scoredSecond = await scorePredictionsForOver(mockClient, 'demo', 1, 3);
    expect(scoredSecond).toHaveLength(0);

    const matchBoard = await request(app).get('/api/matches/demo/predictions/leaderboard');
    expect(matchBoard.statusCode).toBe(200);
    expect(matchBoard.body.leaderboard[0]).toMatchObject({
      rank: 1,
      username: 'Alice',
      total_points: 10,
      predictions_count: 1,
    });
    expect(matchBoard.body.leaderboard[1]).toMatchObject({
      rank: 2,
      username: 'Bob',
      total_points: 3,
      predictions_count: 1,
    });

    const overallBoard = await request(app).get('/api/leaderboard');
    expect(overallBoard.statusCode).toBe(200);
    expect(overallBoard.body.leaderboard).toHaveLength(2);
  });

  it('verifies bucket boundaries (5, 6, 10, 11) and zero-point + tie-break leaderboard', async () => {
    expect(getBucketForRuns(5)).toBe('0-5');
    expect(getBucketForRuns(6)).toBe('6-10');
    expect(getBucketForRuns(10)).toBe('6-10');
    expect(getBucketForRuns(11)).toBe('11+');

    // Both Alice and Bob have 0 points; Alice must rank #1 before Bob
    mockPredictions.push(
      { id: 1, match_id: 'demo', user_id: 2, innings: 1, over_number: 5, bucket: '11+', actual_runs: 2, points: 0, status: 'scored' },
      { id: 2, match_id: 'demo', user_id: 1, innings: 1, over_number: 5, bucket: '11+', actual_runs: 2, points: 0, status: 'scored' }
    );

    const board = await request(app).get('/api/leaderboard');
    expect(board.statusCode).toBe(200);
    expect(board.body.leaderboard[0]).toMatchObject({ rank: 1, username: 'Alice', total_points: 0 });
    expect(board.body.leaderboard[1]).toMatchObject({ rank: 2, username: 'Bob', total_points: 0 });
  });

  it('broadcasts WebSocket prediction events without affecting ball sequence ordering', async () => {
    const { publishEvent, subscribe, unsubscribe } = await import('../src/sockets/broadcaster.js');
    const sent = [];
    const fakeClient = {
      readyState: 1,
      replaying: false,
      lastSentSeq: 5,
      send: (msg) => sent.push(JSON.parse(msg)),
    };

    subscribe('demo', fakeClient);
    publishEvent('demo', { type: 'prediction_locked', matchId: 'demo', innings: 1, over: 3, count: 1 });
    publishEvent('demo', { type: 'prediction_scored', matchId: 'demo', innings: 1, over: 3, actualRuns: 7, count: 1 });
    publishEvent('demo', { type: 'leaderboard_updated', matchId: 'demo' });
    unsubscribe('demo', fakeClient);

    expect(sent.map((e) => e.type)).toEqual([
      'prediction_locked',
      'prediction_scored',
      'leaderboard_updated',
    ]);
    expect(fakeClient.lastSentSeq).toBe(5);
  });
});
