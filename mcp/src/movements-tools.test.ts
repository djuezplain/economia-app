import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { buildCashFlow } from './calculations';
import { EconomiaClient, MAX_PAGES } from './client';
import { flujoDeCaja, listarMovimientos, MAX_MOVEMENTS_PER_CALL } from './movements-tools';
import { createServer } from './server';

const CONFIG = { baseUrl: 'https://api.example.com', apiKey: 'eco_' + 'a'.repeat(43) };
const CATEGORIES = [
  { id: 'c1', name: 'Nómina', parentId: null },
  { id: 'c2', name: 'Alquiler', parentId: null },
];

const tx = (i: number, over: Record<string, unknown> = {}) => ({
  id: `t${i}`,
  userId: 'u1',
  type: 'EXPENSE',
  date: '2026-01-15',
  categoryId: 'c2',
  subcategoryId: null,
  concept: `Concepto ${i}`,
  merchant: null,
  amount: '10.00',
  paymentMethod: 'CARD',
  createdAt: '2026-01-15T00:00:00Z',
  updatedAt: '2026-01-15T00:00:00Z',
  receiptId: null,
  ...over,
});

const FLOW_TX = [
  tx(1, { type: 'INCOME', date: '2024-11-10', amount: '1000.00', categoryId: 'c1' }),
  tx(2, { type: 'EXPENSE', date: '2024-11-15', amount: '400.00' }),
  tx(3, { type: 'INCOME', date: '2025-01-10', amount: '1200.50', categoryId: 'c1' }),
  tx(4, { type: 'EXPENSE', date: '2025-01-20', amount: '300.25' }),
  tx(5, { type: 'EXPENSE', date: '2099-01-01', amount: '999.00' }), // futuro: no cuenta
];

/** Simula `GET /transactions` (filtrado, orden y paginación como el backend) y `GET /categories`. */
function api(all: ReturnType<typeof tx>[]) {
  return vi.fn<typeof fetch>(async (url) => {
    const u = new URL(String(url));
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname === '/categories') return json(CATEGORIES);
    if (u.pathname !== '/transactions') return new Response('{}', { status: 404 });
    const q = u.searchParams;
    const matching = all.filter((t) => (!q.get('type') || t.type === q.get('type')) && (!q.get('dateFrom') || t.date >= q.get('dateFrom')!));
    const page = Number(q.get('page') ?? 1);
    const limit = Number(q.get('limit') ?? 50);
    return json({
      items: matching.slice((page - 1) * limit, page * limit),
      page,
      limit,
      totalItems: matching.length,
      summary: { total: '123.45', averagePerMonth: '61.72' },
    });
  });
}

const clientWith = (fetchImpl: typeof fetch) => new EconomiaClient(CONFIG, { fetchImpl });

describe('listar_movimientos', () => {
  it('pide como mucho 100 por llamada, aunque el servidor admita 200', async () => {
    const fetchImpl = api(Array.from({ length: 250 }, (_, i) => tx(i)));

    const result = await listarMovimientos(clientWith(fetchImpl));

    expect(result.movimientos).toHaveLength(MAX_MOVEMENTS_PER_CALL);
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.searchParams.get('limit')).toBe('100');
  });

  it('da el total, las páginas y la siguiente; la última no tiene siguiente', async () => {
    const all = Array.from({ length: 250 }, (_, i) => tx(i));

    const first = await listarMovimientos(clientWith(api(all)));
    const last = await listarMovimientos(clientWith(api(all)), { page: 3 });

    expect(first).toMatchObject({ pagina: 1, totalPaginas: 3, totalMovimientos: 250, paginaSiguiente: 2 });
    expect(last).toMatchObject({ pagina: 3, paginaSiguiente: null });
    expect(last.movimientos).toHaveLength(50);
  });

  it('pasa los filtros a la API y no envía los que no se indican', async () => {
    const fetchImpl = api([tx(1)]);

    await listarMovimientos(clientWith(fetchImpl), { dateFrom: '2026-01-01', type: 'EXPENSE', q: 'luz' });

    const params = new URL(String(fetchImpl.mock.calls[0][0])).searchParams;
    expect(Object.fromEntries(params)).toEqual({ dateFrom: '2026-01-01', type: 'EXPENSE', q: 'luz', page: '1', limit: '100' });
  });

  it('resuelve la categoría a su nombre y no expone ids de usuario ni de ticket', async () => {
    const result = await listarMovimientos(clientWith(api([tx(1, { type: 'INCOME', categoryId: 'c1', amount: '1500.00' })])));

    expect(result.movimientos[0]).toEqual({
      id: 't1',
      fecha: '2026-01-15',
      tipo: 'Ingreso',
      concepto: 'Concepto 1',
      comercio: null,
      importe: '1500.00',
      categoria: 'Nómina',
      metodoPago: 'CARD',
    });
    expect(JSON.stringify(result)).not.toContain('u1');
    expect(result.resumenDelFiltro).toEqual({ total: '123.45', mediaMensual: '61.72' });
  });

  it('sin resultados devuelve una lista vacía con una sola página', async () => {
    const result = await listarMovimientos(clientWith(api([])));

    expect(result).toMatchObject({ movimientos: [], totalMovimientos: 0, totalPaginas: 1, paginaSiguiente: null });
  });
});

