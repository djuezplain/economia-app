import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { eq } from 'drizzle-orm';
import { DB } from '../db/db.module.js';
import type { Database } from '../db/db.module.js';
import { users } from '../db/schema/index.js';
import { QuotesService, type QuoteCache } from './quotes.service.js';

/** Spec 054 H2: cada día a las 23:30 de Madrid, ya cerrado el mercado de EE. UU. */
@Injectable()
export class QuotesScheduler {
  private readonly logger = new Logger(QuotesScheduler.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly quotes: QuotesService,
  ) {}

  @Cron('30 23 * * *', { timeZone: 'Europe/Madrid' })
  async run(): Promise<void> {
    const active = await this.db.query.users.findMany({ where: eq(users.status, 'ACTIVE'), columns: { id: true } });
    const cache: QuoteCache = new Map();

    for (const { id } of active) {
      try {
        const { updated, failed } = await this.quotes.refreshUser(id, cache);
        if (updated > 0) this.logger.log(`Cotizaciones del usuario ${id}: ${updated} actualizadas.`);
        for (const f of failed) this.logger.warn(`Cotización de ${f.symbol} fallida: ${f.error}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Actualización de cotizaciones fallida para el usuario ${id}: ${message}`);
      }
    }
  }
}
