import { createHash, randomBytes } from 'node:crypto';

/** Spec 053: prefijo que distingue una clave de un JWT en `Authorization: Bearer`. */
export const API_KEY_PREFIX = 'eco_';

/** Caducidades que se pueden elegir al crear una clave (spec 053 H1). */
export const API_KEY_EXPIRY_DAYS = [30, 90, 365] as const;
export type ApiKeyExpiryDays = (typeof API_KEY_EXPIRY_DAYS)[number];

/** Spec 053 H2: como mucho 5 claves activas por usuario. */
export const MAX_ACTIVE_API_KEYS = 5;

export type ApiKeyStatus = 'active' | 'expired' | 'revoked';

/**
 * 32 bytes aleatorios en base64url tras el prefijo. Con esa entropía basta
 * sha-256 (como en `tokens.util.ts`): no hace falta un hash lento y permite
 * buscar la clave por su huella en una sola consulta.
 */
export function generateApiKey(): { plaintext: string; hash: string; last4: string } {
  const plaintext = `${API_KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
  return { plaintext, hash: hashApiKey(plaintext), last4: plaintext.slice(-4) };
}

export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}

export function looksLikeApiKey(token: string): boolean {
  return token.startsWith(API_KEY_PREFIX);
}

/** Revocada gana a caducada: una clave revocada no vuelve a estar «caducada». */
export function apiKeyStatus(key: { expiresAt: Date; revokedAt: Date | null }, now: Date = new Date()): ApiKeyStatus {
  if (key.revokedAt) return 'revoked';
  return key.expiresAt.getTime() <= now.getTime() ? 'expired' : 'active';
}