describe('flujo_de_caja', () => {
  it('coincide con la media mensual y la serie del informe', async () => {
    const expected = buildCashFlow(FLOW_TX as never, '2025-02-28')!;

    const result = await flujoDeCaja(clientWith(api(FLOW_TX)), '2025-02-28');

    expect(result.mediaMensual).toEqual({
      desde: expected.firstDate,
      meses: expected.months,
      ingresos: expected.income,
      gastos: expected.expense,
      ahorro: expected.savings,
      porcentajeAhorro: expected.savingsPercent,
    });
    expect(result.porMes.map((m) => [m.mes, m.ingresos, m.gastos, m.ahorro])).toEqual(
      expected.byMonth.map((m) => [m.month, m.income.toFixed(2), m.expense.toFixed(2), m.savings.toFixed(2)]),
    );
    // 2024-11 a 2025-02 = 4 meses; (1000 + 1200,50) / 4 de ingresos.
    expect(result.mediaMensual).toMatchObject({ meses: 4, ingresos: '550.13' });
  });

  it('las tablas de mes por año dejan en null lo que queda fuera del periodo', async () => {
    const result = await flujoDeCaja(clientWith(api(FLOW_TX)), '2025-02-28');
    const gastos = result.tablasMesPorAnio!.gastos;

    expect(gastos).toHaveLength(12);
    expect(gastos.find((r) => r.mes === 'Noviembre')).toEqual({ mes: 'Noviembre', '2024': '400.00', '2025': null });
    expect(gastos.find((r) => r.mes === 'Enero')).toEqual({ mes: 'Enero', '2024': null, '2025': '300.25' });
    expect(gastos.find((r) => r.mes === 'Diciembre')).toEqual({ mes: 'Diciembre', '2024': '0.00', '2025': null });
    expect(result.tablasMesPorAnio!.ahorro.find((r) => r.mes === 'Enero')).toMatchObject({ '2025': '900.25' });
  });

  it('ignora los movimientos futuros', async () => {
    const result = await flujoDeCaja(clientWith(api(FLOW_TX)), '2025-02-28');

    expect(JSON.stringify(result)).not.toContain('999');
  });

  it('sin movimientos lo dice en vez de inventar ceros', async () => {
    const result = await flujoDeCaja(clientWith(api([])), '2025-02-28');

    expect(result).toMatchObject({ mediaMensual: null, porMes: [], tablasMesPorAnio: null });
    expect(result.mensaje).toMatch(/no hay movimientos/);
  });

  it('lee todas las páginas', async () => {
    const many = Array.from({ length: 450 }, (_, i) => tx(i, { date: '2025-01-05' }));
    const fetchImpl = api(many);

    const result = await flujoDeCaja(clientWith(fetchImpl), '2025-01-31');

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(result.mediaMensual).toMatchObject({ gastos: '4500.00' });
  });

  it('con demasiados movimientos falla en vez de calcular con una parte', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      const page = Number(new URL(String(url)).searchParams.get('page'));
      return new Response(
        JSON.stringify({ items: Array.from({ length: 200 }, (_, i) => tx(page * 1000 + i)), page, limit: 200, totalItems: MAX_PAGES * 200 + 1 }),
        { status: 200 },
      );
    });

    await expect(flujoDeCaja(clientWith(fetchImpl), '2025-01-31')).rejects.toThrow(/demasiados resultados/);
  });
});

describe('herramientas de movimientos en el servidor MCP', () => {
  async function connect(fetchImpl: typeof fetch) {
    const server = createServer(clientWith(fetchImpl));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(clientSide);
    return client;
  }
  const textOf = (r: Awaited<ReturnType<Client['callTool']>>) => (r.content as Array<{ text: string }>)[0].text;

  it('listar_movimientos valida los parámetros antes de llamar a la API', async () => {
    const fetchImpl = api([tx(1)]);
    const client = await connect(fetchImpl);

    for (const args of [{ dateFrom: 'ayer' }, { type: 'OTRO' }, { categoryId: 'no-es-uuid' }, { page: 0 }]) {
      expect((await client.callTool({ name: 'listar_movimientos', arguments: args })).isError).toBe(true);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('listar_movimientos y flujo_de_caja responden con JSON', async () => {
    const client = await connect(api(FLOW_TX));

    const list = await client.callTool({ name: 'listar_movimientos', arguments: { type: 'INCOME', page: 1 } });
    expect(JSON.parse(textOf(list)).movimientos.every((m: { tipo: string }) => m.tipo === 'Ingreso')).toBe(true);

    const flow = await client.callTool({ name: 'flujo_de_caja', arguments: {} });
    expect(flow.isError).toBeFalsy();
    expect(JSON.parse(textOf(flow))).toHaveProperty('mediaMensual');
  });

  it('si la API rechaza la clave, el error es claro y no hay datos', async () => {
    const client = await connect(vi.fn<typeof fetch>(async () => new Response('{}', { status: 401 })));

    const result = await client.callTool({ name: 'listar_movimientos', arguments: {} });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/revocado/);
  });
});
