import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuditLogService } from '../audit/audit-log.service.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RequireActiveUserGuard } from '../auth/guards/require-active-user.guard.js';
import type { RequestUser } from '../auth/guards/require-active-user.guard.js';
import { MfaService } from '../auth/mfa/mfa.service.js';
import { ApiKeysService } from './api-keys.service.js';
import { CreateApiKeyDto } from './dto/create-api-key.dto.js';

/**
 * Spec 053 H1–H2 (plan.md §2). Solo con sesión normal: estas rutas no están
 * en la lista de rutas permitidas a una clave (T6), así que una clave nunca
 * puede crear ni revocar claves.
 */
@Controller('users/me/api-keys')
@UseGuards(AuthGuard, RequireActiveUserGuard)
export class ApiKeysController {
  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly audit: AuditLogService,
    private readonly mfa: MfaService,
  ) {}

  /** La clave completa solo va en esta respuesta, que no debe quedar en ninguna caché. */
  @Post()
  @Header('Cache-Control', 'no-store')
  async create(@Body() dto: CreateApiKeyDto, @Req() req: Request & { user: RequestUser }) {
    await this.mfa.requireCodeIfEnabled(req.user.id, dto.code, req.ip);
    const created = await this.apiKeys.create(req.user.id, dto.name, dto.expiresInDays);
    await this.audit.record('api_key_created', { userId: req.user.id, ipAddress: req.ip });
    return created;
  }

  @Get()
  list(@Req() req: Request & { user: RequestUser }) {
    return this.apiKeys.list(req.user.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request & { user: RequestUser }): Promise<void> {
    await this.apiKeys.revoke(req.user.id, id);
    await this.audit.record('api_key_revoked', { userId: req.user.id, ipAddress: req.ip });
  }
}
