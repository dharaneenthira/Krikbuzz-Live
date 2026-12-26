import { jest } from '@jest/globals';
import { executeWithRetry, isTransientError } from '../src/services/aiService.js';

describe('Gemini AI Bounded Retry Logic', () => {
  it('succeeds after transient 503 error within max 2 retries', async () => {
    let calls = 0;
    const op = jest.fn(async () => {
      calls += 1;
      if (calls < 3) {
        const err = new Error('[503 Service Unavailable] High demand');
        err.status = 503;
        throw err;
      }
      return 'OK';
    });

    const res = await executeWithRetry(op, { maxRetries: 2, baseDelayMs: 10 });
    expect(res).toBe('OK');
    expect(calls).toBe(3);
  });

  it('stops after max 2 retries when transient 503 persists', async () => {
    let calls = 0;
    const op = jest.fn(async () => {
      calls += 1;
      const err = new Error('[503 Service Unavailable] High demand');
      err.status = 503;
      throw err;
    });

    await expect(
      executeWithRetry(op, { maxRetries: 2, baseDelayMs: 10 })
    ).rejects.toThrow('503 Service Unavailable');
    expect(calls).toBe(3);
  });

  it('never retries permanent 400/401/invalid API key errors', async () => {
    let calls = 0;
    const op = jest.fn(async () => {
      calls += 1;
      const err = new Error('[400 Bad Request] API_KEY_INVALID');
      err.status = 400;
      throw err;
    });

    expect(isTransientError({ status: 400, message: 'API_KEY_INVALID' })).toBe(false);
    await expect(
      executeWithRetry(op, { maxRetries: 2, baseDelayMs: 10 })
    ).rejects.toThrow('API_KEY_INVALID');
    expect(calls).toBe(1);
  });
});
