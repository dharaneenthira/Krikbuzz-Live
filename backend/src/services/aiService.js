import { GoogleGenerativeAI } from '@google/generative-ai';
import { env } from '../config/env.js';

const AI_TIMEOUT_MS = 8000;

const BLOCKED_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|slur|kill yourself|kys)\b/i,
  /\b(hate|terrorist|bomb|attack)\b/i,
];

function getModel() {
  if (!env.geminiApiKey || !env.geminiApiKey.trim()) {
    return null;
  }
  const genAI = new GoogleGenerativeAI(env.geminiApiKey.trim());
  return genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
}

export function isAiConfigured() {
  return Boolean(env.geminiApiKey && env.geminiApiKey.trim().length > 0);
}

async function callWithTimeout(promise, timeoutMs = AI_TIMEOUT_MS) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('AI request timed out')), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

export async function generateBallCommentary({ match, ball }) {
  const model = getModel();
  if (!model) {
    return { available: false, provider: 'none', error: 'AI provider not configured' };
  }

  const prompt = [
    'You are a live cricket commentator. Write ONE short, vivid, natural sentence (max 22 words) for this delivery.',
    'Use ONLY the provided facts. Do not invent any player stats or events.',
    `Match: ${match.title} (${match.batting_team} ${ball.total_runs_after}/${ball.wickets_after}, Innings ${ball.innings}, Over ${ball.over_number}.${ball.ball_number})`,
    `Delivery: ${ball.bowler} to ${ball.batsman}, runs=${ball.total_runs}, batsmanRuns=${ball.batsman_runs}, extras=${ball.extras}, extraType=${ball.extra_type || 'none'}, isWicket=${ball.is_wicket}, wicketType=${ball.wicket_type || 'none'}.`,
  ].join('\n');

  try {
    const result = await callWithTimeout(model.generateContent(prompt));
    const text = result?.response?.text?.()?.trim();
    if (!text) {
      return { available: false, provider: 'gemini', error: 'Empty AI response' };
    }
    return { available: true, provider: 'gemini', text };
  } catch (err) {
    return { available: false, provider: 'gemini', error: err.message };
  }
}

export async function moderateChatMessage(text) {
  if (BLOCKED_PATTERNS.some((re) => re.test(text))) {
    return {
      allowed: false,
      reason: 'Message violates community guidelines.',
    };
  }

  const model = getModel();
  if (!model) {
    // Fail closed when moderation provider is not configured
    return {
      allowed: false,
      reason: 'Chat moderation service is currently unavailable.',
    };
  }

  const prompt = [
    'Classify if this live cricket fan chat message is safe to publish.',
    'Reject abusive language, harassment, hate speech, threats, spam, or dangerous content.',
    'Reply ONLY with JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.',
    `Message: ${JSON.stringify(text)}`,
  ].join('\n');

  try {
    const result = await callWithTimeout(model.generateContent(prompt), 5000);
    const raw = result?.response?.text?.()?.trim() || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { allowed: false, reason: 'Moderation check could not be verified.' };
    }
    const parsed = JSON.parse(jsonMatch[0]);
    if (typeof parsed.allowed !== 'boolean') {
      return { allowed: false, reason: 'Moderation check could not be verified.' };
    }
    return {
      allowed: parsed.allowed,
      reason: parsed.allowed ? null : parsed.reason || 'Message rejected by moderation.',
    };
  } catch {
    // Fail closed on timeout or provider error
    return {
      allowed: false,
      reason: 'Chat moderation service is temporarily unavailable.',
    };
  }
}

export async function answerMatchQuestion({ question, context }) {
  const model = getModel();
  if (!model) {
    return {
      available: false,
      provider: 'none',
      error: 'AI assistant is currently unavailable because no AI provider key is configured.',
    };
  }

  const prompt = [
    'You are the Krikbuzz Live Match AI Assistant.',
    'Answer the user question using ONLY the JSON match context below.',
    'Never invent scores, players, wickets, or events.',
    'If the context does not contain the answer, clearly say that the information is unavailable in the current match data.',
    'If asked who will win, provide a clearly labelled estimate based only on the current match state without claiming certainty.',
    '',
    `MATCH CONTEXT:\n${JSON.stringify(context, null, 2)}`,
    '',
    `QUESTION: ${question}`,
  ].join('\n');

  try {
    const result = await callWithTimeout(model.generateContent(prompt));
    const text = result?.response?.text?.()?.trim();
    if (!text) {
      return { available: false, provider: 'gemini', error: 'Empty AI response' };
    }
    return { available: true, provider: 'gemini', answer: text };
  } catch (err) {
    return {
      available: false,
      provider: 'gemini',
      error: 'AI assistant is temporarily unavailable. Please try again.',
    };
  }
}
