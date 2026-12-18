import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RequireActiveUserGuard } from '../auth/guards/require-active-user.guard.js';
import type { RequestUser } from '../auth/guards/require-active-user.guard.js';
import { RateLimit } from '../common/rate-limit.guard.js';
import { QuotesRateLimitGuard } from './quotes-rate-limit.guard.js';
import { QuoteSymbolDto, SearchQuotesDto } from './quotes.dto.js';
import { QUOTE_KINDS, QuotesService, type QuoteKind } from './quotes.service.js';

const KIND = new ParseEnumPipe(Object.fromEntries(QUOTE_KINDS.map((k) => [k, k])));
const PER_MINUTE = { limit: 30, windowMs: 60_000 };

@Controller('quotes')
@UseGuards(AuthGuard, RequireActiveUserGuard, QuotesRateLimitGuard)
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  @Get('search')
  @RateLimit(PER_MINUTE)
  search(@Query() { q, kind }: SearchQuotesDto) {
    return this.quotes.search(q, kind);
  }

  @Get('preview')
  @RateLimit(PER_MINUTE)
  preview(@Query() { symbol }: QuoteSymbolDto) {
    return this.quotes.preview(symbol);
  }

  @Put('links/:kind/:id')
  @RateLimit(PER_MINUTE)
  link(
    @Param('kind', KIND) kind: QuoteKind,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() { symbol }: QuoteSymbolDto,
    @Req() req: Request & { user: RequestUser },
  ) {
    return this.quotes.link(req.user.id, kind, id, symbol);
  }

  @Delete('links/:kind/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  unlink(@Param('kind', KIND) kind: QuoteKind, @Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request & { user: RequestUser }) {
    return this.quotes.unlink(req.user.id, kind, id);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ limit: 3, windowMs: 10 * 60_000 })
  refresh(@Req() req: Request & { user: RequestUser }) {
    return this.quotes.refreshUser(req.user.id);
  }
}
