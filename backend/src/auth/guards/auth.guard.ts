import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { and, eq, isNull } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { DB } from '../../db/db.module.js';
import type { Database } from '../../db/db.module.js';
import { apiKeys, users } from '../../db/schema/index.js';
import { AuditLogService } from '../../audit/audit-log.service.js';
import { hashApiKey, looksLikeApiKey } from '../../api-keys/api-key.util.js';
import { ApiKeyRateLimiter } from '../../api-keys/api-key-rate-limiter.js';
import { isApiKeyRouteAllowed } from './api-key-routes.js';
import type { RequestUser } from './require-active-user.guard.js';

const LAST_USED_REFRESH_MS = 60_000;

/**
 * Extrae y valida el access token (JWT) del header Authorization, y deja el
 * usuario en `request.user` para el resto de la cadena (p. ej.
 * RequireActiveUserGuard, o los controladores). Se aplica explícitamente con
 * `@UseGuards(AuthGuard)` en cada ruta protegida — no es un guard global de
 * Nest (APP_GUARD), porque la mayoría de rutas de /auth son públicas
 * (login, registro, refresh...) y deben seguir siéndolo.
 *
 * Se resuelve el usuario contra la BD en cada petición (en vez de fiarse solo
 * del payload del JWT) para que un cambio de estado (p. ej. DISABLED) tenga
 * efecto inmediato sin esperar a que el access token expire.
 *
 * Spec 053: además del JWT acepta una clave de acceso personal (`eco_…`), solo
 * de lectura y solo en las rutas de `api-key-routes.ts`.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditLogService,
    private readonly apiKeyLimiter: ApiKeyRateLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: RequestUser }>();
    const token = this.extractBearerToken(request);

    if (!token) {
      throw new UnauthorizedException('No autenticado.');
    }

    if (looksLikeApiKey(token)) {
      return this.authenticateApiKey(context, request, token);
    }

    let payload: { sub: string; auth_time?: number };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Token inválido o caducado.');
    }

    const user = await this.db.query.users.findFirst({ where: eq(users.id, payload.sub) });
    if (!user) {
      throw new UnauthorizedException('El usuario ya no existe.');
    }

    request.user = { id: user.id, status: user.status, authTime: payload.auth_time };
    return true;
  }

  /**
   * Plan.md §3. Primero se autentica (clave y usuario válidos, 401 genérico si
   * no) y después se decide la ruta (403): así una clave inválida no revela
   * qué rutas existen.
   */
  private async authenticateApiKey(
    context: ExecutionContext,
    request: Request & { user?: RequestUser; apiKeyId?: string },
    token: string,
  ): Promise<boolean> {
    const key = await this.db.query.apiKeys.findFirst({ where: eq(apiKeys.keyHash, hashApiKey(token)) });
    const now = new Date();
    if (!key || key.revokedAt || key.expiresAt <= now) {
      throw new UnauthorizedException('Clave no válida o caducada.');
    }

    const user = await this.db.query.users.findFirst({ where: eq(users.id, key.userId) });
    if (!user) {
      throw new UnauthorizedException('Clave no válida o caducada.');
    }

    const verdict = this.apiKeyLimiter.consume(key.id);
    if (!verdict.allowed) {
      context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(verdict.retryAfterSeconds));
      throw new HttpException('Demasiadas peticiones con esta clave. Inténtalo de nuevo en un minuto.', HttpStatus.TOO_MANY_REQUESTS);
    }

    if (!isApiKeyRouteAllowed(request.method, request.originalUrl ?? request.url)) {
      throw new ForbiddenException('Esta clave solo permite consultar datos.');
    }

    await this.recordUse(key, request.ip, now);

    request.user = { id: user.id, status: user.status };
    request.apiKeyId = key.id;
    return true;
  }

  /**
   * `last_used_at` se refresca como mucho una vez por minuto para no escribir
   * en cada petición; el primer uso queda en auditoría una sola vez (el
   * `UPDATE … WHERE last_used_at IS NULL` decide quién fue el primero).
   */
  private async recordUse(key: typeof apiKeys.$inferSelect, ipAddress: string | undefined, now: Date): Promise<void> {
    if (key.lastUsedAt === null) {
      const first = await this.db
        .update(apiKeys)
        .set({ lastUsedAt: now })
        .where(and(eq(apiKeys.id, key.id), isNull(apiKeys.lastUsedAt)))
        .returning({ id: apiKeys.id });
      if (first.length > 0) {
        await this.audit.record('api_key_first_used', { userId: key.userId, ipAddress });
      }
      return;
    }
    if (now.getTime() - key.lastUsedAt.getTime() >= LAST_USED_REFRESH_MS) {
      await this.db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, key.id));
    }
  }

  private extractBearerToken(request: Request): string | undefined {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) return undefined;
    return header.slice('Bearer '.length);
  }
}
