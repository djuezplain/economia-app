import { Injectable } from '@nestjs/common';

interface Bucket {
  count: number;
  resetAt: number;
}

export type RateLimitVerdict = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Spec 053, plan.md §3.5: 60 peticiones por minuto y clave. */
export const API_KEY_RATE_LIMIT = 60;
export const API_KEY_RATE_WINDOW_MS = 60_000;

const SWEEP_THRESHOLD = 1000;

/**
 * Límite por clave, ventana fija y en memoria. Igual que `RateLimitGuard`,
 * vale mientras haya un solo proceso de backend (el despliegue actual); con
 * varias instancias cada una contaría por separado y habría que moverlo a un
 * almacén compartido. Se cuenta cada petición de una clave válida, también las
 * que acaban en 403, para que una clave no pueda sondear rutas sin límite.
 */
@Injectable()
export class ApiKeyRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  consume(keyId: string, now: number = Date.now()): RateLimitVerdict {
    this.sweep(now);
    const bucket = this.buckets.get(keyId);

    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(keyId, { count: 1, resetAt: now + API_KEY_RATE_WINDOW_MS });
      return { allowed: true };
    }
    if (bucket.count >= API_KEY_RATE_LIMIT) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
    }
    bucket.count += 1;
    return { allowed: true };
  }

  /** Evita que el mapa crezca sin límite con claves que ya no se usan. */
  private sweep(now: number): void {
    if (this.buckets.size < SWEEP_THRESHOLD) return;
    for (const [id, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(id);
    }
  }

  /** Solo para tests e2e: las claves de un fichero de test comparten ventana. */
  resetForTests(): void {
    this.buckets.clear();
  }
}
