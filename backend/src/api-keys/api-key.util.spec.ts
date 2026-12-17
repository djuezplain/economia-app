import { describe, expect, it } from 'vitest';
import { apiKeyStatus, generateApiKey, hashApiKey, looksLikeApiKey } from './api-key.util.js';

describe('api-key.util', () => {
  it('genera eco_ + 43 caracteres base64url (32 bytes)', () => {
    const { plaintext } = generateApiKey();
    expect(plaintext).toMatch(/^eco_[A-Za-z0-9_-]{43}$/);
  });

  it('cada clave es distinta', () => {
    expect(generateApiKey().plaintext).not.toBe(generateApiKey().plaintext);
  });

  it('la huella es un sha-256 en hexadecimal que no contiene la clave', () => {
    const { plaintext, hash } = generateApiKey();
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashApiKey(plaintext));
    expect(hash).not.toContain(plaintext);
  });

  it('last4 son los 4 últimos caracteres de la clave', () => {
    const { plaintext, last4 } = generateApiKey();
    expect(last4).toBe(plaintext.slice(-4));
  });

  it('distingue una clave de un JWT', () => {
    expect(looksLikeApiKey(generateApiKey().plaintext)).toBe(true);
    expect(looksLikeApiKey('eyJhbGciOiJIUzI1NiJ9.e30.x')).toBe(false);
  });

  describe('apiKeyStatus', () => {
    const now = new Date('2026-12-17T10:00:00Z');
    const future = new Date('2026-12-18T10:00:00Z');
    const past = new Date('2026-12-16T10:00:00Z');

    it('activa si no ha caducado ni se ha revocado', () => {
      expect(apiKeyStatus({ expiresAt: future, revokedAt: null }, now)).toBe('active');
    });

    it('caducada justo al llegar su fecha', () => {
      expect(apiKeyStatus({ expiresAt: now, revokedAt: null }, now)).toBe('expired');
      expect(apiKeyStatus({ expiresAt: past, revokedAt: null }, now)).toBe('expired');
    });

    it('revocada manda sobre caducada', () => {
      expect(apiKeyStatus({ expiresAt: past, revokedAt: past }, now)).toBe('revoked');
      expect(apiKeyStatus({ expiresAt: future, revokedAt: past }, now)).toBe('revoked');
    });
  });
});
