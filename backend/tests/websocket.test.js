import http from 'http';
import { jest } from '@jest/globals';
import WebSocket from 'ws';

const storedBalls = [];

function makeRow(seq) {
  return {
    seq,
    match_id: 'demo',
    innings: 1,
    over_number: Math.floor((seq - 1) / 6),
    ball_number: ((seq - 1) % 6) + 1,
    total_runs: seq % 4 === 0 ? 4 : 1,
    batsman_runs: seq % 4 === 0 ? 4 : 1,
    extras: 0,
    extra_type: null,
    is_wicket: false,
    wicket_type: null,
    legal_delivery: true,
    batsman: 'V. Kohli',
    bowler: 'M. Starc',
    commentary: `Ball ${seq}`,
    total_runs_after: seq * 2,
    wickets_after: 0,
    legal_balls_after: seq,
    created_at: new Date().toISOString(),
  };
}

jest.unstable_mockModule('../src/config/db.js', () => ({
  query: jest.fn(async (sql, params = []) => {
    if (sql.includes('FROM deliveries')) {
      const since = params[1] ?? 0;
      return { rows: storedBalls.filter((b) => b.seq > since) };
    }
    return { rows: [] };
  }),
  pool: { connect: jest.fn(), query: jest.fn(), end: jest.fn() },
  testConnection: jest.fn(async () => true),
}));

const { attachWebSocketServer } = await import('../src/sockets/wsServer.js');
const { formatBallPayload, publishBall } = await import('../src/sockets/broadcaster.js');

describe('WebSocket /ws Server, Replay & 50-Client Load Test', () => {
  let server;
  let wss;
  let port;

  beforeAll((done) => {
    server = http.createServer();
    wss = attachWebSocketServer(server);
    server.listen(0, () => {
      port = server.address().port;
      done();
    });
  });

  afterAll((done) => {
    for (const client of wss.clients) {
      client.terminate();
    }
    wss.close(() => {
      server.close(done);
    });
  });

  beforeEach(() => {
    storedBalls.length = 0;
  });

  it('replays missed balls on reconnect (since=10 -> 11..15) and continues live without gaps', async () => {
    for (let i = 1; i <= 10; i++) {
      storedBalls.push(makeRow(i));
    }

    const received = [];
    const ws1 = new WebSocket(`ws://localhost:${port}/ws?matchId=demo&since=0`);

    await new Promise((resolve) => {
      ws1.on('message', (data) => {
        received.push(JSON.parse(data.toString()).seq);
        if (received.length === 10) resolve();
      });
    });

    expect(received).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    ws1.close();

    // Simulate seq 11..15 while disconnected
    for (let i = 11; i <= 15; i++) {
      storedBalls.push(makeRow(i));
    }

    const reconnectedReceived = [];
    let resolveReplay;
    let resolveLive;
    const replayDone = new Promise((r) => { resolveReplay = r; });
    const liveDone = new Promise((r) => { resolveLive = r; });

    const ws2 = new WebSocket(`ws://localhost:${port}/ws?matchId=demo&since=10`);
    ws2.on('message', (data) => {
      reconnectedReceived.push(JSON.parse(data.toString()).seq);
      if (reconnectedReceived.length === 5) resolveReplay();
      if (reconnectedReceived.length === 6) resolveLive();
    });

    await replayDone;
    expect(reconnectedReceived).toEqual([11, 12, 13, 14, 15]);

    // Now broadcast live seq 16
    const row16 = makeRow(16);
    storedBalls.push(row16);
    publishBall('demo', formatBallPayload(row16));

    await liveDone;
    expect(reconnectedReceived).toEqual([11, 12, 13, 14, 15, 16]);
    ws2.close();
  });

  it('handles 50 simultaneous WebSocket clients with <1000ms latency and zero gaps/duplicates', async () => {
    const CLIENT_COUNT = 50;
    const clients = [];
    const clientSeqs = Array.from({ length: CLIENT_COUNT }, () => []);
    const latencies = [];

    await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, idx) => {
        return new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://localhost:${port}/ws?matchId=demo&since=0`);
          clients.push(ws);
          ws.on('open', resolve);
          ws.on('error', reject);
          ws.on('message', (data) => {
            const msg = JSON.parse(data.toString());
            clientSeqs[idx].push(msg.seq);
            if (msg._sentAt) {
              latencies.push(Date.now() - msg._sentAt);
            }
          });
        });
      })
    );

    // Broadcast 3 live balls
    for (let seq = 1; seq <= 3; seq++) {
      const row = makeRow(seq);
      storedBalls.push(row);
      const payload = { ...formatBallPayload(row), _sentAt: Date.now() };
      publishBall('demo', payload);
    }

    await new Promise((resolve) => setTimeout(resolve, 150));

    for (let idx = 0; idx < CLIENT_COUNT; idx++) {
      expect(clientSeqs[idx]).toEqual([1, 2, 3]);
    }

    const maxLatency = Math.max(...latencies);
    const avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    console.log(
      `50-client WS load test: avgLatency=${avgLatency.toFixed(2)}ms, maxLatency=${maxLatency}ms`
    );
    expect(maxLatency).toBeLessThan(1000);

    clients.forEach((ws) => ws.close());
  });
});
