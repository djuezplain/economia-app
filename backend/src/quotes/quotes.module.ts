import { Module } from '@nestjs/common';
import { AuthGuardModule } from '../auth/guards/auth-guard.module.js';
import { QUOTE_SOURCE } from './quote-source.js';
import { QuotesController } from './quotes.controller.js';
import { QuotesScheduler } from './quotes.scheduler.js';
import { QuotesService } from './quotes.service.js';
import { YahooQuoteSource } from './yahoo-quote-source.js';

/** Spec 054: cotizaciones automáticas. */
@Module({
  imports: [AuthGuardModule],
  controllers: [QuotesController],
  providers: [QuotesService, QuotesScheduler, { provide: QUOTE_SOURCE, useClass: YahooQuoteSource }],
})
export class QuotesModule {}
