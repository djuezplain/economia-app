import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuditLogService } from '../audit/audit-log.service.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import type { RequestUser } from '../auth/guards/require-active-user.guard.js';
import { ActivityQueryDto } from './dto/activity-query.dto.js';

/** Spec 056: solo lectura de la actividad propia. Mismo guard que las sesiones. */
@Controller('users/me/activity')
@UseGuards(AuthGuard)
export class ActivityController {
  constructor(private readonly audit: AuditLogService) {}

  @Get()
  list(@Query() query: ActivityQueryDto, @Req() req: Request & { user: RequestUser }) {
    return this.audit.list(req.user.id, query.before);
  }
}
