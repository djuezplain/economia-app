import { Injectable } from '@nestjs/common';
import { QuoteError, type FxRate, type Quote, type QuoteMatch, type QuoteSource, type QuoteType } from './quote-source.js';

const BASE_URL = 'https://query1.finance.yahoo.com';
const TIMEOUT_MS = 10_000;
const TYPES: readonly string[] = ['EQUITY', 'ETF', 'MUTUALFUND', 'CRYPTOCURRENCY'];
export const SYMBOL_REGEX = /^[A-Z0-9.\-=^]{1,32}$/;

interface SearchResponse {
  quotes?: Array<{ symbol?: string; longname?: string; shortname?: string; exchDisp?: string; quoteType?: string }>;
}

interface ChartResponse {
  chart?: {
    result?: Array<{
      meta: {
        currency?: string;
        longName?: string;
        shortName?: string;
        regularMarketPrice?: number;
        regularMarketTime?: number;
        exchangeTimezoneName?: string;
      };
      timestamp?: number[];
      indicators?: { quote?: Array<{ close?: Array<number | null> }> };
    }> | null;
  };
}

/**
 * Spec 054: Yahoo Finance. No es una API oficial y puede cambiar sin aviso,
 * así que toda respuesta se comprueba antes de usarla. Solo salen de aquí
 * símbolos y el texto buscado.
 */
@Injectable()
export class YahooQuoteSource implements QuoteSource {
  async search(query: string): Promise<QuoteMatch[]> {
    const data = await this.get<SearchResponse>(`/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=15&newsCount=0`);
    return (data.quotes ?? []).flatMap((q) =>
      q.symbol && SYMBOL_REGEX.test(q.symbol) && q.quoteType && TYPES.includes(q.quoteType)
        ? [{ symbol: q.symbol, name: q.longname ?? q.shortname ?? q.symbol, exchange: q.exchDisp ?? '', type: q.quoteType as QuoteType }]
        : [],
    );
  }

  async latest(symbol: string): Promise<Quote> {
    const { meta } = await this.chart(symbol, '1d');
    const { currency, regularMarketPrice: price, regularMarketTime: time, exchangeTimezoneName: zone } = meta;
    if (!currency || !price || price <= 0 || !time) throw new QuoteError(`Sin precio disponible para ${symbol}.`);
    return { symbol, name: meta.longName ?? meta.shortName ?? symbol, price: String(price), currency, date: dateInZone(time, zone) };
  }

  async eurRates(currency: string): Promise<FxRate[]> {
    const { meta, timestamp = [], indicators } = await this.chart(`EUR${currency}=X`, '3mo');
    const closes = indicators?.quote?.[0]?.close ?? [];
    return timestamp.flatMap((time, i) => (closes[i] ? [{ date: dateInZone(time, meta.exchangeTimezoneName), rate: String(closes[i]) }] : []));
  }

  private async chart(symbol: string, range: string) {
    if (!SYMBOL_REGEX.test(symbol)) throw new QuoteError('Símbolo no válido.');
    const data = await this.get<ChartResponse>(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`);
    const result = data.chart?.result?.[0];
    if (!result?.meta) throw new QuoteError(`Sin datos para ${symbol}.`);
    return result;
  }

  private async get<T>(path: string): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${BASE_URL}${path}`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new QuoteError('No se ha podido conectar con Yahoo Finance.');
    }
    if (response.status === 404) throw new QuoteError('Yahoo Finance no conoce ese valor.');
    if (response.status === 429) throw new QuoteError('Yahoo Finance está limitando las peticiones. Inténtalo más tarde.');
    if (!response.ok) throw new QuoteError(`Yahoo Finance ha respondido con un error (${response.status}).`);
    try {
      return (await response.json()) as T;
    } catch {
      throw new QuoteError('Respuesta no reconocida de Yahoo Finance.');
    }
  }
}

function dateInZone(epochSeconds: number, timeZone = 'UTC'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(epochSeconds * 1000));
}
