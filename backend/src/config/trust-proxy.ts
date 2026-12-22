import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Spec 056 (plan.md §5): solo se hace caso a `X-Forwarded-*` si la petición llega
 * desde `TRUSTED_PROXY` (IP o subred). Sin la variable, cualquier cliente podría
 * elegir su IP, así que no se confía en ninguna cabecera.
 */
export function configureTrustProxy(app: Pick<NestExpressApplication, 'set'>, trustedProxy: string | undefined): void {
  app.set('trust proxy', trustedProxy?.trim() || false);
}
