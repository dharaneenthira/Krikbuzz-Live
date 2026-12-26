import { Router } from 'express';
import { query } from '../config/db.js';
import { authenticate } from '../middleware/auth.js';
import { getActiveProvider, isAiConfigured, moderateChatMessage } from '../services/aiService.js';
import { publishEvent } from '../sockets/broadcaster.js';

const router = Router();

const CHAT_WINDOW_MS = 10000;
const CHAT_MAX_MESSAGES = 5;
const userChatTimestamps = new Map();

function isRateLimited(userId) {
  const now = Date.now();
  const history = (userChatTimestamps.get(userId) || []).filter(
    (ts) => now - ts < CHAT_WINDOW_MS
  );
  if (history.length >= CHAT_MAX_MESSAGES) {
    userChatTimestamps.set(userId, history);
    return true;
  }
  history.push(now);
  userChatTimestamps.set(userId, history);
  return false;
}

function sanitizeText(input) {
  return input.replace(/[<>]/g, '').trim();
}

router.get('/:id/commentary', async (req, res, next) => {
  try {
    const { id: matchId } = req.params;
    const { rows } = await query(
      `SELECT id, delivery_seq AS seq, commentary, provider, created_at
       FROM commentary
       WHERE match_id = $1
       ORDER BY delivery_seq DESC
       LIMIT 50`,
      [matchId]
    );
    return res.status(200).json({
      aiAvailable: isAiConfigured(),
      provider: getActiveProvider(),
      commentary: rows.reverse(),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/chat', async (req, res, next) => {
  try {
    const { id: matchId } = req.params;
    const { rows } = await query(
      `SELECT id, user_id, username, COALESCE(text, message) AS text, created_at
       FROM chat_messages
       WHERE match_id = $1 AND moderation_status = 'approved'
       ORDER BY created_at DESC
       LIMIT 50`,
      [matchId]
    );
    return res.status(200).json({ messages: rows.reverse() });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/chat', authenticate, async (req, res, next) => {
  try {
    const { id: matchId } = req.params;
    const rawText = req.body?.text;

    if (typeof rawText !== 'string' || rawText.trim().length === 0) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const text = sanitizeText(rawText);
    if (text.length === 0 || text.length > 300) {
      return res.status(400).json({ error: 'Message must be between 1 and 300 characters' });
    }

    if (isRateLimited(req.user.id)) {
      return res.status(429).json({
        error: 'Rate limit exceeded. Maximum 5 messages per 10 seconds.',
      });
    }

    const moderation = await moderateChatMessage(text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: moderation.reason || 'Message rejected by moderation.',
      });
    }

    const { rows } = await query(
      `INSERT INTO chat_messages (match_id, user_id, username, message, text, moderation_status)
       VALUES ($1, $2, $3, $4, $4, 'approved')
       RETURNING id, user_id, username, text, created_at`,
      [matchId, req.user.id, req.user.name, text]
    );

    const saved = rows[0];
    publishEvent(matchId, {
      type: 'chat_message',
      message: {
        id: saved.id,
        username: saved.username,
        text: saved.text,
        createdAt: saved.created_at,
      },
    });

    return res.status(201).json({ message: saved });
  } catch (err) {
    return next(err);
  }
});

export default router;
