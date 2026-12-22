import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { DB } from '../db/db.module.js';
import type { Database } from '../db/db.module.js';
import { auditLogs } from '../db/schema/index.js';

/**
 * Grupo 9 (tasks.md T9.1), lista mínima pedida: `login_success`,
 * `login_failed`, `password_reset`, `account_deleted`, `session_revoked`.
 * Se añade `password_changed`, distinto de `password_reset`: son flujos muy
 * distintos (H7, autenticado, exige la contraseña actual — frente a H5, sin
 * sesión, exige un token de un solo uso por email) y conflar ambos bajo la
 * misma acción perdería justo la distinción que un audit log existe para dar.
 */
export type AuditAction =
  | 'login_success'
  | 'login_failed'
  | 'password_reset'
  | 'password_changed'
  | 'account_deleted'
  | 'session_revoked'
  | 'api_key_created'
  | 'api_key_revoked'
  | 'api_key_first_used'
  | 'mfa_enabled'
  | 'mfa_disabled'
  | 'mfa_failed'
  | 'mfa_recovery_used'
  // Spec 056: entrada y salida de datos económicos.
  | 'data_exported'
  | 'data_restored'
  | 'data_imported'
  | 'drive_exported'
  | 'drive_connected'
  | 'drive_disconnected'
  | 'scheduled_export_changed'
  | 'scheduled_export_disabled';

const PAGE_SIZE = 50;
const RETENTION_MONTHS = 12;

export interface RecordAuditEventParams {
  userId?: string | null;
  ipAddress?: string | null;
}

/**
 * Registro de eventos de seguridad clave (`plan.md` §1, tabla `AuditLog`).
 * Deliberadamente "best-effort": un fallo al escribir el log de auditoría
 * (p. ej. la BD está momentáneamente saturada) no debe tumbar el flujo
 * principal que lo dispara (login, borrado de cuenta...) — se registra el
 * error con el logger de Nest y se sigue. Esta clase es la ÚNICA que escribe
 * en `audit_logs`; nada más de la app inserta ahí directamente.
 */
@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(@Inject(DB) private readonly db: Database) {}

  async record(action: AuditAction, params: RecordAuditEventParams = {}): Promise<void> {
    try {
      await this.db.insert(auditLogs).values({
        userId: params.userId ?? null,
        action,
        ipAddress: params.ipAddress ?? null,
      });
    } catch (err) {
      this.logger.error(`No se ha podido registrar el evento de auditoría "${action}".`, err as Error);
    }
  }

  /** Spec 056: los eventos del usuario, del más reciente al más antiguo. */
  async list(userId: string, before?: string) {
    const own = eq(auditLogs.userId, userId);
    if (before) {
      const cursor = await this.db.query.auditLogs.findFirst({ where: and(own, eq(auditLogs.id, before)), columns: { id: true } });
      if (!cursor) throw new BadRequestException('Cursor no válido.');
    }
    const rows = await this.db
      .select({ id: auditLogs.id, action: auditLogs.action, ipAddress: auditLogs.ipAddress, createdAt: auditLogs.createdAt })
      .from(auditLogs)
      // La comparación se hace en la base de datos: `Date` pierde los microsegundos.
      .where(
        before
          ? and(own, sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (select created_at, id from audit_logs where id = ${before})`)
          : own,
      )
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(PAGE_SIZE + 1);
    return { events: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
  }

  /** Spec 056: borra lo que supera el plazo de conservación, tenga usuario o no. */
  async purgeExpired(now = new Date()): Promise<void> {
    const cutoff = new Date(now);
    cutoff.setUTCMonth(cutoff.getUTCMonth() - RETENTION_MONTHS);
    await this.db.delete(auditLogs).where(lt(auditLogs.createdAt, cutoff));
  }
}
