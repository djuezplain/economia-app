/** Spec 054: punto de sustitución de la fuente de precios (hoy, Yahoo Finance). */
export const QUOTE_SOURCE = Symbol('QUOTE_SOURCE');

export type QuoteType = 'EQUITY' | 'ETF' | 'MUTUALFUND' | 'CRYPTOCURRENCY';

export interface QuoteMatch {
  symbol: string;
  name: string;
  exchange: string;
  type: QuoteType;
}

export interface Quote {
  symbol: string;
  name: string;
  /** Precio en la divisa de cotización, tal cual lo publica la fuente. */
  price: string;
  currency: string;
  /** Fecha del precio en la zona horaria de la bolsa, `AAAA-MM-DD`. */
  date: string;
}

export interface FxRate {
  date: string;
  /** Unidades de la divisa por 1 euro. */
  rate: string;
}

export interface QuoteSource {
  search(query: string): Promise<QuoteMatch[]>;
  latest(symbol: string): Promise<Quote>;
  /** Cambios diarios recientes de `currency` frente al euro. */
  eurRates(currency: string): Promise<FxRate[]>;
}

/** Fallo de la fuente con un mensaje que se puede enseñar al usuario. */
export class QuoteError extends Error {}
