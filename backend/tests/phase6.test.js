import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const mockCommentary = [];
const mockChat = [];
let nextChatId = 1;
let aiShouldFail = false;
let moderationShouldFail = false;

jest.unstable_mockModule('../src/config/db.js', () => ({
  query: jest.fn(async (sql, params = []) => {
    if (sql.includes('SELECT id, title, batting_team, bowling_team FROM matches')) {
      return { rows: [{ id: 'demo', title: 'India vs Australia', batting_team: 'India', bowling_team: 'Australia' }] };
    }
    if (sql.includes('SELECT * FROM matches WHERE id = $1')) {
      return {
        rows: [{
          id: 'demo',
          title: 'India vs Australia - T20 Live',
          status: 'live',
          innings: 1,
          batting_team: 'India',
          bowling_team: 'Australia',
          total_runs: 42,
          wickets: 1,
          legal_balls: 24,
          target_runs: null,
        }],
      };
    }
    if (sql.includes('INSERT INTO commentary')) {
      const [match_id, delivery_seq, commentary, provider] = params;
      if (mockCommentary.some((c) => c.match_id === match_id && c.delivery_seq === delivery_seq)) {
        return { rows: [] };
      }
      const row = { id: mockCommentary.length + 1, match_id, delivery_seq, commentary, provider, created_at: new Date().toISOString() };
      mockCommentary.push(row);
      return { rows: [row] };
    }
    if (sql.includes('FROM commentary')) {
      return { rows: [...mockCommentary].reverse() };
    }
    if (sql.includes('INSERT INTO chat_messages')) {
      const [match_id, user_id, username, text] = params;
      const row = { id: nextChatId++, match_id, user_id, username, text, created_at: new Date().toISOString() };
      mockChat.push(row);
      return { rows: [row] };
    }
    if (sql.includes('FROM chat_messages')) {
      return { rows: [...mockChat].reverse() };
    }
    if (sql.includes('FROM deliveries')) {
      return { rows: [{ seq: 1, innings: 1, over_number: 0, ball_number: 1, batsman: 'V. Kohli', bowler: 'M. Starc', total_runs: 4 }] };
    }
    return { rows: [] };
  }),
  pool: { connect: jest.fn(), query: jest.fn(), end: jest.fn() },
  testConnection: jest.fn(async () => true),
}));

jest.unstable_mockModule('../src/services/aiService.js', () => ({
  isAiConfigured: () => !aiShouldFail,
  getActiveProvider: () => (aiShouldFail ? 'none' : 'groq'),
  generateBallCommentary: jest.fn(async ({ ball }) => {
    if (aiShouldFail) return { available: false, provider: 'gemini', error: 'Provider down' };
    return { available: true, provider: 'gemini', text: `${ball.batsman} scores ${ball.total_runs} off ${ball.bowler}!` };
  }),
  moderateChatMessage: jest.fn(async (text) => {
    if (moderationShouldFail) return { allowed: false, reason: 'Moderation service unavailable.' };
    if (/badword|abuse/i.test(text)) return { allowed: false, reason: 'Abusive language rejected.' };
    return { allowed: true, reason: null };
  }),
  answerMatchQuestion: jest.fn(async ({ question, context }) => {
    if (aiShouldFail) return { available: false, provider: 'gemini', error: 'AI unavailable' };
    return { available: true, provider: 'gemini', answer: `Score is ${context.score} in ${context.overs} overs for: ${question}` };
  }),
}));

const { default: request } = await import('supertest');
const { default: app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { triggerAsyncBallCommentary } = await import('../src/services/commentaryService.js');
const { subscribe, unsubscribe } = await import('../src/sockets/broadcaster.js');

const fanToken = jwt.sign({ id: 10, name: 'Fan123', email: 'fan123@example.com', role: 'fan' }, env.jwtSecret);
const fan2Token = jwt.sign({ id: 11, name: 'Fan456', email: 'fan456@example.com', role: 'fan' }, env.jwtSecret);

describe('Phase 6: AI Commentary, Fan Chat, Moderation & Ask the Match', () => {
  beforeEach(() => {
    mockCommentary.length = 0;
    mockChat.length = 0;
    nextChatId = 1;
    aiShouldFail = false;
    moderationShouldFail = false;
  });

  it('generates, persists, broadcasts, and deduplicates AI ball commentary', async () => {
    const events = [];
    const client = { readyState: 1, replaying: false, lastSentSeq: 0, send: (m) => events.push(JSON.parse(m)) };
    subscribe('demo', client);

    const ball = { seq: 19, batsman: 'V. Kohli', bowler: 'M. Starc', total_runs: 4, batsman_runs: 4 };
    await triggerAsyncBallCommentary('demo', ball);
    await triggerAsyncBallCommentary('demo', ball); // duplicate

    unsubscribe('demo', client);

    expect(mockCommentary).toHaveLength(1);
    expect(mockCommentary[0].commentary).toContain('V. Kohli scores 4');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'commentary', seq: 19 });
  });

  it('handles AI commentary failure gracefully without throwing', async () => {
    aiShouldFail = true;
    await expect(
      triggerAsyncBallCommentary('demo', { seq: 20, batsman: 'V. Kohli', bowler: 'M. Starc', total_runs: 1 })
    ).resolves.toBeUndefined();
    expect(mockCommentary).toHaveLength(0);
  });

  it('enforces chat auth (401), validation (400), moderation (422), fail-closed moderation, and history', async () => {
    const unauth = await request(app).post('/api/matches/demo/chat').send({ text: 'Hello!' });
    expect(unauth.statusCode).toBe(401);

    const empty = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: '   ' });
    expect(empty.statusCode).toBe(400);

    const abusive = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'This is abuse!' });
    expect(abusive.statusCode).toBe(422);
    expect(mockChat).toHaveLength(0);

    moderationShouldFail = true;
    const modDown = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Great shot!' });
    expect(modDown.statusCode).toBe(422);
    expect(mockChat).toHaveLength(0);

    moderationShouldFail = false;
    const ok = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'What a fantastic six!' });
    expect(ok.statusCode).toBe(201);

    const history = await request(app).get('/api/matches/demo/chat');
    expect(history.statusCode).toBe(200);
    expect(history.body.messages).toHaveLength(1);
    expect(history.body.messages[0].text).toBe('What a fantastic six!');
  });

  it('enforces chat rate limit (5 messages per 10s -> 6th returns 429)', async () => {
    for (let i = 1; i <= 5; i++) {
      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan2Token}`)
        .send({ text: `Message ${i}` });
      expect(res.statusCode).toBe(201);
    }
    const sixth = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ text: 'Message 6' });
    expect(sixth.statusCode).toBe(429);
  });

  it('handles Ask the Match auth (401), validation (400), grounded answer (200), and AI failure (503)', async () => {
    const unauth = await request(app).post('/api/matches/demo/ask').send({ question: 'Score?' });
    expect(unauth.statusCode).toBe(401);

    const empty = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ question: '' });
    expect(empty.statusCode).toBe(400);

    const valid = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ question: 'How many runs has this match scored?' });
    expect(valid.statusCode).toBe(200);
    expect(valid.body.answer).toContain('42/1');

    aiShouldFail = true;
    const failed = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ question: 'Who will win?' });
    expect(failed.statusCode).toBe(503);
  });
});
