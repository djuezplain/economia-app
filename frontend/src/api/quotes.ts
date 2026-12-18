import { api } from './client';

// Spec 054. Espejo de `quotes.service.ts` en el backend.
export type QuoteKind = 'stocks' | 'funds' | 'cryptos';

export interface QuoteMatch {
  symbol: string;
  name: string;
  exchange: string;
}

export interface QuotePreview {
  symbol: string;
  name: string;
  price: string;
  currency: string;
  date: string;
  priceEur: string;
}

export interface QuoteRefreshResult {
  updated: number;
  upToDate: number;
  failed: Array<{ name: string; symbol: string; error: string }>;
}

export function searchQuotes(query: string, kind: QuoteKind): Promise<QuoteMatch[]> {
  return api.get<QuoteMatch[]>(`/quotes/search?q=${encodeURIComponent(query)}&kind=${kind}`);
}

export function previewQuote(symbol: string): Promise<QuotePreview> {
  return api.get<QuotePreview>(`/quotes/preview?symbol=${encodeURIComponent(symbol)}`);
}

export function linkQuote(kind: QuoteKind, id: string, symbol: string): Promise<QuotePreview> {
  return api.put<QuotePreview>(`/quotes/links/${kind}/${id}`, { symbol });
}

export function unlinkQuote(kind: QuoteKind, id: string): Promise<void> {
  return api.delete<void>(`/quotes/links/${kind}/${id}`);
}

export function refreshQuotes(): Promise<QuoteRefreshResult> {
  return api.post<QuoteRefreshResult>('/quotes/refresh', {});
}
