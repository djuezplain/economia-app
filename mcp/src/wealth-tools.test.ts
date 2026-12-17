import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { buildWealthSummary } from './calculations';
import type { ReportData } from './calculations';
import { EconomiaClient } from './client';
import { WealthDataSource, WEALTH_CACHE_MS } from './data';
import { createServer } from './server';
import { posicionesInversion, resumenPatrimonio } from './wealth-tools';

const CONFIG = { baseUrl: 'https://api.example.com', apiKey: 'eco_' + 'a'.repeat(43) };
const ACCOUNT_NUMBER = 'ES9121000418450200051332';

const empty = Object.fromEntries(
  [
    'bankAccounts', 'bankAccountBalances', 'cashHoldings', 'cashBalances', 'stocks', 'stockPurchases', 'stockSales',
    'stockValuations', 'stockDividends', 'funds', 'fundPurchases', 'fundSales', 'fundValuations', 'fundDividends', 'cryptos',
    'cryptoPurchases', 'cryptoValuations', 'vehicles', 'vehicleValuations', 'pensionPlans', 'pensionPlanValuations',
    'pensionPlanContributions',
  ].map((k) => [k, []]),
);

/** Las mismas cifras que el test de `buildWealthSummary`, más una posición cerrada y números de cuenta reales. */
const DATA = {
  ...empty,
  bankAccounts: [{ id: 'k', bank: 'Banco', alias: 'Nómina', accountNumber: ACCOUNT_NUMBER }],
  bankAccountBalances: [{ bankAccountId: 'k', euros: '40.00', date: '2026-03-01' }],
  cashHoldings: [{ id: 'c', location: 'Cartera' }],
  cashBalances: [{ cashHoldingId: 'c', amount: '25.50', date: '2026-03-02' }],
  stocks: [
    { id: 'a', stock: 'Parcial', custodyBank: 'Broker' },
    { id: 'z', stock: 'Cerrada', custodyBank: 'Broker' },
  ],
  stockPurchases: [
    { id: '1', stockId: 'a', shareCount: '10', purchasePrice: '5', date: '2025-01-01', createdAt: '2025-01-01' },
    { id: '2', stockId: 'z', shareCount: '5', purchasePrice: '2', date: '2025-01-01', createdAt: '2025-01-01' },
  ],
  stockSales: [
    { id: 's1', stockId: 'a', shareCount: '4', salePrice: '8', date: '2025-02-01', createdAt: '2' },
    { id: 's2', stockId: 'z', shareCount: '5', salePrice: '3', date: '2025-02-01', createdAt: '2' },
  ],
  stockValuations: [
    { stockId: 'a', pricePerShare: '10', date: '2026-03-01' },
    { stockId: 'z', pricePerShare: '3', date: '2026-03-01' },
  ],
  stockDividends: [{ stockId: 'a', netAmount: '3.50' }],
  vehicles: [{ id: 'v', brandModel: 'Coche', plate: '1234ABC', purchasePrice: '9000', purchaseDate: '2020-01-01' }],
  vehicleValuations: [{ vehicleId: 'v', value: '6000', date: '2026-01-01' }],
} as unknown as ReportData;

