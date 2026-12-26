import { WebSocketServer } from 'ws';
import { query } from '../config/db.js';
import {
  formatBallPayload,
  sendBallToClient,
  subscribe,
  unsubscribe,
} from './broadcaster.js';

const MAX_CONNECTIONS = 500;
const HEARTBEAT_INTERVAL_MS = 30000;

export function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    if (wss.clients.size >= MAX_CONNECTIONS) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, url);
    });
  });

  wss.on('connection', async (ws, _req, url) => {
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since') ?? '0';
    const since = Number.parseInt(sinceParam, 10);

    if (Number.isNaN(since) || since < 0) {
      ws.close(1008, 'Invalid since parameter');
      return;
    }

    ws.isAlive = true;
    ws.lastSentSeq = since;
    ws.replaying = true;
    ws.buffer = [];

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('error', (err) => {
      console.error('WebSocket client error:', err.message);
    });

    ws.on('close', () => {
      unsubscribe(matchId, ws);
    });

    // Subscribe BEFORE querying PostgreSQL so no live ball is missed during replay
    subscribe(matchId, ws);

    try {
      const { rows } = await query(
        `SELECT * FROM deliveries
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC`,
        [matchId, since]
      );

      for (const row of rows) {
        if (ws.readyState !== 1) break;
        sendBallToClient(ws, formatBallPayload(row));
      }

      // Drain any live balls that arrived while PostgreSQL replay was running
      ws.buffer.sort((a, b) => a.seq - b.seq);
      for (const bufferedBall of ws.buffer) {
        if (ws.readyState !== 1) break;
        sendBallToClient(ws, bufferedBall);
      }
      ws.buffer = [];
      ws.replaying = false;
    } catch (err) {
      console.error('WebSocket replay error:', err.message);
      ws.replaying = false;
      ws.close(1011, 'Failed to replay missed deliveries');
    }
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return wss;
}
