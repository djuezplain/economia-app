import { BadGatewayException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, isNotNull } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { DB } from '../db/db.module.js';
import type { Database } from '../db/db.module.js';
import {
  cryptoPurchases,
  cryptoValuations,
  cryptos,
  fundPurchases,
  fundSales,
  fundValuations,
  funds,
  stockPurchases,
  stockSales,
  stockValuations,
  stocks,
} from '../db/schema/index.js';
import { QUOTE_SOURCE, QuoteError, type FxRate, type Quote, type QuoteMatch, type QuoteSource, type QuoteType } from './quote-source.js';
import { priceInEur, toMajorUnits } from './quotes.calculations.js';

export const QUOTE_KINDS = ['stocks', 'funds', 'cryptos'] as const;
export type QuoteKind = (typeof QUOTE_KINDS)[number];

const TYPES_BY_KIND: Record<QuoteKind, QuoteType[]> = {
  stocks: ['EQUITY', 'ETF'],
  funds: ['MUTUALFUND', 'ETF'],
  cryptos: ['CRYPTOCURRENCY'],
};

export interface QuotePreview extends Quote {
  priceEur: string;
}

export interface RefreshResult {
  updated: number;
  upToDate: number;
  failed: Array<{ name: string; symbol: string; error: string }>;
}

interface LinkedPosition {
  id: string;
  name: string;
  symbol: string;
}

/** Precios ya pedidos en una pasada: un símbolo repetido se consulta una vez. */
export type QuoteCache = Map<string, Promise<QuotePreview>>;

