import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/db.module.js';
import { AuditLogService } from './audit-log.service.js';

describe('AuditLogService.purgeExpired', () => {
  it('borra por fecha lo que tiene más de 12 meses', async () => {
    const where = vi.fn((_condition: SQL) => Promise.resolve());
    const service = new AuditLogService({ delete: () => ({ where }) } as unknown as Database);

    await service.purgeExpired(new Date('2026-12-21T10:00:00Z'));

    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(query.sql).toBe('"audit_logs"."created_at" < $1');
    expect(query.params).toEqual(['2025-12-21T10:00:00.000Z']);
  });
});
