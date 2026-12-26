import { Router } from 'express';
import { query } from '../config/db.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { calculateRunRate, formatOvers } from '../services/cricketEngine.js';
import { isSimulatorRunning, startSimulator } from '../services/matchSimulator.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT * FROM matches ORDER BY created_at ASC');
    const matches = rows.map((m) => ({
      id: m.id,
      title: m.title,
      teamA: m.team_a,
      teamB: m.team_b,
      teamAShort: m.team_a_short,
      teamBShort: m.team_b_short,
      venue: m.venue,
      status: m.status,
      innings: m.innings,
      battingTeam: m.batting_team,
      bowlingTeam: m.bowling_team,
      totalRuns: m.total_runs,
      wickets: m.wickets,
      legalBalls: m.legal_balls,
      overs: formatOvers(m.legal_balls),
      runRate: calculateRunRate(m.total_runs, m.legal_balls),
      targetRuns: m.target_runs,
      firstInningsRuns: m.first_innings_runs,
      firstInningsWickets: m.first_innings_wickets,
      firstInningsOvers: formatOvers(m.first_innings_balls),
      currentSeq: m.current_seq,
      simulatorRunning: isSimulatorRunning(m.id),
    }));
    res.status(200).json({ matches });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/balls', async (req, res, next) => {
  try {
    const { id } = req.params;
    const latest = req.query.latest === 'true';
    const limitParam = Number.parseInt(req.query.limit ?? '12', 10);
    const limit = Number.isNaN(limitParam) ? 12 : Math.min(Math.max(limitParam, 1), 100);

    let rows;
    if (latest) {
      const result = await query(
        `SELECT * FROM (
           SELECT * FROM deliveries
           WHERE match_id = $1
           ORDER BY seq DESC
           LIMIT $2
         ) sub
         ORDER BY seq ASC`,
        [id, limit]
      );
      rows = result.rows;
    } else {
      const sinceParam = req.query.since ?? '0';
      const since = Number.parseInt(sinceParam, 10);

      if (Number.isNaN(since) || since < 0) {
        return res.status(400).json({ error: 'Invalid since sequence parameter' });
      }

      const result = await query(
        `SELECT * FROM deliveries
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC`,
        [id, since]
      );
      rows = result.rows;
    }

    const balls = rows.map((b) => ({
      seq: b.seq,
      matchId: b.match_id,
      innings: b.innings,
      over: b.over_number,
      ball: b.ball_number,
      runs: b.total_runs,
      batsmanRuns: b.batsman_runs,
      extras: b.extras,
      extraType: b.extra_type,
      isWicket: b.is_wicket,
      wicketType: b.wicket_type,
      legalDelivery: b.legal_delivery,
      batsman: b.batsman,
      bowler: b.bowler,
      commentary: b.commentary,
      totalRunsAfter: b.total_runs_after,
      wicketsAfter: b.wickets_after,
      legalBallsAfter: b.legal_balls_after,
      createdAt: b.created_at,
    }));

    return res.status(200).json({ balls });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/simulate', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await startSimulator(id);
    if (!result.started) {
      return res.status(200).json({
        started: false,
        message: result.reason,
        matchId: id,
      });
    }
    return res.status(200).json({
      started: true,
      message: `Simulator started for match ${id}`,
      matchId: id,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
