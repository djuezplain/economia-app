import { api } from './client';

// Spec 053 H1–H2. Espejo de `ApiKeySummary` y `CreatedApiKey` del backend
// (`src/api-keys/api-keys.service.ts`). Nunca incluye el hash; la clave
// completa solo llega en la respuesta de `createApiKey`.
export type ApiKeyStatus = 'active' | 'expired' | 'revoked';
export type ApiKeyExpiryDays = 30 | 90 | 365;

export interface ApiKeySummary {
  id: string;
  name: string;
  last4: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  status: ApiKeyStatus;
}

export interface CreatedApiKey extends ApiKeySummary {
  key: string;
}

export const MAX_ACTIVE_API_KEYS = 5;

export function listApiKeys(): Promise<ApiKeySummary[]> {
  return api.get<ApiKeySummary[]>('/users/me/api-keys');
}

export function createApiKey(name: string, expiresInDays: ApiKeyExpiryDays, code?: string): Promise<CreatedApiKey> {
  return api.post<CreatedApiKey>('/users/me/api-keys', { name, expiresInDays, ...(code ? { code } : {}) });
}

export function revokeApiKey(id: string): Promise<void> {
  return api.delete<void>(`/users/me/api-keys/${id}`);
}
