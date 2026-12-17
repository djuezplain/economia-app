import type { EconomiaClient } from './client';

type MovementType = 'INCOME' | 'EXPENSE';
const movementLabel = (type: MovementType) => (type === 'INCOME' ? 'Ingreso' : 'Gasto');

interface ApiCategory {
  id: string;
  type: MovementType;
  name: string;
  parentId: string | null;
}

/** `listar_categorias`: las del usuario, con el id que piden los filtros de `listar_movimientos`. */
export async function listarCategorias(client: EconomiaClient, type?: MovementType) {
  const categories = await client.get<ApiCategory[]>('/categories', { type });
  return {
    categorias: categories.map((c) => ({ id: c.id, tipo: movementLabel(c.type), nombre: c.name, categoriaPadreId: c.parentId })),
  };
}

type TargetType = 'AMOUNT' | 'PERCENT';
interface ApiGoal {
  period: 'MONTHLY' | 'ANNUAL';
  targetType: TargetType;
  targetValue: string;
  alertThresholdPercent: string;
}
interface ApiBudget {
  categoryId: string | null;
  targetType: TargetType;
  targetValue: string;
  alertThresholdPercent: string;
}
interface ApiProgress {
  targetType: TargetType;
  targetValue: string;
  alertThresholdPercent: string;
  actualAmount: string;
  targetAmount: string | null;
  deviation: string | null;
  progressPercent: string | null;
  status: 'BELOW_THRESHOLD' | 'NEAR_THRESHOLD' | 'AT_OR_ABOVE_TARGET';
  projectedAmount: string | null;
}
interface ApiMonthProgress {
  month: string;
  savingsGoal: ApiProgress | null;
  expenseBudgets: Array<ApiProgress & { categoryId: string | null }>;
}
interface ApiYearProgress {
  year: number;
  savingsGoal: ApiProgress | null;
}

const STATUS_LABEL: Record<ApiProgress['status'], string> = {
  BELOW_THRESHOLD: 'Por debajo del umbral de aviso',
  NEAR_THRESHOLD: 'Cerca del objetivo (umbral de aviso superado)',
  AT_OR_ABOVE_TARGET: 'Objetivo alcanzado o superado',
};
const targetLabel = (type: TargetType) => (type === 'AMOUNT' ? 'Importe (€)' : 'Porcentaje');

const progressView = (p: ApiProgress) => ({
  tipoObjetivo: targetLabel(p.targetType),
  objetivo: p.targetValue,
  importeObjetivo: p.targetAmount,
  importeActual: p.actualAmount,
  desviacion: p.deviation,
  progresoPorcentaje: p.progressPercent,
  estado: STATUS_LABEL[p.status],
  proyeccionFinDePeriodo: p.projectedAmount,
});

export interface GoalsFilter {
  /** 'AAAA-MM'; por defecto, el mes actual. */
  month?: string;
  /** 'AAAA'; por defecto, el año actual. */
  year?: string;
}

/**
 * `presupuestos_y_objetivos`: los objetivos de ahorro y presupuestos de gasto
 * definidos y su progreso en el mes y el año consultados.
 */
export async function presupuestosYObjetivos(client: EconomiaClient, filter: GoalsFilter = {}) {
  const [goals, budgets, categories, month, year] = await Promise.all([
    client.get<ApiGoal[]>('/savings-goals'),
    client.get<ApiBudget[]>('/expense-budgets'),
    client.get<ApiCategory[]>('/categories'),
    client.get<ApiMonthProgress>('/goals-progress/month', { month: filter.month }),
    client.get<ApiYearProgress>('/goals-progress/year', { year: filter.year }),
  ]);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const budgetName = (categoryId: string | null) => (categoryId === null ? 'Global (todos los gastos)' : (names.get(categoryId) ?? null));

  return {
    objetivosDeAhorro: goals.map((g) => ({
      periodo: g.period === 'MONTHLY' ? 'Mensual' : 'Anual',
      tipoObjetivo: targetLabel(g.targetType),
      objetivo: g.targetValue,
      umbralDeAvisoPorcentaje: g.alertThresholdPercent,
    })),
    presupuestosDeGasto: budgets.map((b) => ({
      categoria: budgetName(b.categoryId),
      tipoObjetivo: targetLabel(b.targetType),
      objetivo: b.targetValue,
      umbralDeAvisoPorcentaje: b.alertThresholdPercent,
    })),
    progresoDelMes: {
      mes: month.month,
      objetivoDeAhorro: month.savingsGoal ? progressView(month.savingsGoal) : null,
      presupuestos: month.expenseBudgets.map((b) => ({ categoria: budgetName(b.categoryId), ...progressView(b) })),
    },
    progresoDelAnio: {
      anio: year.year,
      objetivoDeAhorro: year.savingsGoal ? progressView(year.savingsGoal) : null,
    },
  };
}

interface ApiRecurring {
  id: string;
  type: MovementType;
  categoryId: string;
  concept: string;
  merchant: string | null;
  amount: string;
  frequency: 'MONTHLY' | 'YEARLY';
  startDate: string;
  endDate: string | null;
  active: boolean;
  variableAmount: boolean;
}
interface ApiOccurrence {
  recurringId: string;
  date: string;
  status: 'PENDING' | 'OVERDUE' | 'CONFIRMED' | 'SKIPPED' | 'RECONCILED';
  type: MovementType;
  categoryId: string;
  concept: string;
  amount: string;
  estimated: boolean;
}

const OCCURRENCE_STATUS: Record<ApiOccurrence['status'], string> = {
  PENDING: 'Pendiente de confirmar',
  OVERDUE: 'Vencida sin confirmar',
  CONFIRMED: 'Confirmada',
  SKIPPED: 'Omitida',
  RECONCILED: 'Conciliada con un movimiento',
};

/** Ventana de las próximas ocurrencias que se incluyen: desde hoy hasta dentro de este número de días. */
export const UPCOMING_DAYS = 60;

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * `movimientos_recurrentes`: las plantillas (ingresos y gastos que se repiten)
 * y las ocurrencias de los próximos 60 días con su estado. Nada se crea solo en
 * la app: cada ocurrencia se confirma a mano.
 */
export async function movimientosRecurrentes(client: EconomiaClient, today: string = new Date().toISOString().slice(0, 10)) {
  const [recurring, categories, occurrences] = await Promise.all([
    client.get<ApiRecurring[]>('/recurring-transactions'),
    client.get<ApiCategory[]>('/categories'),
    client.get<ApiOccurrence[]>('/recurring-transactions/occurrences', { from: today, to: addDays(today, UPCOMING_DAYS) }),
  ]);
  const names = new Map(categories.map((c) => [c.id, c.name]));

  return {
    plantillas: recurring.map((r) => ({
      id: r.id,
      tipo: movementLabel(r.type),
      concepto: r.concept,
      comercio: r.merchant,
      categoria: names.get(r.categoryId) ?? null,
      importe: r.amount,
      importeVariable: r.variableAmount,
      frecuencia: r.frequency === 'MONTHLY' ? 'Mensual' : 'Anual',
      desde: r.startDate,
      hasta: r.endDate,
      activa: r.active,
    })),
    proximasOcurrencias: {
      desde: today,
      hasta: addDays(today, UPCOMING_DAYS),
      ocurrencias: occurrences.map((o) => ({
        plantillaId: o.recurringId,
        fecha: o.date,
        estado: OCCURRENCE_STATUS[o.status],
        tipo: movementLabel(o.type),
        concepto: o.concept,
        categoria: names.get(o.categoryId) ?? null,
        importe: o.amount,
        importeEstimado: o.estimated,
      })),
    },
  };
}
