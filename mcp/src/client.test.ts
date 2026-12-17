import { describe, expect, it, vi } from 'vitest';
import { EconomiaClient, EconomiaError, MAX_PAGES } from './client';

const CONFIG = { baseUrl: 'https://api.example.com', apiKey: 'eco_' + 'a'.repeat(43) };

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });

function clientWith(fetchImpl: typeof fetch, timeoutMs?: number) {
  return new EconomiaClient(CONFIG, { fetchImpl, timeoutMs });
}

const page = (items: number[], pageNo: number, totalItems: number) => ({ items, page: pageNo, limit: 200, totalItems });

describe('EconomiaClient.get', () => {
  it('hace un GET con la clave en Authorization y los parámetros en la URL', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ ok: true }));

    const result = await clientWith(fetchImpl).get<{ ok: boolean }>('/categories', { type: 'EXPENSE', q: undefined, page: 2 });

    expect(result).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe('https://api.example.com/categories?type=EXPENSE&page=2');
    expect(init?.method).toBe('GET');
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${CONFIG.apiKey}`);
    expect(init?.body).toBeUndefined();
  });

  const cases: Array<[number, RegExp]> = [
    [401, /no es válida, ha caducado o se ha revocado/],
    [403, /solo lectura/],
    [404, /no ha encontrado/],
    [500, /error interno \(500\)/],
    [503, /error interno \(503\)/],
    [418, /rechazado la consulta \(418\)/],
  ];
  it.each(cases)('traduce el %i a un mensaje claro', async (status, message) => {
    const client = clientWith(vi.fn<typeof fetch>().mockResolvedValue(json({ message: 'detalle interno' }, { status })));

    await expect(client.get('/x')).rejects.toThrow(message);
    await expect(client.get('/x')).rejects.toBeInstanceOf(EconomiaError);
  });

  it('el mensaje de error no filtra el cuerpo de la respuesta ni la clave', async () => {
    const client = clientWith(vi.fn<typeof fetch>().mockResolvedValue(json({ message: 'SELECT * FROM users' }, { status: 500 })));

    const error = await client.get('/x').catch((e: Error) => e);

    expect((error as Error).message).not.toContain('SELECT');
    expect((error as Error).message).not.toContain(CONFIG.apiKey);
  });

  it('en un 429 indica cuánto esperar', async () => {
    const client = clientWith(vi.fn<typeof fetch>().mockResolvedValue(json({}, { status: 429, headers: { 'Retry-After': '42' } })));

    await expect(client.get('/x')).rejects.toThrow(/60 consultas por minuto.*42 segundos/);
  });

  it('en un 429 sin Retry-After sugiere esperar un minuto', async () => {
    const client = clientWith(vi.fn<typeof fetch>().mockResolvedValue(json({}, { status: 429 })));

    await expect(client.get('/x')).rejects.toThrow(/Espera un minuto/);
  });

  it('un fallo de red se explica sin mostrar el error interno', async () => {
    const client = clientWith(vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed: ECONNREFUSED 10.0.0.1')));

    const error = await client.get('/x').catch((e: Error) => e);

    expect(error).toBeInstanceOf(EconomiaError);
    expect((error as Error).message).toMatch(/No se ha podido conectar con la API/);
    expect((error as Error).message).not.toContain('10.0.0.1');
  });

  it('si la API tarda más que el tiempo máximo, lo dice', async () => {
    const fetchImpl = vi.fn<typeof fetch>((_url, init) => {
      const signal = init?.signal as AbortSignal;
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    });

    await expect(clientWith(fetchImpl, 20).get('/x')).rejects.toThrow(/no ha respondido/);
  });

  it('una respuesta que no es JSON es un error, no un resultado', async () => {
    const client = clientWith(vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>', { status: 200 })));

    await expect(client.get('/x')).rejects.toThrow(/no se puede leer/);
  });
});

describe('EconomiaClient.getAll', () => {
  it('une las páginas hasta llegar al total', async () => {
    const all = Array.from({ length: 450 }, (_, i) => i);
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      const p = Number(new URL(String(url)).searchParams.get('page'));
      return json(page(all.slice((p - 1) * 200, p * 200), p, 450));
    });

    const result = await clientWith(fetchImpl).getAll<number>('/transactions', { type: 'EXPENSE' });

    expect(result).toEqual(all);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const first = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(first.searchParams.get('type')).toBe('EXPENSE');
    expect(first.searchParams.get('limit')).toBe('200');
  });

  it('un listado vacío no pide más páginas', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json(page([], 1, 0)));

    expect(await clientWith(fetchImpl).getAll('/transactions')).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('si una página falla, falla todo: no devuelve la parte ya leída', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(page(Array(200).fill(1), 1, 450)))
      .mockResolvedValueOnce(json({}, { status: 429, headers: { 'Retry-After': '10' } }));

    await expect(clientWith(fetchImpl).getAll('/transactions')).rejects.toThrow(/límite de 60 consultas/);
  });

  it('si hay más de MAX_PAGES páginas, falla en vez de recortar', async () => {
    const total = MAX_PAGES * 200 + 1;
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      const p = Number(new URL(String(url)).searchParams.get('page'));
      return json(page(Array(200).fill(p), p, total));
    });

    await expect(clientWith(fetchImpl).getAll('/transactions')).rejects.toThrow(/demasiados resultados/);
    expect(fetchImpl).toHaveBeenCalledTimes(MAX_PAGES);
  });

  it('un listado con formato inesperado es un error', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ items: 'no', totalItems: 1 }));

    await expect(clientWith(fetchImpl).getAll('/transactions')).rejects.toThrow(/formato inesperado/);
  });
});
