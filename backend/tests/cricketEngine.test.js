import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import {
  applyDelivery,
  calculateRunRate,
  formatOvers,
} from '../src/services/cricketEngine.js';

jest.unstable_mockModule('../src/config/db.js', () => ({
  query: jest.fn(async (sql, params = []) => {
    if (sql.includes('FROM deliveries')) {
      const since = params[1] ?? 0;
      const all = [
        { seq: 1, match_id: 'demo', innings: 1, over_number: 0, ball_number: 1, total_runs: 4, batsman_runs: 4, extras: 0, extra_type: null, is_wicket: false, wicket_type: null, legal_delivery: true, batsman: 'R. Sharma', bowler: 'P. Cummins', commentary: 'Four!', total_runs_after: 4, wickets_after: 0, legal_balls_after: 1, created_at: new Date().toISOString() },
        { seq: 2, match_id: 'demo', innings: 1, over_number: 0, ball_number: 2, total_runs: 0, batsman_runs: 0, extras: 0, extra_type: null, is_wicket: true, wicket_type: 'bowled', legal_delivery: true, batsman: 'R. Sharma', bowler: 'P. Cummins', commentary: 'Out!', total_runs_after: 4, wickets_after: 1, legal_balls_after: 2, created_at: new Date().toISOString() },
      ];
      return { rows: all.filter((b) => b.seq > since) };
    }
    return { rows: [] };
  }),
  pool: {
    connect: jest.fn(),
    query: jest.fn(async () => ({ rows: [] })),
    end: jest.fn(),
  },
  testConnection: jest.fn(async () => true),
}));

const { default: request } = await import('supertest');
const { default: app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { startSimulator, stopSimulator, isSimulatorRunning } = await import(
  '../src/services/matchSimulator.js'
);

describe('Cricket Scoring Engine', () => {
  it('formats overs correctly (15 overs and 4 balls = 15.4)', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(94)).toBe('15.4');
  });

  it('calculates run rate accurately (125 runs in 15.4 overs = 7.98)', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(125, 94)).toBe(7.98);
  });

  it('handles wide and no-ball without incrementing legal balls', () => {
    const state = { totalRuns: 10, wickets: 1, legalBalls: 6, innings: 1, targetRuns: null };
    const afterWide = applyDelivery(state, {
      batsmanRuns: 0,
      extras: 1,
      extraType: 'wide',
      isWicket: false,
      legalDelivery: false,
    });
    expect(afterWide.totalRuns).toBe(11);
    expect(afterWide.legalBalls).toBe(6);
    expect(afterWide.overs).toBe('1.0');

    const afterNoBall = applyDelivery(afterWide, {
      batsmanRuns: 0,
      extras: 1,
      extraType: 'noball',
      isWicket: false,
      legalDelivery: false,
    });
    expect(afterNoBall.totalRuns).toBe(12);
    expect(afterNoBall.legalBalls).toBe(6);
  });

  it('handles bye and leg-bye by incrementing legal balls', () => {
    const state = { totalRuns: 10, wickets: 0, legalBalls: 5, innings: 1, targetRuns: null };
    const afterBye = applyDelivery(state, {
      batsmanRuns: 0,
      extras: 1,
      extraType: 'bye',
      isWicket: false,
      legalDelivery: true,
    });
    expect(afterBye.totalRuns).toBe(11);
    expect(afterBye.legalBalls).toBe(6);
    expect(afterBye.overs).toBe('1.0');
  });

  it('counts wickets and ends innings at 10 wickets', () => {
    const state = { totalRuns: 120, wickets: 9, legalBalls: 80, innings: 1, targetRuns: null };
    const afterWicket = applyDelivery(state, {
      batsmanRuns: 0,
      extras: 0,
      extraType: null,
      isWicket: true,
      legalDelivery: true,
    });
    expect(afterWicket.wickets).toBe(10);
    expect(afterWicket.inningsEnded).toBe(true);
  });
});

describe('Matches API & Simulator Control', () => {
  afterEach(() => {
    stopSimulator('test-match');
  });

  it('returns balls with seq > since in ascending order', async () => {
    const res = await request(app).get('/api/matches/demo/balls?since=1');
    expect(res.statusCode).toBe(200);
    expect(res.body.balls).toHaveLength(1);
    expect(res.body.balls[0].seq).toBe(2);
    expect(res.body.balls[0].isWicket).toBe(true);
  });

  it('prevents duplicate simulator loops', async () => {
    const first = await startSimulator('test-match', 60000);
    expect(first.started).toBe(true);
    expect(isSimulatorRunning('test-match')).toBe(true);

    const second = await startSimulator('test-match', 60000);
    expect(second.started).toBe(false);
  });

  it('enforces JWT and admin role on POST /api/matches/:id/simulate', async () => {
    const noAuth = await request(app).post('/api/matches/test-match/simulate');
    expect(noAuth.statusCode).toBe(401);

    const fanToken = jwt.sign(
      { id: 2, name: 'Fan', email: 'fan@example.com', role: 'fan' },
      env.jwtSecret,
      { expiresIn: '1h' }
    );
    const fanRes = await request(app)
      .post('/api/matches/test-match/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanRes.statusCode).toBe(403);

    const adminToken = jwt.sign(
      { id: 1, name: 'Admin', email: 'admin@krikbuzz.live', role: 'admin' },
      env.jwtSecret,
      { expiresIn: '1h' }
    );
    const adminRes = await request(app)
      .post('/api/matches/test-match/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.body.started).toBe(true);
  });
});
