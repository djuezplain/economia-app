import { afterEach, vi } from 'vitest';
import { YahooQuoteSource } from './yahoo-quote-source.js';

/** Respuestas recortadas de las reales (2026-12-18). Ningún test sale a internet. */
function respond(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('YahooQuoteSource (spec 054)', () => {
  const source = new YahooQuoteSource();
  afterEach(() => vi.unstubAllGlobals());

  it('busca y descarta tipos que no interesan', async () => {
    respond({
      quotes: [
        { symbol: 'SAN.MC', longname: 'Banco Santander, S.A.', exchDisp: 'Madrid', quoteType: 'EQUITY' },
        { symbol: 'SAN=F', shortname: 'Futuro', quoteType: 'FUTURE' },
      ],
    });
    expect(await source.search('santander')).toEqual([{ symbol: 'SAN.MC', name: 'Banco Santander, S.A.', exchange: 'Madrid', type: 'EQUITY' }]);
  });

  it('da el precio con la fecha de la zona horaria de la bolsa', async () => {
    respond({
      chart: {
        result: [{ meta: { currency: 'EUR', longName: 'Fondo', regularMarketPrice: 61.3779, regularMarketTime: Date.UTC(2026, 11, 16, 23, 30) / 1000, exchangeTimezoneName: 'Europe/Madrid' } }],
      },
    });
    expect(await source.latest('0P00000RQC.F')).toEqual({ symbol: '0P00000RQC.F', name: 'Fondo', price: '61.3779', currency: 'EUR', date: '2026-12-17' });
  });

  it('pide el cambio frente al euro y salta los días sin cierre', async () => {
    const fetchMock = respond({
      chart: { result: [{ meta: { exchangeTimezoneName: 'UTC' }, timestamp: [Date.UTC(2026, 11, 10) / 1000, Date.UTC(2026, 11, 11) / 1000], indicators: { quote: [{ close: [1.07, null] }] } }] },
    });
    expect(await source.eurRates('USD')).toEqual([{ date: '2026-12-10', rate: '1.07' }]);
    expect(fetchMock.mock.calls[0][0]).toContain('EURUSD%3DX');
  });

  it('no llega a pedir un símbolo no válido', async () => {
    const fetchMock = respond({});
    await expect(source.latest('../etc')).rejects.toThrow('Símbolo no válido.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [404, /no conoce/],
    [429, /limitando/],
    [500, /error \(500\)/],
  ])('traduce el estado %i', async (status, message) => {
    respond({}, status);
    await expect(source.latest('SAN.MC')).rejects.toThrow(message);
  });

  it('traduce un fallo de red o un timeout', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError')));
    await expect(source.latest('SAN.MC')).rejects.toThrow(/conectar/);
  });

  it('una respuesta sin precio es un error', async () => {
    respond({ chart: { result: [{ meta: { currency: 'EUR' } }] } });
    await expect(source.latest('SAN.MC')).rejects.toThrow(/Sin precio/);
  });
});
