import { priceInEur, pickRate, toMajorUnits } from './quotes.calculations.js';

const rates = [
  { date: '2026-12-10', rate: '0.80' },
  { date: '2026-12-11', rate: '0.85' },
];

describe('cálculos de cotizaciones (spec 054)', () => {
  it('pasa peniques a libras', () => {
    const { price, currency } = toMajorUnits('124.275', 'GBp');
    expect([price.toString(), currency]).toEqual(['1.24275', 'GBP']);
  });

  it('en fin de semana usa el último cambio anterior, nunca uno posterior', () => {
    expect(pickRate(rates, '2026-12-13')).toBe('0.85');
    expect(pickRate(rates, '2026-12-10')).toBe('0.80');
    expect(pickRate(rates, '2026-12-09')).toBeNull();
  });

  it('convierte a euros con 8 decimales y deja igual lo que ya está en euros', () => {
    expect(priceInEur('170', 'GBp', '2026-12-11', rates)).toBe('2.00000000');
    expect(priceInEur('61.3779', 'EUR', '2026-12-11', [])).toBe('61.37790000');
  });

  it('sin tipo de cambio da error en vez de un precio sin convertir', () => {
    expect(() => priceInEur('100', 'USD', '2026-12-09', rates)).toThrow(/tipo de cambio/);
  });

  it('rechaza un precio que se queda en cero con 8 decimales', () => {
    expect(() => priceInEur('0.000000001', 'EUR', '2026-12-11', [])).toThrow(/precio válido/);
  });
});
