import http from 'http';
import app from './app.js';
import { env } from './config/env.js';
import { testConnection } from './config/db.js';
import { runMigrations } from './db/migrate.js';
import { startSimulator } from './services/matchSimulator.js';
import { attachWebSocketServer } from './sockets/wsServer.js';

const server = http.createServer(app);
const wss = attachWebSocketServer(server);

async function start() {
  try {
    await testConnection();
    console.log('Connected to PostgreSQL');
    await runMigrations();
    await startSimulator('demo', 3000);
    console.log('Demo match simulator started (3s interval)');
  } catch (err) {
    console.warn('PostgreSQL not available yet:', err.message);
  }

  server.listen(env.port, () => {
    console.log(`Krikbuzz Live backend listening on http://localhost:${env.port}`);
  });
}

start();

export { server, wss };
