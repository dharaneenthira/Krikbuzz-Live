import { pool } from '../config/db.js';
import {
  applyDelivery,
  generateRealisticDelivery,
  getOverAndBall,
} from './cricketEngine.js';
import { formatBallPayload, publishBall, publishEvent } from '../sockets/broadcaster.js';
import { lockPredictionsForOver, scorePredictionsForOver } from './predictionService.js';
import { triggerAsyncBallCommentary } from './commentaryService.js';

const activeSimulators = new Map();

export function isSimulatorRunning(matchId = 'demo') {
  return activeSimulators.has(matchId);
}

export function stopSimulator(matchId = 'demo') {
  const timer = activeSimulators.get(matchId);
  if (timer) {
    clearInterval(timer);
    activeSimulators.delete(matchId);
    return true;
  }
  return false;
}

export async function ensureDemoMatch() {
  await pool.query(
    `INSERT INTO matches (
      id, title, team_a, team_b, team_a_short, team_b_short,
      venue, status, batting_team, bowling_team, innings
    ) VALUES (
      'demo', 'India vs Australia - T20 Live', 'India', 'Australia', 'IND', 'AUS',
      'Wankhede Stadium, Mumbai', 'live', 'India', 'Australia', 1
    )
    ON CONFLICT (id) DO NOTHING`
  );
}

export async function generateNextBall(matchId = 'demo') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT * FROM matches WHERE id = $1 FOR UPDATE',
      [matchId]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const match = rows[0];

    // If match was completed, start a fresh demo match cycle on the same match ID
    if (match.status === 'completed') {
      await client.query(
        `UPDATE matches
         SET status = 'live',
             cycle = COALESCE(cycle, 1) + 1,
             innings = 1,
             batting_team = team_a,
             bowling_team = team_b,
             total_runs = 0,
             wickets = 0,
             legal_balls = 0,
             target_runs = NULL,
             first_innings_runs = 0,
             first_innings_wickets = 0,
             first_innings_balls = 0,
             updated_at = NOW()
         WHERE id = $1`,
        [matchId]
      );
      await client.query('COMMIT');
      return null;
    }

    const nextSeq = match.current_seq + 1;
    const delivery = generateRealisticDelivery(nextSeq);
    const { overNumber, ballNumber } = getOverAndBall(
      match.legal_balls,
      delivery.legalDelivery
    );

    const updated = applyDelivery(
      {
        totalRuns: match.total_runs,
        wickets: match.wickets,
        legalBalls: match.legal_balls,
        innings: match.innings,
        targetRuns: match.target_runs,
        status: match.status,
      },
      delivery
    );

    const matchCycle = match.cycle ?? 1;
    const { rows: insertedRows } = await client.query(
      `INSERT INTO deliveries (
        match_id, cycle, seq, innings, over_number, ball_in_over, ball_number,
        batsman, bowler, runs, batsman_runs, extras, total_runs,
        extra_type, is_wicket, wicket_type, is_legal, legal_delivery,
        commentary, total_runs_after, wickets_after, legal_balls_after
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17, $18,
        $19, $20, $21, $22
      )
      RETURNING *`,
      [
        matchId,
        matchCycle,
        nextSeq,
        match.innings,
        overNumber,
        ballNumber,
        ballNumber,
        delivery.batsman,
        delivery.bowler,
        delivery.totalRuns,
        delivery.batsmanRuns,
        delivery.extras,
        delivery.totalRuns,
        delivery.extraType,
        delivery.isWicket,
        delivery.wicketType,
        delivery.legalDelivery,
        delivery.legalDelivery,
        delivery.commentary,
        updated.totalRuns,
        updated.wickets,
        updated.legalBalls,
      ]
    );

    // Handle innings transition or match completion
    if (match.innings === 1 && updated.inningsEnded) {
      await client.query(
        `UPDATE matches
         SET innings = 2,
             batting_team = team_b,
             bowling_team = team_a,
             first_innings_runs = $2,
             first_innings_wickets = $3,
             first_innings_balls = $4,
             target_runs = $5,
             total_runs = 0,
             wickets = 0,
             legal_balls = 0,
             current_seq = $6,
             updated_at = NOW()
         WHERE id = $1`,
        [
          matchId,
          updated.totalRuns,
          updated.wickets,
          updated.legalBalls,
          updated.totalRuns + 1,
          nextSeq,
        ]
      );
    } else if (updated.matchEnded) {
      await client.query(
        `UPDATE matches
         SET status = 'completed',
             total_runs = $2,
             wickets = $3,
             legal_balls = $4,
             current_seq = $5,
             updated_at = NOW()
         WHERE id = $1`,
        [matchId, updated.totalRuns, updated.wickets, updated.legalBalls, nextSeq]
      );
    } else {
      await client.query(
        `UPDATE matches
         SET total_runs = $2,
             wickets = $3,
             legal_balls = $4,
             current_seq = $5,
             updated_at = NOW()
         WHERE id = $1`,
        [matchId, updated.totalRuns, updated.wickets, updated.legalBalls, nextSeq]
      );
    }

    // Lock any pending predictions for this over as soon as it starts
    const lockedPredictions = await lockPredictionsForOver(
      client,
      matchId,
      match.innings,
      overNumber,
      matchCycle
    );

    const overCompleted =
      (delivery.legalDelivery && (match.legal_balls + 1) % 6 === 0) ||
      updated.inningsEnded;

    let scoredPredictions = [];
    if (overCompleted) {
      scoredPredictions = await scorePredictionsForOver(
        client,
        matchId,
        match.innings,
        overNumber,
        matchCycle
      );
    }

    await client.query('COMMIT');
    const ball = insertedRows[0];
    if (ball) {
      publishBall(matchId, formatBallPayload(ball));
      // Fire-and-forget async AI commentary: never blocks ball broadcasting
      void triggerAsyncBallCommentary(matchId, ball);
    }
    if (lockedPredictions.length > 0) {
      publishEvent(matchId, {
        type: 'prediction_locked',
        matchId,
        innings: match.innings,
        over: overNumber,
        count: lockedPredictions.length,
      });
    }
    if (scoredPredictions.length > 0) {
      publishEvent(matchId, {
        type: 'prediction_scored',
        matchId,
        innings: match.innings,
        over: overNumber,
        actualRuns: scoredPredictions[0].actual_runs,
        count: scoredPredictions.length,
      });
      publishEvent(matchId, {
        type: 'leaderboard_updated',
        matchId,
      });
    }
    return ball;
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`Simulator error for match ${matchId}:`, err.message);
    return null;
  } finally {
    client.release();
  }
}

export async function startSimulator(matchId = 'demo', intervalMs = 3000) {
  if (activeSimulators.has(matchId)) {
    return { started: false, reason: 'Simulator already running' };
  }

  if (matchId === 'demo') {
    await ensureDemoMatch();
  }

  const timer = setInterval(() => {
    generateNextBall(matchId).catch((err) => {
      console.error(`Failed to generate ball for ${matchId}:`, err.message);
    });
  }, intervalMs);

  activeSimulators.set(matchId, timer);
  return { started: true };
}
