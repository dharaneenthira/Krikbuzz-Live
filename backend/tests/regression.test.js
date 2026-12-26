import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import { shouldGenerateCommentary } from '../src/services/commentaryService.js';
import { executeWithRetry } from '../src/services/aiService.js';
import {
  lockPredictionsForOver,
  scorePredictionsForOver,
} from '../src/services/predictionService.js';

const mockBalls = Array.from({ length: 15 }, (_, i) => ({
  seq: i + 1,
  match_id: 'demo',
  cycle: 1,
  innings: 1,
  over_number: Math.floor(i / 6),
  ball_number: (i % 6) + 1,
  total_runs: 1,
  batsman_runs: 1,
  extras: 0,
  extra_type: null,
  is_wicket: false,
  wicket_type: null,
  legal_delivery: true,
  batsman: 'V. Kohli',
  bowler: 'M. Starc',
  commentary: `Ball ${i + 1}`,
  total_runs_after: i + 1,
  wickets_after: 0,
  legal_balls_after: i + 1,
  created_at: new Date().toISOString(),
}));

const cycleMatches = [{ id: 'demo', status: 'live', innings: 1, legal_balls: 0, cycle: 2 }];
const cycleDeliveries = [
  // Old cycle 1 already has over 0 deliveries
  { match_id: 'demo', cycle: 1, innings: 1, over_number: 0, total_runs: 12 },
];
const cyclePredictions = [];
let nextPredId = 1;

const mockClient = {
  query: jest.fn(async (sql, params = []) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.includes('FROM matches WHERE id = $1')) {
      return { rows: cycleMatches.filter((m) => m.id === params[0]) };
    }
    if (sql.includes('FROM deliveries') && sql.includes('cycle = $4') && sql.includes('LIMIT 1')) {
      const [matchId, innings, over, cycle] = params;
      return {
        rows: cycleDeliveries
          .filter(
            (d) =>
              d.match_id === matchId &&
              d.cycle === cycle &&
              d.innings === innings &&
              d.over_number === over
          )
          .slice(0, 1),
      };
    }
    if (sql.includes('INSERT INTO predictions')) {
      const [match_id, user_id, cycle, innings, over_number, bucket] = params;
      const pred = {
        id: nextPredId++,
        match_id,
        user_id,
        cycle,
        innings,
        over_number,
        bucket,
        actual_runs: null,
        points: 0,
        status: 'pending',
      };
      cyclePredictions.push(pred);
      return { rows: [pred] };
    }
    if (sql.includes("SET status = 'locked'")) {
      const [matchId, innings, over, cycle] = params;
      const locked = [];
      for (const p of cyclePredictions) {
        if (
          p.match_id === matchId &&
          p.cycle === cycle &&
          p.innings === innings &&
          p.over_number === over &&
          p.status === 'pending'
        ) {
          p.status = 'locked';
          locked.push(p);
        }
      }
      return { rows: locked };
    }
    if (sql.includes("status IN ('pending', 'locked')")) {
      const [matchId, innings, over, cycle] = params;
      return {
        rows: cyclePredictions.filter(
          (p) =>
            p.match_id === matchId &&
            p.cycle === cycle &&
            p.innings === innings &&
            p.over_number === over &&
            (p.status === 'pending' || p.status === 'locked')
        ),
      };
    }
    if (sql.includes('COALESCE(SUM(total_runs), 0)')) {
      const [matchId, innings, over, cycle] = params;
      const sum = cycleDeliveries
        .filter(
          (d) =>
            d.match_id === matchId &&
            d.cycle === cycle &&
            d.innings === innings &&
            d.over_number === over
        )
        .reduce((acc, d) => acc + d.total_runs, 0);
      return { rows: [{ actual_runs: sum }] };
    }
    if (sql.includes('SET actual_runs = $1')) {
      const [actual_runs, points, id] = params;
      const p = cyclePredictions.find((x) => x.id === id);
      if (p) {
        p.actual_runs = actual_runs;
        p.points = points;
        p.status = 'scored';
      }
      return { rows: p ? [p] : [] };
    }
    return { rows: [] };
  }),
  release: jest.fn(),
};

jest.unstable_mockModule('../src/config/db.js', () => ({
  query: jest.fn(async (sql, params = []) => {
    if (sql.includes('ORDER BY seq DESC') && sql.includes('LIMIT $2')) {
      const limit = params[1] ?? 12;
      return { rows: mockBalls.slice(-limit) };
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

const fanToken = jwt.sign(
  { id: 1, name: 'Fan1', email: 'fan1@example.com', role: 'fan' },
  env.jwtSecret
);

describe('Final Regression Suite (Issues 1-3 & AI Reliability)', () => {
  beforeEach(() => {
    cyclePredictions.length = 0;
    nextPredId = 1;
  });

  it('1. GET /api/matches/:id/balls?latest=true&limit=12 returns latest 12 balls in ascending order', async () => {
    const res = await request(app).get('/api/matches/demo/balls?latest=true&limit=12');
    expect(res.statusCode).toBe(200);
    expect(res.body.balls).toHaveLength(12);
    expect(res.body.balls[0].seq).toBe(4);
    expect(res.body.balls[11].seq).toBe(15);
  });

  it('2 & 3. Old-cycle deliveries do not block new-cycle predictions and duplicate scoring is prevented', async () => {
    const res = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(res.statusCode).toBe(201);

    // Cycle 2 scores 8 runs in over 0
    cycleDeliveries.push({ match_id: 'demo', cycle: 2, innings: 1, over_number: 0, total_runs: 8 });

    const locked = await lockPredictionsForOver(mockClient, 'demo', 1, 0, 2);
    expect(locked).toHaveLength(1);

    const scored1 = await scorePredictionsForOver(mockClient, 'demo', 1, 0, 2);
    expect(scored1).toHaveLength(1);
    expect(scored1[0].actual_runs).toBe(8);
    expect(scored1[0].points).toBe(10);

    const scored2 = await scorePredictionsForOver(mockClient, 'demo', 1, 0, 2);
    expect(scored2).toHaveLength(0);
  });

  it('4 & 5. Respects Retry-After delay on 429', async () => {
    let calls = 0;
    const start = Date.now();
    const res = await executeWithRetry(
      async () => {
        calls += 1;
        if (calls === 1) {
          const err = new Error('Groq API error (429)');
          err.status = 429;
          err.retryAfterMs = 120;
          throw err;
        }
        return 'OK';
      },
      { maxRetries: 1, baseDelayMs: 10 }
    );
    expect(res).toBe('OK');
    expect(Date.now() - start).toBeGreaterThanOrEqual(100);
  });

  it('10. Commentary throttling selects wickets, boundaries, and completed overs only', () => {
    expect(shouldGenerateCommentary({ is_wicket: true, batsman_runs: 0, legal_delivery: true, legal_balls_after: 1 })).toBe(true);
    expect(shouldGenerateCommentary({ is_wicket: false, batsman_runs: 4, legal_delivery: true, legal_balls_after: 2 })).toBe(true);
    expect(shouldGenerateCommentary({ is_wicket: false, batsman_runs: 6, legal_delivery: true, legal_balls_after: 3 })).toBe(true);
    expect(shouldGenerateCommentary({ is_wicket: false, batsman_runs: 1, legal_delivery: true, legal_balls_after: 6 })).toBe(true);
    expect(shouldGenerateCommentary({ is_wicket: false, batsman_runs: 1, legal_delivery: true, legal_balls_after: 2 })).toBe(false);
  });
});
