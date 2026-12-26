import { Router } from 'express';
import { pool, query } from '../config/db.js';
import { authenticate } from '../middleware/auth.js';
import { MAX_OVERS } from '../services/cricketEngine.js';
import { ALLOWED_BUCKETS } from '../services/predictionService.js';

const router = Router();

router.post('/:id/predictions', authenticate, async (req, res, next) => {
  const { id: matchId } = req.params;
  const { innings, over, bucket } = req.body || {};

  if (!Number.isInteger(innings) || (innings !== 1 && innings !== 2)) {
    return res.status(400).json({ error: 'Innings must be 1 or 2' });
  }
  if (!Number.isInteger(over) || over < 0 || over >= MAX_OVERS) {
    return res.status(400).json({ error: `Over must be an integer between 0 and ${MAX_OVERS - 1}` });
  }
  if (!ALLOWED_BUCKETS.includes(bucket)) {
    return res.status(400).json({ error: 'Invalid bucket. Allowed: 0-5, 6-10, 11+' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: matchRows } = await client.query(
      'SELECT id, status, innings, legal_balls, COALESCE(cycle, 1) AS cycle FROM matches WHERE id = $1 FOR UPDATE',
      [matchId]
    );
    if (matchRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found' });
    }

    const match = matchRows[0];
    if (match.status === 'completed') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Match is already completed' });
    }
    if (innings < match.innings) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Target innings is already completed' });
    }

    const cycle = match.cycle ?? 1;
    if (innings === match.innings) {
      const { rows: existingBall } = await client.query(
        `SELECT 1 FROM deliveries
         WHERE match_id = $1 AND cycle = $4 AND innings = $2 AND over_number = $3
         LIMIT 1`,
        [matchId, innings, over, cycle]
      );
      const currentOver = Math.floor(match.legal_balls / 6);
      if (existingBall.length > 0 || over < currentOver) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Target over has already started' });
      }
    }

    const { rows: inserted } = await client.query(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over_number, bucket, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       RETURNING id, match_id, user_id, cycle, innings, over_number, bucket, actual_runs, points, status, created_at`,
      [matchId, req.user.id, cycle, innings, over, bucket]
    );

    await client.query('COMMIT');
    return res.status(201).json({ prediction: inserted[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Prediction already submitted for this over' });
    }
    return next(err);
  } finally {
    client.release();
  }
});

router.get('/:id/predictions/me', authenticate, async (req, res, next) => {
  try {
    const { id: matchId } = req.params;
    const { rows } = await query(
      `SELECT id, match_id, innings, over_number, bucket, actual_runs, points, status, created_at, locked_at, scored_at
       FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY innings DESC, over_number DESC`,
      [matchId, req.user.id]
    );
    return res.status(200).json({ predictions: rows });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/predictions/leaderboard', async (req, res, next) => {
  try {
    const { id: matchId } = req.params;
    const { rows } = await query(
      `SELECT u.name AS username,
              COALESCE(SUM(p.points), 0)::INTEGER AS total_points,
              COUNT(p.id)::INTEGER AS predictions_count
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY total_points DESC, username ASC`,
      [matchId]
    );

    const leaderboard = rows.map((row, index) => ({
      rank: index + 1,
      username: row.username,
      total_points: row.total_points,
      predictions_count: row.predictions_count,
    }));

    return res.status(200).json({ leaderboard });
  } catch (err) {
    return next(err);
  }
});

export default router;
