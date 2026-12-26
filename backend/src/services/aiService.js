import { GoogleGenerativeAI } from '@google/generative-ai';
import { env } from '../config/env.js';

const AI_TIMEOUT_MS = 8000;
const MAX_RETRIES = 2;
const BASE_RETRY_DELAY_MS = 400;
const TRANSIENT_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

export const GROQ_MODEL = env.groqModel;
export const GEMINI_MODEL = 'gemini-3.8-flash';

let groqCooldownUntil = 0;

const BLOCKED_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|slur|kill yourself|kys)\b/i,
  /\b(hate|terrorist|bomb|attack)\b/i,
];

export function isGroqConfigured() {
  return Boolean(env.groqApiKey && env.groqApiKey.trim().length > 0);
}

export function isGeminiConfigured() {
  return Boolean(env.geminiApiKey && env.geminiApiKey.trim().length > 0);
}

export function isAiConfigured() {
  return isGroqConfigured() || isGeminiConfigured();
}

export function getActiveProvider() {
  if (isGroqConfigured()) return 'groq';
  if (isGeminiConfigured()) return 'gemini';
  return 'none';
}

function getGeminiModel() {
  if (!isGeminiConfigured()) return null;
  const genAI = new GoogleGenerativeAI(env.geminiApiKey.trim());
  return genAI.getGenerativeModel({ model: GEMINI_MODEL });
}

export function isTransientError(err) {
  const status = err?.status || err?.statusCode;
  if (TRANSIENT_STATUS_CODES.has(status)) return true;

  const msg = String(err?.message || '');
  if (/\b(429|500|502|503|504)\b/.test(msg)) return true;
  if (/Service Unavailable|Too Many Requests|ECONNRESET|ETIMEDOUT/i.test(msg)) {
    return true;
  }
  return false;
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

export async function executeWithRetry(
  operation,
  { maxRetries = MAX_RETRIES, baseDelayMs = BASE_RETRY_DELAY_MS, timeoutMs = AI_TIMEOUT_MS } = {}
) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await callWithTimeout(operation(), timeoutMs);
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries || !isTransientError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      const backoffDelay = baseDelayMs * 2 ** attempt + jitter;
      const delay = err?.retryAfterMs ? Math.max(err.retryAfterMs, backoffDelay) : backoffDelay;
      console.warn(
        `AI transient error (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${delay}ms`
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

async function callGroq(prompt, timeoutMs = AI_TIMEOUT_MS) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.groqApiKey.trim()}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      max_tokens: 512,
    }),
  });

  if (!res.ok) {
    const err = new Error(`Groq API error (${res.status})`);
    err.status = res.status;
    const retryAfter = res.headers?.get?.('retry-after');
    if (retryAfter) {
      const seconds = Number.parseFloat(retryAfter);
      if (!Number.isNaN(seconds) && seconds > 0) {
        err.retryAfterMs = Math.min(Math.ceil(seconds * 1000), 8000);
        groqCooldownUntil = Date.now() + err.retryAfterMs;
      }
    }
    throw err;
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('Empty Groq response');
  }
  return text;
}

async function generateTextWithFallback(prompt, timeoutMs = AI_TIMEOUT_MS, { priority = 'high' } = {}) {
  if (isGroqConfigured()) {
    if (priority === 'low' && Date.now() < groqCooldownUntil) {
      return { available: false, provider: 'groq', error: 'Groq cooling down for user requests' };
    }
    try {
      const text = await executeWithRetry(() => callGroq(prompt, timeoutMs), { timeoutMs });
      return { available: true, provider: 'groq', text };
    } catch (groqErr) {
      console.warn(`AI provider=groq model=${GROQ_MODEL} error=${groqErr.message}`);
      if (!isGeminiConfigured()) {
        return { available: false, provider: 'groq', error: groqErr.message };
      }
      console.warn(`AI fallback: switching to provider=gemini model=${GEMINI_MODEL}`);
    }
  }

  const geminiModel = getGeminiModel();
  if (geminiModel) {
    try {
      const result = await executeWithRetry(
        () => geminiModel.generateContent(prompt),
        { timeoutMs }
      );
      const text = result?.response?.text?.()?.trim();
      if (!text) {
        return { available: false, provider: 'gemini', error: 'Empty Gemini response' };
      }
      return { available: true, provider: 'gemini', text };
    } catch (geminiErr) {
      console.warn(`AI provider=gemini model=${GEMINI_MODEL} error=${geminiErr.message}`);
      return { available: false, provider: 'gemini', error: geminiErr.message };
    }
  }

  return { available: false, provider: 'none', error: 'No AI provider configured' };
}

export async function generateBallCommentary({ match, ball }) {
  if (!isAiConfigured()) {
    return { available: false, provider: 'none', error: 'AI provider not configured' };
  }

  const prompt = [
    'You are a live cricket commentator. Write ONE short, vivid, natural sentence (max 22 words) for this delivery.',
    'Use ONLY the provided facts. Do not invent any player stats or events.',
    `Match: ${match.title} (${match.batting_team} ${ball.total_runs_after}/${ball.wickets_after}, Innings ${ball.innings}, Over ${ball.over_number}.${ball.ball_number})`,
    `Delivery: ${ball.bowler} to ${ball.batsman}, runs=${ball.total_runs}, batsmanRuns=${ball.batsman_runs}, extras=${ball.extras}, extraType=${ball.extra_type || 'none'}, isWicket=${ball.is_wicket}, wicketType=${ball.wicket_type || 'none'}.`,
  ].join('\n');

  return generateTextWithFallback(prompt, AI_TIMEOUT_MS, { priority: 'low' });
}

export async function moderateChatMessage(text) {
  if (BLOCKED_PATTERNS.some((re) => re.test(text))) {
    return {
      allowed: false,
      reason: 'Message violates community guidelines.',
    };
  }

  if (!isAiConfigured()) {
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

  const res = await generateTextWithFallback(prompt, 5000);
  if (!res.available || !res.text) {
    return {
      allowed: false,
      reason: 'Chat moderation service is temporarily unavailable.',
    };
  }

  try {
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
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
    return {
      allowed: false,
      reason: 'Chat moderation service is temporarily unavailable.',
    };
  }
}

export async function answerMatchQuestion({ question, context }) {
  if (!isAiConfigured()) {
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

  const res = await generateTextWithFallback(prompt);
  if (!res.available) {
    return {
      available: false,
      provider: res.provider,
      error: 'AI assistant is temporarily unavailable. Please try again.',
    };
  }
  return { available: true, provider: res.provider, answer: res.text };
}
