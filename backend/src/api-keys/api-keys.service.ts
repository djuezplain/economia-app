import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { DB } from '../db/db.module.js';
import type { Database } from '../db/db.module.js';
import { apiKeys, users } from '../db/schema/index.js';
import { apiKeyStatus, generateApiKey, MAX_ACTIVE_API_KEYS } from './api-key.util.js';
import type { ApiKeyExpiryDays, ApiKeyStatus } from './api-key.util.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Lo que se devuelve de una clave: nunca la huella ni la clave completa. */
export interface ApiKeySummary {
  id: string;
  name: string;
  last4: string;
  createdAt: Date;
  expiresAt: Date;
  lastUsedAt: Date | null;
  status: ApiKeyStatus;
}

export interface CreatedApiKey extends ApiKeySummary {
  /** La clave completa: solo existe en esta respuesta, no se guarda. */
  key: string;
}

/**
 * Spec 053 H1–H2 (plan.md §1–2). Todas las consultas filtran por `userId`;
 * revocar una clave ajena es indistinguible de revocar una que no existe.
 */
@Injectable()
export class ApiKeysService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async create(userId: string, name: string, expiresInDays: ApiKeyExpiryDays): Promise<CreatedApiKey> {
    const generated = generateApiKey();
    const expiresAt = new Date(Date.now() + expiresInDays * DAY_MS);

    const row = await this.db.transaction(async (tx) => {
      // Se bloquea la fila del usuario para que dos creaciones simultáneas no
      // se salten el tope de claves activas.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');

      const [{ active }] = await tx
        .select({ active: sql<number>`count(*)::int` })
        .from(apiKeys)
        .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt), gt(apiKeys.expiresAt, new Date())));
      if (active >= MAX_ACTIVE_API_KEYS) {
        throw new ConflictException(`Ya tienes ${MAX_ACTIVE_API_KEYS} claves activas. Revoca alguna para crear otra.`);
      }

      const [created] = await tx
        .insert(apiKeys)
        .values({ userId, name: name.trim(), keyHash: generated.hash, last4: generated.last4, expiresAt })
        .returning();
      return created;
    });

    return { ...this.summarize(row), key: generated.plaintext };
  }

  async list(userId: string): Promise<ApiKeySummary[]> {
    const rows = await this.db.select().from(apiKeys).where(eq(apiKeys.userId, userId)).orderBy(desc(apiKeys.createdAt));
    return rows.map((row) => this.summarize(row));
  }

  /** Idempotente: revocar una clave ya revocada no cambia su fecha de revocación. */
  async revoke(userId: string, id: string): Promise<void> {
    const [key] = await this.db
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)));
    if (!key) throw new NotFoundException('Clave no encontrada.');

    await this.db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)));
  }

  private summarize(row: typeof apiKeys.$inferSelect): ApiKeySummary {
    return {
      id: row.id,
      name: row.name,
      last4: row.last4,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      lastUsedAt: row.lastUsedAt,
      status: apiKeyStatus(row),
    };
  }
}
