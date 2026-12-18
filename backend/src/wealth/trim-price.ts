import { Decimal } from 'decimal.js';

/**
 * Spec 054: la columna guarda 8 decimales y Postgres los rellena con ceros
 * ("28.50000000"). La API devuelve como mínimo 2 y sin ceros sobrantes.
 */
export function trimPrice<T extends { pricePerShare: string }>(row: T): T {
  const price = new Decimal(row.pricePerShare);
  return { ...row, pricePerShare: price.toFixed(Math.max(2, price.decimalPlaces())) };
}
