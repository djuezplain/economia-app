import { Decimal } from 'decimal.js';
import { QuoteError, type FxRate } from './quote-source.js';

/** H4 criterio 2: cotizaciones en la unidad menor de su divisa (peniques, céntimos...). */
const MINOR_UNITS: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };

export function toMajorUnits(price: string, currency: string): { price: Decimal; currency: string } {
  const major = MINOR_UNITS[currency];
  return major ? { price: new Decimal(price).dividedBy(100), currency: major } : { price: new Decimal(price), currency };
}

/** H4 criterio 1: el cambio de la fecha del precio o, si no hay, el último anterior. */
export function pickRate(rates: FxRate[], date: string): string | null {
  const usable = rates.filter((r) => r.date <= date).sort((a, b) => a.date.localeCompare(b.date));
  return usable.at(-1)?.rate ?? null;
}

/** H4 criterio 3: sin cambio no hay precio; nunca se devuelve uno sin convertir. */
export function priceInEur(price: string, currency: string, date: string, rates: FxRate[]): string {
  const major = toMajorUnits(price, currency);
  let eur = major.price;
  if (major.currency !== 'EUR') {
    const rate = pickRate(rates, date);
    if (rate === null || !new Decimal(rate).greaterThan(0)) {
      throw new QuoteError(`No hay tipo de cambio de ${major.currency} a euros para el ${date}.`);
    }
    eur = eur.dividedBy(rate);
  }
  const result = eur.toFixed(8);
  if (!new Decimal(result).greaterThan(0)) throw new QuoteError('La fuente no ha dado un precio válido.');
  return result;
}
