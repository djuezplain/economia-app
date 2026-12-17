import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { EconomiaClient } from './client';
import { listarCategorias, movimientosRecurrentes, presupuestosYObjetivos } from './other-tools';
import { createServer } from './server';

const CONFIG = { baseUrl: 'https://api.example.com', apiKey: 'eco_' + 'a'.repeat(43) };

const CATEGORIES = [
  { id: 'c1', userId: 'u1', type: 'INCOME', name: 'Nómina', parentId: null, isDefault: true, createdAt: 'x' },
  { id: 'c2', userId: 'u1', type: 'EXPENSE', name: 'Alquiler', parentId: null, isDefault: true, createdAt: 'x' },
];
const progress = (over = {}) => ({
  id: 'p', targetType: 'AMOUNT', targetValue: '500.00', alertThresholdPercent: '80', actualAmount: '420.00',
  targetAmount: '500.00', deviation: '-80.00', progressPercent: '84.00', status: 'NEAR_THRESHOLD', projectedAmount: '510.00', ...over,
});
const ROUTES: Record<string, (q: URLSearchParams) => unknown> = {
  '/categories': (q) => CATEGORIES.filter((c) => !q.get('type') || c.type === q.get('type')),
  '/savings-goals': () => [{ id: 'g', userId: 'u1', period: 'MONTHLY', targetType: 'AMOUNT', targetValue: '500.00', alertThresholdPercent: '80' }],
  '/expense-budgets': () => [
    { id: 'b1', userId: 'u1', categoryId: null, targetType: 'AMOUNT', targetValue: '2000.00', alertThresholdPercent: '90' },
    { id: 'b2', userId: 'u1', categoryId: 'c2', targetType: 'PERCENT', targetValue: '30', alertThresholdPercent: '80' },
  ],
  '/goals-progress/month': (q) => ({
    month: q.get('month') ?? '2026-12',
    savingsGoal: progress(),
    expenseBudgets: [progress({ categoryId: 'c2', status: 'AT_OR_ABOVE_TARGET' }), progress({ categoryId: null })],
  }),
  '/goals-progress/year': (q) => ({ year: Number(q.get('year') ?? 2026), savingsGoal: null }),
  '/recurring-transactions': () => [
    { id: 'r1', userId: 'u1', type: 'EXPENSE', categoryId: 'c2', concept: 'Alquiler piso', merchant: null, amount: '900.00', paymentMethod: 'TRANSFER',
      frequency: 'MONTHLY', startDate: '2025-01-01', endDate: null, active: true, variableAmount: false, reminderEnabled: true, reminderDaysBefore: 3 },
  ],
  '/recurring-transactions/occurrences': () => [
    { recurringId: 'r1', date: '2026-12-31', status: 'PENDING', transactionId: null, type: 'EXPENSE', categoryId: 'c2', concept: 'Alquiler piso', amount: '900.00', estimated: false },
  ],
};

function api() {
  return vi.fn<typeof fetch>(async (url) => {
    const u = new URL(String(url));
    const route = ROUTES[u.pathname];
    return route
      ? new Response(JSON.stringify(route(u.searchParams)), { status: 200, headers: { 'Content-Type': 'application/json' } })
      : new Response('{}', { status: 404 });
  });
}
const clientWith = (fetchImpl: typeof fetch) => new EconomiaClient(CONFIG, { fetchImpl });

describe('listar_categorias', () => {
  it('devuelve id, tipo y nombre, sin datos internos', async () => {
    const result = await listarCategorias(clientWith(api()));

    expect(result.categorias).toEqual([
      { id: 'c1', tipo: 'Ingreso', nombre: 'Nómina', categoriaPadreId: null },
      { id: 'c2', tipo: 'Gasto', nombre: 'Alquiler', categoriaPadreId: null },
    ]);
    expect(JSON.stringify(result)).not.toContain('u1');
  });

  it('filtra por tipo', async () => {
    const result = await listarCategorias(clientWith(api()), 'EXPENSE');

    expect(result.categorias.map((c) => c.nombre)).toEqual(['Alquiler']);
  });
});