@Injectable()
export class QuotesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(QUOTE_SOURCE) private readonly source: QuoteSource,
  ) {}

  async search(query: string, kind: QuoteKind): Promise<QuoteMatch[]> {
    const matches = await asHttp(() => this.source.search(query));
    return matches.filter((m) => TYPES_BY_KIND[kind].includes(m.type));
  }

  preview(symbol: string): Promise<QuotePreview> {
    return asHttp(() => this.quoteInEur(symbol));
  }

  /** H1: solo se vincula si la fuente da un precio convertible a euros. */
  async link(userId: string, kind: QuoteKind, id: string, symbol: string): Promise<QuotePreview> {
    await this.assertOwn(userId, kind, id);
    const quote = await this.preview(symbol);
    await this.setLink(kind, id, quote.symbol, quote.name.slice(0, 200));
    return quote;
  }

  async unlink(userId: string, kind: QuoteKind, id: string): Promise<void> {
    await this.assertOwn(userId, kind, id);
    await this.setLink(kind, id, null, null);
  }

  /** H2/H3: anota el último precio de cada posición vinculada y con unidades. */
  async refreshUser(userId: string, cache: QuoteCache = new Map()): Promise<RefreshResult> {
    const result: RefreshResult = { updated: 0, upToDate: 0, failed: [] };

    for (const kind of QUOTE_KINDS) {
      for (const position of await this.heldLinkedPositions(userId, kind)) {
        try {
          let pending = cache.get(position.symbol);
          if (!pending) cache.set(position.symbol, (pending = this.quoteInEur(position.symbol)));
          const quote = await pending;
          if (await this.saveValuation(kind, position.id, quote)) result.updated++;
          else result.upToDate++;
        } catch (err) {
          // H5 criterio 1: un valor que falla no detiene el resto.
          if (!(err instanceof QuoteError)) throw err;
          result.failed.push({ name: position.name, symbol: position.symbol, error: err.message });
        }
      }
    }
    return result;
  }

  private async quoteInEur(symbol: string): Promise<QuotePreview> {
    const quote = await this.source.latest(symbol);
    const { currency } = toMajorUnits(quote.price, quote.currency);
    const rates: FxRate[] = currency === 'EUR' ? [] : await this.source.eurRates(currency);
    return { ...quote, priceEur: priceInEur(quote.price, quote.currency, quote.date, rates) };
  }

  /** H2 criterios 2 y 3: nada si ya hay una valoración (manual o automática) en esa fecha. */
  private async saveValuation(kind: QuoteKind, id: string, { date, priceEur }: QuotePreview): Promise<boolean> {
    const base = { date, source: 'AUTO' as const };
    if (kind === 'stocks') {
      const found = await this.db.query.stockValuations.findFirst({ where: and(eq(stockValuations.stockId, id), eq(stockValuations.date, date)) });
      if (found) return false;
      const rows = await this.db.insert(stockValuations).values({ ...base, stockId: id, pricePerShare: priceEur }).onConflictDoNothing().returning();
      return rows.length > 0;
    }
    if (kind === 'funds') {
      const found = await this.db.query.fundValuations.findFirst({ where: and(eq(fundValuations.fundId, id), eq(fundValuations.date, date)) });
      if (found) return false;
      const rows = await this.db.insert(fundValuations).values({ ...base, fundId: id, pricePerShare: priceEur }).onConflictDoNothing().returning();
      return rows.length > 0;
    }
    const found = await this.db.query.cryptoValuations.findFirst({ where: and(eq(cryptoValuations.cryptoId, id), eq(cryptoValuations.date, date)) });
    if (found) return false;
    const rows = await this.db.insert(cryptoValuations).values({ ...base, cryptoId: id, pricePerUnit: priceEur }).onConflictDoNothing().returning();
    return rows.length > 0;
  }

  private async heldLinkedPositions(userId: string, kind: QuoteKind): Promise<LinkedPosition[]> {
    let positions: Array<{ id: string; name: string; symbol: string | null; bought: string[]; sold: string[] }>;

    if (kind === 'stocks') {
      const rows = await this.db.query.stocks.findMany({ where: and(eq(stocks.userId, userId), isNotNull(stocks.quoteSymbol)) });
      positions = await Promise.all(
        rows.map(async (s) => ({
          id: s.id,
          name: s.stock,
          symbol: s.quoteSymbol,
          bought: (await this.db.select().from(stockPurchases).where(eq(stockPurchases.stockId, s.id))).map((p) => p.shareCount),
          sold: (await this.db.select().from(stockSales).where(eq(stockSales.stockId, s.id))).map((p) => p.shareCount),
        })),
      );
    } else if (kind === 'funds') {
      const rows = await this.db.query.funds.findMany({ where: and(eq(funds.userId, userId), isNotNull(funds.quoteSymbol)) });
      positions = await Promise.all(
        rows.map(async (f) => ({
          id: f.id,
          name: f.fund,
          symbol: f.quoteSymbol,
          bought: (await this.db.select().from(fundPurchases).where(eq(fundPurchases.fundId, f.id))).map((p) => p.shareCount),
          sold: (await this.db.select().from(fundSales).where(eq(fundSales.fundId, f.id))).map((p) => p.shareCount),
        })),
      );
    } else {
      const rows = await this.db.query.cryptos.findMany({ where: and(eq(cryptos.userId, userId), isNotNull(cryptos.quoteSymbol)) });
      positions = await Promise.all(
        rows.map(async (c) => ({
          id: c.id,
          name: c.crypto,
          symbol: c.quoteSymbol,
          bought: (await this.db.select().from(cryptoPurchases).where(eq(cryptoPurchases.cryptoId, c.id))).map((p) => p.quantity),
          sold: [],
        })),
      );
    }

    const sum = (values: string[]) => values.reduce((total, v) => total.plus(v), new Decimal(0));
    return positions.flatMap((p) => (p.symbol && sum(p.bought).greaterThan(sum(p.sold)) ? [{ id: p.id, name: p.name, symbol: p.symbol }] : []));
  }

  /** 404 tanto si no existe como si es de otro usuario. */
  private async assertOwn(userId: string, kind: QuoteKind, id: string): Promise<void> {
    const found =
      kind === 'stocks'
        ? await this.db.query.stocks.findFirst({ where: and(eq(stocks.id, id), eq(stocks.userId, userId)) })
        : kind === 'funds'
          ? await this.db.query.funds.findFirst({ where: and(eq(funds.id, id), eq(funds.userId, userId)) })
          : await this.db.query.cryptos.findFirst({ where: and(eq(cryptos.id, id), eq(cryptos.userId, userId)) });
    if (!found) throw new NotFoundException('Posición no encontrada.');
  }

  private async setLink(kind: QuoteKind, id: string, quoteSymbol: string | null, quoteName: string | null): Promise<void> {
    const values = { quoteSymbol, quoteName, updatedAt: new Date() };
    if (kind === 'stocks') await this.db.update(stocks).set(values).where(eq(stocks.id, id));
    else if (kind === 'funds') await this.db.update(funds).set(values).where(eq(funds.id, id));
    else await this.db.update(cryptos).set(values).where(eq(cryptos.id, id));
  }
}

async function asHttp<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof QuoteError) throw new BadGatewayException(err.message);
    throw err;
  }
}
