import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { EconomiaClient, EconomiaError } from './client';
import { WealthDataSource } from './data';
import { flujoDeCaja, listarMovimientos, MAX_MOVEMENTS_PER_CALL } from './movements-tools';
import { listarCategorias, movimientosRecurrentes, presupuestosYObjetivos, UPCOMING_DAYS } from './other-tools';
import { POSITION_CATEGORIES, posicionesInversion, resumenPatrimonio } from './wealth-tools';

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

/** Convierte el resultado de una herramienta, o su fallo, en lo que espera MCP. Un error nunca devuelve datos a medias. */
export async function runTool(fn: () => Promise<unknown>): Promise<ToolResult> {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await fn(), null, 2) }] };
  } catch (err) {
    const message = err instanceof EconomiaError ? err.message : 'Ha ocurrido un error inesperado al consultar tus datos.';
    return { content: [{ type: 'text', text: message }], isError: true };
  }
}

export function createServer(client: EconomiaClient): McpServer {
  const server = new McpServer({ name: 'economia', version: '0.0.0' });
  const wealth = new WealthDataSource(client);

  server.registerTool(
    'resumen_patrimonio',
    {
      title: 'Resumen del patrimonio',
      description:
        'Patrimonio total, liquidez (cuentas y efectivo) y reparto por categoría, a la fecha de la última valoración o saldo de cada elemento. Los números de cuenta salen enmascarados. Solo lectura.',
      inputSchema: {},
    },
    () => runTool(() => resumenPatrimonio(wealth)),
  );

  server.registerTool(
    'posiciones_inversion',
    {
      title: 'Posiciones de inversión',
      description:
        'Posiciones abiertas de acciones, fondos, cripto, planes de pensiones y vehículos: fecha de adquisición, invertido, valor actual, plusvalía, dividendos y plusvalía realizada. Se puede filtrar por categoría. Solo lectura.',
      inputSchema: {
        categoria: z.enum(POSITION_CATEGORIES).optional().describe('stocks, funds, cryptos, pensionPlans o vehicles; sin indicarla, todas'),
      },
    },
    ({ categoria }) => runTool(() => posicionesInversion(wealth, categoria)),
  );

  server.registerTool(
    'listar_movimientos',
    {
      title: 'Listar movimientos',
      description: `Ingresos y gastos, del más reciente al más antiguo, con filtros opcionales. Devuelve como máximo ${MAX_MOVEMENTS_PER_CALL} por llamada, el total de movimientos del filtro y la página siguiente (si hay) para pedirla con «page». Solo lectura.`,
      inputSchema: {
        dateFrom: z.iso.date().optional().describe('Desde esta fecha incluida (AAAA-MM-DD)'),
        dateTo: z.iso.date().optional().describe('Hasta esta fecha incluida (AAAA-MM-DD)'),
        type: z.enum(['INCOME', 'EXPENSE']).optional().describe('INCOME = ingresos, EXPENSE = gastos'),
        categoryId: z.uuid().optional().describe('Id de una categoría'),
        q: z.string().min(1).max(255).optional().describe('Texto a buscar en el concepto'),
        page: z.number().int().min(1).optional().describe('Página, empezando en 1'),
      },
    },
    (filter) => runTool(() => listarMovimientos(client, filter)),
  );

  server.registerTool(
    'flujo_de_caja',
    {
      title: 'Flujo de caja',
      description:
        'Media mensual de ingresos, gastos y ahorro desde el primer movimiento hasta hoy, la serie mes a mes y las tablas de cada mes por año (como en el informe). Solo lectura.',
      inputSchema: {},
    },
    () => runTool(() => flujoDeCaja(client)),
  );

  server.registerTool(
    'listar_categorias',
    {
      title: 'Listar categorías',
      description: 'Categorías de ingresos y gastos, con el id que se usa para filtrar en «listar_movimientos». Solo lectura.',
      inputSchema: { type: z.enum(['INCOME', 'EXPENSE']).optional().describe('INCOME = ingresos, EXPENSE = gastos; sin indicarlo, todas') },
    },
    ({ type }) => runTool(() => listarCategorias(client, type)),
  );

  server.registerTool(
    'presupuestos_y_objetivos',
    {
      title: 'Presupuestos y objetivos',
      description:
        'Objetivos de ahorro y presupuestos de gasto definidos, y su progreso en un mes y en un año (por defecto, los actuales): importe actual, desviación, estado y proyección. Solo lectura.',
      inputSchema: {
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().describe('Mes del progreso, AAAA-MM'),
        year: z.string().regex(/^\d{4}$/).optional().describe('Año del progreso, AAAA'),
      },
    },
    (filter) => runTool(() => presupuestosYObjetivos(client, filter)),
  );

  server.registerTool(
    'movimientos_recurrentes',
    {
      title: 'Movimientos recurrentes',
      description: `Ingresos y gastos que se repiten (plantillas) y sus ocurrencias de los próximos ${UPCOMING_DAYS} días con su estado. Solo lectura.`,
      inputSchema: {},
    },
    () => runTool(() => movimientosRecurrentes(client)),
  );

  return server;
}
