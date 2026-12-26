import { Router } from 'express';
import { query } from '../config/db.js';
import { authenticate } from '../middleware/auth.js';
import { answerMatchQuestion } from '../services/aiService.js';
import { calculateRunRate, formatOvers } from '../services/cricketEngine.js';

const router = Router();

const ASK_WINDOW_MS = 30000;
const ASK_MAX_REQUESTS = 5;
const userAskTimestamps = new Map();

function isAskRateLimited(userId) {
  const now = Date.now();
  const history = (userAskTimestamps.get(userId) || []).filter(
    (ts) => now - ts < ASK_WINDOW_MS
  );
  if (history.length >= ASK_MAX_REQUESTS) {
    userAskTimestamps.set(userId, history);
    return true;
  }
  history.push(now);
  userAskTimestamps.set(userId, history);
  return false;
}

router.post('/:id/ask', authenticate, async (req, res, next) => {
  try {
    const { id: matchId } = req.params;
    const rawQuestion = req.body?.question;

    if (typeof rawQuestion !== 'string' || rawQuestion.trim().length === 0) {
      return res.status(400).json({ error: 'Question is required' });
    }
    const question = rawQuestion.trim();
    if (question.length > 300) {
      return res.status(400).json({ error: 'Question must be 300 characters or less' });
    }

    if (isAskRateLimited(req.user.id)) {
      return res.status(429).json({ error: 'Too many questions. Please wait a moment.' });
    }

    const { rows: matchRows } = await query('SELECT * FROM matches WHERE id = $1', [matchId]);
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const m = matchRows[0];

    const { rows: recentDeliveries } = await query(
      `SELECT seq, innings, over_number, ball_number, batsman, bowler, total_runs, extra_type, is_wicket, wicket_type
       FROM deliveries
       WHERE match_id = $1
       ORDER BY seq DESC
       LIMIT 10`,
      [matchId]
    );

    const { rows: batsmanStats } = await query(
      `SELECT batsman, SUM(batsman_runs)::INTEGER AS runs, COUNT(*)::INTEGER AS balls
       FROM deliveries
       WHERE match_id = $1
       GROUP BY batsman
       ORDER BY runs DESC
       LIMIT 5`,
      [matchId]
    );

    const context = {
      matchId: m.id,
      title: m.title,
      status: m.status,
      innings: m.innings,
      battingTeam: m.batting_team,
      bowlingTeam: m.bowling_team,
      score: `${m.total_runs}/${m.wickets}`,
      overs: formatOvers(m.legal_balls),
      runRate: calculateRunRate(m.total_runs, m.legal_balls),
      targetRuns: m.target_runs,
      topBatsmen: batsmanStats,
      recentDeliveries,
    };

    const result = await answerMatchQuestion({ question, context });
    if (!result.available) {
      return res.status(503).json({
        available: false,
        error: result.error || 'AI assistant is currently unavailable.',
      });
    }

    return res.status(200).json({
      available: true,
      answer: result.answer,
      provider: result.provider,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
