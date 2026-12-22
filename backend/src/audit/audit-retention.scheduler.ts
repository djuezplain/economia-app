import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuditLogService } from './audit-log.service.js';

/** Spec 056: los eventos se conservan 12 meses. */
@Injectable()
export class AuditRetentionScheduler {
  constructor(private readonly audit: AuditLogService) {}

  @Cron('0 4 * * *', { timeZone: 'Europe/Madrid' })
  async purge(): Promise<void> {
    await this.audit.purgeExpired();
  }
}
