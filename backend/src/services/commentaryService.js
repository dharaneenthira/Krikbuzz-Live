import { query } from '../config/db.js';
import { publishEvent } from '../sockets/broadcaster.js';
import { generateBallCommentary } from './aiService.js';

const inFlightCommentary = new Set();

export async function triggerAsyncBallCommentary(matchId, ball) {
  const key = `${matchId}:${ball.seq}`;
  if (inFlightCommentary.has(key)) return;
  inFlightCommentary.add(key);

  try {
    const { rows: matchRows } = await query(
      'SELECT id, title, batting_team, bowling_team FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRows.length === 0) return;

    const aiResult = await generateBallCommentary({
      match: matchRows[0],
      ball,
    });
    if (!aiResult.available || !aiResult.text) return;

    const { rows: inserted } = await query(
      `INSERT INTO commentary (match_id, delivery_seq, commentary, provider)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (match_id, delivery_seq) DO NOTHING
       RETURNING id, delivery_seq, commentary, provider, created_at`,
      [matchId, ball.seq, aiResult.text, aiResult.provider]
    );

    if (inserted.length > 0) {
      publishEvent(matchId, {
        type: 'commentary',
        seq: inserted[0].delivery_seq,
        commentary: inserted[0].commentary,
        provider: inserted[0].provider,
        createdAt: inserted[0].created_at,
      });
    }
  } catch (err) {
    // Never crash the simulator or block ball broadcasting
    console.error(`Async AI commentary error for ${key}:`, err.message);
  } finally {
    inFlightCommentary.delete(key);
  }
}
