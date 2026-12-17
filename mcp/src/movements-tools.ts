import { buildCashFlow } from './calculations';
import type { MonthFlow } from './calculations';
import type { EconomiaClient } from './client';

/** Máximo de movimientos por llamada: una respuesta enorme llena el contexto de Claude y no ayuda. */
export const MAX_MOVEMENTS_PER_CALL = 100;

// Mismos nombres que la tabla de meses por año del informe (`ReportPage.tsx`).
const MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

interface ApiTransaction {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  date: string;
  categoryId: string;
  concept: string;
  merchant: string | null;
  amount: string;
  paymentMethod: string | null;
}

interface ApiTransactionsPage {
  items: ApiTransaction[];
  page: number;
  limit: number;
  totalItems: number;
  summary: { total: string; averagePerMonth: string | null };
}

interface ApiCategory {
  id: string;
  name: string;
  parentId: string | null;
}

export interface MovementsFilter {
  dateFrom?: string;
  dateTo?: string;
  type?: 'INCOME' | 'EXPENSE';
  categoryId?: string;
  q?: string;
  page?: number;
}

/**
 * `listar_movimientos`: una página de hasta 100 movimientos, con el total del
 * filtro y el número de la página siguiente si la hay, para que Claude pueda
 * pedirla sin adivinar. Las categorías se resuelven a su nombre.
 */
export async function listarMovimientos(client: EconomiaClient, filter: MovementsFilter = {}) {
  const page = filter.page ?? 1;
  const [result, categories] = await Promise.all([
    client.get<ApiTransactionsPage>('/transactions', { ...filter, page, limit: MAX_MOVEMENTS_PER_CALL }),
    client.get<ApiCategory[]>('/categories'),
  ]);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const totalPages = Math.max(1, Math.ceil(result.totalItems / MAX_MOVEMENTS_PER_CALL));

  return {
    movimientos: result.items.map((t) => ({
      id: t.id,
      fecha: t.date,
      tipo: t.type === 'INCOME' ? 'Ingreso' : 'Gasto',
      concepto: t.concept,
      comercio: t.merchant,
      importe: t.amount,
      categoria: names.get(t.categoryId) ?? null,
      metodoPago: t.paymentMethod,
    })),
    pagina: result.page,
    totalPaginas: totalPages,
    totalMovimientos: result.totalItems,
    paginaSiguiente: result.page < totalPages ? result.page + 1 : null,
    resumenDelFiltro: { total: result.summary.total, mediaMensual: result.summary.averagePerMonth },
  };
}

type Field = keyof Omit<MonthFlow, 'month'>;

/** Un mes por fila y un año por columna; `null` fuera del periodo con datos (el informe muestra «—»). */
function monthByYear(months: MonthFlow[], field: Field) {
  const byMonth = new Map(months.map((m) => [m.month, m[field]]));
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))];
  return MONTHS.map((mes, i) => {
    const row: Record<string, string | null> = { mes };
    for (const year of years) {
      const value = byMonth.get(`${year}-${String(i + 1).padStart(2, '0')}`);
      row[year] = value === undefined ? null : value.toFixed(2);
    }
    return row;
  });
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * `flujo_de_caja`: media mensual desde el primer movimiento y su serie por mes
 * y por año, con los mismos cálculos y tablas que el informe. Lee todos los
 * movimientos hasta hoy; si hay demasiados, falla en vez de calcular a medias.
 */
export async function flujoDeCaja(client: EconomiaClient, today: string = todayIso()) {
  const transactions = await client.getAll<ApiTransaction>('/transactions');
  const flow = buildCashFlow(transactions as never, today);
  if (!flow) return { mensaje: 'Todavía no hay movimientos registrados.', mediaMensual: null, porMes: [], tablasMesPorAnio: null };

  return {
    mediaMensual: {
      desde: flow.firstDate,
      meses: flow.months,
      ingresos: flow.income,
      gastos: flow.expense,
      ahorro: flow.savings,
      porcentajeAhorro: flow.savingsPercent,
    },
    porMes: flow.byMonth.map((m) => ({
      mes: m.month,
      ingresos: m.income.toFixed(2),
      gastos: m.expense.toFixed(2),
      ahorro: m.savings.toFixed(2),
    })),
    tablasMesPorAnio: {
      ingresos: monthByYear(flow.byMonth, 'income'),
      gastos: monthByYear(flow.byMonth, 'expense'),
      ahorro: monthByYear(flow.byMonth, 'savings'),
    },
  };
}
