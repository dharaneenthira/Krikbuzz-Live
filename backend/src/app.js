import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import healthRouter from './routes/health.js';
import authRouter from './routes/auth.js';
import matchesRouter from './routes/matches.js';
import predictionsRouter from './routes/predictions.js';
import leaderboardRouter from './routes/leaderboard.js';
import chatRouter from './routes/chat.js';
import askRouter from './routes/ask.js';

const app = express();

app.use(helmet());

const allowedOrigins = env.clientOrigin.split(',').map((o) => o.trim());
app.use(
  cors({
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: '100kb' }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  skip: () => env.nodeEnv === 'test',
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

app.use('/api', healthRouter);
app.use('/api/auth', authLimiter, authRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches', predictionsRouter);
app.use('/api/matches', chatRouter);
app.use('/api/matches', askRouter);
app.use('/api/leaderboard', leaderboardRouter);

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (env.nodeEnv !== 'test') {
    console.error('Unhandled error:', err.message);
  }
  res.status(status).json({
    error:
      env.nodeEnv === 'production' && status >= 500
        ? 'Internal Server Error'
        : err.message || 'Internal Server Error',
  });
});

export default app;