function apiFor(data: ReportData) {
  const paths: Record<string, keyof ReportData> = {
    '/bank-accounts': 'bankAccounts', '/bank-account-balances': 'bankAccountBalances', '/cash-holdings': 'cashHoldings',
    '/cash-balances': 'cashBalances', '/stocks': 'stocks', '/stock-purchases': 'stockPurchases', '/stock-sales': 'stockSales',
    '/stock-valuations': 'stockValuations', '/stock-dividends': 'stockDividends', '/funds': 'funds',
    '/fund-purchases': 'fundPurchases', '/fund-sales': 'fundSales', '/fund-valuations': 'fundValuations',
    '/fund-dividends': 'fundDividends', '/cryptos': 'cryptos', '/crypto-purchases': 'cryptoPurchases',
    '/crypto-valuations': 'cryptoValuations', '/vehicles': 'vehicles', '/vehicle-valuations': 'vehicleValuations',
    '/pension-plans': 'pensionPlans', '/pension-plan-valuations': 'pensionPlanValuations',
    '/pension-plan-contributions': 'pensionPlanContributions',
  };
  return vi.fn<typeof fetch>(async (url) => {
    const key = paths[new URL(String(url)).pathname];
    if (!key) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(data[key]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
}

const sourceWith = (fetchImpl: typeof fetch, now?: () => number) =>
  new WealthDataSource(new EconomiaClient(CONFIG, { fetchImpl }), now);

describe('resumen_patrimonio', () => {
  it('da las mismas cifras que el informe con los mismos datos', async () => {
    const expected = buildWealthSummary(DATA);

    const result = await resumenPatrimonio(sourceWith(apiFor(DATA)));

    expect(result.patrimonioTotal).toBe(expected.total);
    expect(result.liquidez).toBe(expected.liquid);
    expect(result.liquidezPorcentaje).toBe(expected.liquidPercent);
    expect(result.categorias.map((c) => [c.categoria, c.valor, c.porcentaje])).toEqual(
      expected.categories.map((c) => [c.label, c.value, c.percent]),
    );
    // 40 de cuenta + 25,50 de efectivo + 6 acciones a 10 + 6.000 del vehículo.
    expect(result.patrimonioTotal).toBe('6125.50');
  });

  it('enmascara los números de cuenta: nunca salen completos', async () => {
    const result = await resumenPatrimonio(sourceWith(apiFor(DATA)));

    const text = JSON.stringify(result);
    expect(text).not.toContain(ACCOUNT_NUMBER);
    expect(text).toContain('1332');
    expect(result.cuentasBancarias[0]).toMatchObject({ nombre: 'Banco · Nómina', saldo: '40.00' });
  });

  it('lista lo que no suma por no tener valoración ni saldo', async () => {
    const data = { ...DATA, cashBalances: [] } as ReportData;

    const result = await resumenPatrimonio(sourceWith(apiFor(data)));

    expect(result.sinValoracionNiSaldo).toContain('Cartera');
    expect(result.efectivo[0]).toMatchObject({ ubicacion: 'Cartera', importe: null });
  });
});

describe('posiciones_inversion', () => {
  it('da las mismas posiciones que el informe y deja fuera las cerradas', async () => {
    const expected = buildWealthSummary(DATA).positions;

    const result = await posicionesInversion(sourceWith(apiFor(DATA)));

    expect(result.posiciones).toHaveLength(expected.length);
    expect(result.posiciones.map((p) => p.nombre)).not.toContain('Cerrada');
    expect(result.posiciones.find((p) => p.nombre === 'Parcial')).toMatchObject({
      categoria: 'Acciones',
      invertido: '30.00',
      valorActual: '60.00',
      dividendos: '3.50',
      plusvaliaRealizada: '12.00',
      fechaAdquisicion: '2025-01-01',
    });
  });

  it('filtra por categoría', async () => {
    const stocks = await posicionesInversion(sourceWith(apiFor(DATA)), 'stocks');
    const vehicles = await posicionesInversion(sourceWith(apiFor(DATA)), 'vehicles');

    expect(stocks.posiciones.map((p) => p.nombre)).toEqual(['Parcial']);
    expect(vehicles.posiciones.map((p) => p.nombre)).toEqual(['Coche']);
  });
});

describe('carga de datos', () => {
  it('reutiliza la carga unos segundos para no gastar la cuota de la clave', async () => {
    const fetchImpl = apiFor(DATA);
    let now = 1_000;
    const source = sourceWith(fetchImpl, () => now);

    await resumenPatrimonio(source);
    await posicionesInversion(source);
    expect(fetchImpl).toHaveBeenCalledTimes(22);

    now += WEALTH_CACHE_MS;
    await resumenPatrimonio(source);
    expect(fetchImpl).toHaveBeenCalledTimes(44);
  });

  it('si una lista falla, falla todo y el siguiente intento vuelve a cargar', async () => {
    const ok = apiFor(DATA);
    let failing = true;
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) =>
      failing && String(url).endsWith('/funds') ? new Response('{}', { status: 429, headers: { 'Retry-After': '5' } }) : ok(url, init),
    );
    const source = sourceWith(fetchImpl);

    await expect(resumenPatrimonio(source)).rejects.toThrow(/límite de 60 consultas/);
    failing = false;
    await expect(resumenPatrimonio(source)).resolves.toMatchObject({ patrimonioTotal: '6125.50' });
  });
});

describe('servidor MCP', () => {
  async function connect(fetchImpl: typeof fetch) {
    const server = createServer(new EconomiaClient(CONFIG, { fetchImpl }));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(clientSide);
    return client;
  }
  const textOf = (result: Awaited<ReturnType<Client['callTool']>>) => (result.content as Array<{ text: string }>)[0].text;

  it('expone las herramientas, todas de solo lectura', async () => {
    const client = await connect(apiFor(DATA));

    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['flujo_de_caja', 'listar_movimientos', 'posiciones_inversion', 'resumen_patrimonio']));
    for (const tool of tools) expect(tool.description).toMatch(/Solo lectura/);
  });

  it('resumen_patrimonio devuelve el JSON con las cifras', async () => {
    const client = await connect(apiFor(DATA));

    const result = await client.callTool({ name: 'resumen_patrimonio', arguments: {} });

    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toMatchObject({ patrimonioTotal: '6125.50', liquidez: '65.50' });
  });

  it('posiciones_inversion acepta la categoría y rechaza una desconocida', async () => {
    const client = await connect(apiFor(DATA));

    const ok = await client.callTool({ name: 'posiciones_inversion', arguments: { categoria: 'stocks' } });
    expect(JSON.parse(textOf(ok)).posiciones).toHaveLength(1);

    const bad = await client.callTool({ name: 'posiciones_inversion', arguments: { categoria: 'oro' } });
    expect(bad.isError).toBe(true);
  });

  it('un fallo de la API llega como error con un mensaje claro y sin datos parciales', async () => {
    const client = await connect(vi.fn<typeof fetch>(async () => new Response('{}', { status: 401 })));

    const result = await client.callTool({ name: 'resumen_patrimonio', arguments: {} });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/no es válida, ha caducado o se ha revocado/);
    expect(textOf(result)).not.toContain(CONFIG.apiKey);
  });

  it('un error inesperado no filtra detalles internos', async () => {
    const client = await connect(vi.fn<typeof fetch>(async () => new Response('[1,2]', { status: 200 })));

    const result = await client.callTool({ name: 'resumen_patrimonio', arguments: {} });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/error inesperado/);
  });
});
