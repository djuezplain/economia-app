import { describe, expect, it } from 'vitest';
import { API_KEY_RATE_LIMIT, API_KEY_RATE_WINDOW_MS, ApiKeyRateLimiter } from './api-key-rate-limiter.js';

describe('ApiKeyRateLimiter', () => {
  const T0 = 1_000_000;

  it('permite 60 peticiones por ventana y bloquea la 61.ª', () => {
    const limiter = new ApiKeyRateLimiter();
    for (let i = 0; i < API_KEY_RATE_LIMIT; i++) expect(limiter.consume('a', T0 + i)).toEqual({ allowed: true });
    expect(limiter.consume('a', T0 + 100)).toMatchObject({ allowed: false });
  });

  it('informa de cuántos segundos faltan para la siguiente ventana', () => {
    const limiter = new ApiKeyRateLimiter();
    for (let i = 0; i < API_KEY_RATE_LIMIT; i++) limiter.consume('a', T0);

    expect(limiter.consume('a', T0 + 10_000)).toEqual({ allowed: false, retryAfterSeconds: 50 });
    expect(limiter.consume('a', T0 + API_KEY_RATE_WINDOW_MS - 1)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('abre una ventana nueva al terminar la anterior', () => {
    const limiter = new ApiKeyRateLimiter();
    for (let i = 0; i < API_KEY_RATE_LIMIT + 5; i++) limiter.consume('a', T0);

    expect(limiter.consume('a', T0 + API_KEY_RATE_WINDOW_MS)).toEqual({ allowed: true });
  });

  it('cada clave tiene su propia cuenta', () => {
    const limiter = new ApiKeyRateLimiter();
    for (let i = 0; i < API_KEY_RATE_LIMIT; i++) limiter.consume('a', T0);

    expect(limiter.consume('a', T0)).toMatchObject({ allowed: false });
    expect(limiter.consume('b', T0)).toEqual({ allowed: true });
  });

  it('las peticiones bloqueadas no alargan el bloqueo', () => {
    const limiter = new ApiKeyRateLimiter();
    for (let i = 0; i < API_KEY_RATE_LIMIT; i++) limiter.consume('a', T0);
    for (let i = 0; i < 20; i++) limiter.consume('a', T0 + 30_000);

    expect(limiter.consume('a', T0 + API_KEY_RATE_WINDOW_MS)).toEqual({ allowed: true });
  });

  it('limpia ventanas vencidas cuando hay muchas claves', () => {
    const limiter = new ApiKeyRateLimiter();
    for (let i = 0; i < 1000; i++) limiter.consume(`k${i}`, T0);
    limiter.consume('nueva', T0 + API_KEY_RATE_WINDOW_MS + 1);

    expect((limiter as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(1);
  });
});