describe('presupuestos_y_objetivos', () => {
  it('une objetivos, presupuestos y progreso con los nombres de categoría', async () => {
    const result = await presupuestosYObjetivos(clientWith(api()));

    expect(result.objetivosDeAhorro).toEqual([{ periodo: 'Mensual', tipoObjetivo: 'Importe (€)', objetivo: '500.00', umbralDeAvisoPorcentaje: '80' }]);
    expect(result.presupuestosDeGasto.map((b) => b.categoria)).toEqual(['Global (todos los gastos)', 'Alquiler']);
    expect(result.presupuestosDeGasto[1]).toMatchObject({ tipoObjetivo: 'Porcentaje', objetivo: '30' });
    expect(result.progresoDelMes.objetivoDeAhorro).toMatchObject({
      importeActual: '420.00', desviacion: '-80.00', estado: expect.stringContaining('Cerca del objetivo'), proyeccionFinDePeriodo: '510.00',
    });
    expect(result.progresoDelMes.presupuestos[0]).toMatchObject({ categoria: 'Alquiler', estado: 'Objetivo alcanzado o superado' });
    expect(result.progresoDelAnio).toEqual({ anio: 2026, objetivoDeAhorro: null });
  });

  it('pasa el mes y el año a la API solo si se indican', async () => {
    const fetchImpl = api();

    await presupuestosYObjetivos(clientWith(fetchImpl), { month: '2026-03', year: '2025' });
    await presupuestosYObjetivos(clientWith(fetchImpl));

    const urls = fetchImpl.mock.calls.map(([u]) => new URL(String(u)));
    const progressUrls = urls.filter((u) => u.pathname.startsWith('/goals-progress'));
    expect(progressUrls.map((u) => u.search)).toEqual(['?month=2026-03', '?year=2025', '', '']);
  });
});

describe('movimientos_recurrentes', () => {
  it('lista las plantillas y las ocurrencias de los próximos 60 días', async () => {
    const fetchImpl = api();

    const result = await movimientosRecurrentes(clientWith(fetchImpl), '2026-12-17');

    expect(result.plantillas).toEqual([
      { id: 'r1', tipo: 'Gasto', concepto: 'Alquiler piso', comercio: null, categoria: 'Alquiler', importe: '900.00',
        importeVariable: false, frecuencia: 'Mensual', desde: '2025-01-01', hasta: null, activa: true },
    ]);
    expect(result.proximasOcurrencias).toMatchObject({ desde: '2026-12-17', hasta: '2027-02-15' });
    expect(result.proximasOcurrencias.ocurrencias[0]).toMatchObject({ estado: 'Pendiente de confirmar', categoria: 'Alquiler', importeEstimado: false });
    const occ = fetchImpl.mock.calls.map(([u]) => new URL(String(u))).find((u) => u.pathname.endsWith('/occurrences'))!;
    expect(occ.searchParams.get('from')).toBe('2026-12-17');
    expect(occ.searchParams.get('to')).toBe('2027-02-15');
  });
});

describe('herramientas restantes en el servidor MCP', () => {
  async function connect(fetchImpl: typeof fetch) {
    const server = createServer(clientWith(fetchImpl));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(clientSide);
    return client;
  }
  const textOf = (r: Awaited<ReturnType<Client['callTool']>>) => (r.content as Array<{ text: string }>)[0].text;

  it('están registradas, todas de solo lectura, siete en total', async () => {
    const { tools } = await (await connect(api())).listTools();

    expect(tools.map((t) => t.name).sort()).toEqual([
      'flujo_de_caja', 'listar_categorias', 'listar_movimientos', 'movimientos_recurrentes', 'posiciones_inversion',
      'presupuestos_y_objetivos', 'resumen_patrimonio',
    ]);
    for (const tool of tools) expect(tool.description).toMatch(/Solo lectura/);
  });

  it('rechaza un mes o un año con formato incorrecto sin llamar a la API', async () => {
    const fetchImpl = api();
    const client = await connect(fetchImpl);

    for (const args of [{ month: '2026-13' }, { month: 'diciembre' }, { year: '26' }]) {
      expect((await client.callTool({ name: 'presupuestos_y_objetivos', arguments: args })).isError).toBe(true);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('responden con JSON y los fallos de la API llegan como error claro', async () => {
    const client = await connect(api());
    for (const name of ['listar_categorias', 'presupuestos_y_objetivos', 'movimientos_recurrentes']) {
      const result = await client.callTool({ name, arguments: {} });
      expect(result.isError).toBeFalsy();
      expect(() => JSON.parse(textOf(result))).not.toThrow();
    }

    const denied = await (await connect(vi.fn<typeof fetch>(async () => new Response('{}', { status: 403 })))).callTool({
      name: 'movimientos_recurrentes',
      arguments: {},
    });
    expect(denied.isError).toBe(true);
    expect(textOf(denied)).toMatch(/solo lectura/);
  });
});
