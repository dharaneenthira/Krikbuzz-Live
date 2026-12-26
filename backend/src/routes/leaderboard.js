import { Router } from 'express';
import { query } from '../config/db.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT u.name AS username,
              COALESCE(SUM(p.points), 0)::INTEGER AS total_points,
              COUNT(p.id)::INTEGER AS predictions_count
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       GROUP BY u.id, u.name
       ORDER BY total_points DESC, username ASC`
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
