// Spec 052 (informe para asesor financiero). Funciones puras sobre los mismos
// datos que ya cargan Patrimonio y Movimientos; mismos criterios que la tarjeta
// "Total" de `WealthPage.tsx` (última valoración conocida, lo que queda en
// cartera tras ventas FIFO).
import Decimal from 'decimal.js';
import type { FundDividend } from '../api/fund-dividends';
import type { PensionPlanContribution } from '../api/pension-plan-contributions';
import type { StockDividend } from '../api/stock-dividends';
import type { Transaction } from '../api/transactions';
import { fifoPositionState, totalRealizedGainLoss } from './stock-shared';
import type { AllWealthData } from './wealth-evolution.calculations';

export interface ReportData extends AllWealthData {
  stockDividends: StockDividend[];
  fundDividends: FundDividend[];
  pensionPlanContributions: PensionPlanContribution[];
}

export type CategoryKey = 'bankAccounts' | 'stocks' | 'funds' | 'cryptos' | 'vehicles' | 'pensionPlans' | 'cash';

export interface Position {
  id: string;
  category: CategoryKey;
  name: string;
  detail: string;
  /** La indicada a mano o, si no, la primera compra o aportación; solo acciones, fondos y planes de pensiones. */
  acquiredDate: string | null;
  invested: string;
  /** `null` = sin valoración todavía (no cuenta en el total). */
  current: string | null;
  gain: string | null;
  gainPercent: number | null;
  valuationDate: string | null;
  /** Solo acciones y fondos. */
  dividends: string | null;
  realized: string | null;
}

export interface LiquidityRow {
  id: string;
  name: string;
  detail: string;
  amount: string | null;
  date: string | null;
}

export interface WealthSummary {
  total: string;
  liquid: string;
  liquidPercent: number | null;
  categories: Array<{ key: CategoryKey; label: string; value: string; percent: number }>;
  accounts: LiquidityRow[];
  cash: LiquidityRow[];
  positions: Position[];
  /** Nombres de lo que no tiene valoración o saldo y por tanto no suma. */
  missing: string[];
}

export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  bankAccounts: 'Cuentas bancarias',
  stocks: 'Acciones',
  funds: 'Fondos de inversión',
  cryptos: 'Cripto',
  vehicles: 'Vehículos',
  pensionPlans: 'Planes de pensiones',
  cash: 'Efectivo',
};

/** Solo los 4 últimos caracteres: el informe sale de la app. */
export function maskAccountNumber(accountNumber: string): string {
  const compact = accountNumber.replace(/\s+/g, '');
  return compact.length <= 4 ? '••••' : `•••• ${compact.slice(-4)}`;
}

const sum = (values: Array<Decimal.Value>) => values.reduce<Decimal>((acc, v) => acc.plus(v), new Decimal(0));

const percentOf = (part: Decimal.Value, whole: Decimal.Value): number | null =>
  new Decimal(whole).isZero() ? null : new Decimal(part).div(whole).times(100).toNumber();

/** Primera entrada = la más reciente (la API devuelve los históricos por fecha descendente). */
function position(
  base: Pick<Position, 'id' | 'category' | 'name' | 'detail'>,
  invested: Decimal,
  latest: { value: Decimal; date: string } | null,
  extra: Partial<Pick<Position, 'acquiredDate' | 'dividends' | 'realized'>> = {},
): Position {
  const current = latest?.value ?? null;
  const gain = current ? current.minus(invested) : null;
  return {
    ...base,
    acquiredDate: extra.acquiredDate ?? null,
    invested: invested.toFixed(2),
    current: current?.toFixed(2) ?? null,
    gain: gain?.toFixed(2) ?? null,
    gainPercent: gain ? percentOf(gain, invested) : null,
    valuationDate: latest?.date ?? null,
    dividends: extra.dividends ?? null,
    realized: extra.realized ?? null,
  };
}

const earliestDate = (items: Array<{ date: string }>): string | null => items.map((i) => i.date).sort()[0] ?? null;

type Lot = { id: string; date: string; shareCount: string; createdAt: string };

/** Acciones y fondos comparten modelo: compras, ventas (FIFO), precio por participación y dividendos.
 *  Una posición cerrada (todo vendido) no sale en el informe: devuelve `[]`. */
function tradedPosition(
  base: Pick<Position, 'id' | 'category' | 'name' | 'detail'>,
  purchases: Array<Lot & { purchasePrice: string }>,
  sales: Array<Lot & { salePrice: string }>,
  valuation: { pricePerShare: string; date: string } | undefined,
  dividends: Array<{ netAmount: string }>,
  acquisitionDate: string | null | undefined,
): Position[] {
  const state = fifoPositionState(purchases, sales);
  const held = new Decimal(state.heldShares);
  if (held.isZero()) return [];
  const open = position(
    base,
    new Decimal(state.heldCost),
    valuation ? { value: held.times(valuation.pricePerShare), date: valuation.date } : null,
    {
      acquiredDate: acquisitionDate ?? earliestDate(purchases),
      dividends: sum(dividends.map((d) => d.netAmount)).toFixed(2),
      realized: totalRealizedGainLoss(state),
    },
  );
  return [open];
}

function buildPositions(data: ReportData): Position[] {
  const stocks = data.stocks.flatMap((s) => {
    const purchases = data.stockPurchases.filter((p) => p.stockId === s.id);
    if (purchases.length === 0) return [];
    return tradedPosition(
      { id: s.id, category: 'stocks', name: s.stock, detail: s.custodyBank },
      purchases,
      data.stockSales.filter((x) => x.stockId === s.id),
      data.stockValuations.find((v) => v.stockId === s.id),
      data.stockDividends.filter((d) => d.stockId === s.id),
      s.acquisitionDate,
    );
  });

  const funds = data.funds.flatMap((f) => {
    const purchases = data.fundPurchases.filter((p) => p.fundId === f.id);
    if (purchases.length === 0) return [];
    return tradedPosition(
      { id: f.id, category: 'funds', name: f.fund, detail: f.custodyBank },
      purchases,
      data.fundSales.filter((x) => x.fundId === f.id),
      data.fundValuations.find((v) => v.fundId === f.id),
      data.fundDividends.filter((d) => d.fundId === f.id),
      f.acquisitionDate,
    );
  });

  const cryptos = data.cryptos.flatMap((c) => {
    const purchases = data.cryptoPurchases.filter((p) => p.cryptoId === c.id);
    if (purchases.length === 0) return [];
    const quantity = sum(purchases.map((p) => p.quantity));
    const valuation = data.cryptoValuations.find((v) => v.cryptoId === c.id);
    return position(
      { id: c.id, category: 'cryptos', name: c.crypto, detail: c.exchange },
      sum(purchases.map((p) => new Decimal(p.quantity).times(p.purchasePrice))),
      valuation ? { value: quantity.times(valuation.pricePerUnit), date: valuation.date } : null,
    );
  });

  const pensionPlans = data.pensionPlans.map((plan) => {
    const contributions = data.pensionPlanContributions.filter((c) => c.pensionPlanId === plan.id);
    const valuation = data.pensionPlanValuations.find((v) => v.pensionPlanId === plan.id);
    return position(
      { id: plan.id, category: 'pensionPlans', name: plan.plan, detail: plan.managingEntity },
      sum(contributions.map((c) => c.amount)),
      valuation ? { value: new Decimal(valuation.value), date: valuation.date } : null,
      { acquiredDate: plan.acquisitionDate ?? earliestDate(contributions) },
    );
  });

  const vehicles = data.vehicles.map((vehicle) => {
    const valuation = data.vehicleValuations.find((v) => v.vehicleId === vehicle.id);
    return position(
      { id: vehicle.id, category: 'vehicles', name: vehicle.brandModel, detail: vehicle.plate },
      new Decimal(vehicle.purchasePrice),
      valuation ? { value: new Decimal(valuation.value), date: valuation.date } : null,
    );
  });

  return [...stocks, ...funds, ...cryptos, ...pensionPlans, ...vehicles];
}

export function buildWealthSummary(data: ReportData): WealthSummary {
  const accounts: LiquidityRow[] = data.bankAccounts.map((account) => {
    const last = data.bankAccountBalances.find((b) => b.bankAccountId === account.id);
    return {
      id: account.id,
      name: account.alias ? `${account.bank} · ${account.alias}` : account.bank,
      detail: maskAccountNumber(account.accountNumber),
      amount: last?.euros ?? null,
      date: last?.date ?? null,
    };
  });
  const cash: LiquidityRow[] = data.cashHoldings.map((holding) => {
    const last = data.cashBalances.find((b) => b.cashHoldingId === holding.id);
    return { id: holding.id, name: holding.location, detail: '', amount: last?.amount ?? null, date: last?.date ?? null };
  });
  const positions = buildPositions(data);

  const byCategory: Record<CategoryKey, Decimal> = {
    bankAccounts: sum(accounts.map((a) => a.amount ?? 0)),
    stocks: new Decimal(0),
    funds: new Decimal(0),
    cryptos: new Decimal(0),
    vehicles: new Decimal(0),
    pensionPlans: new Decimal(0),
    cash: sum(cash.map((c) => c.amount ?? 0)),
  };
  for (const p of positions) byCategory[p.category] = byCategory[p.category].plus(p.current ?? 0);

  const total = sum(Object.values(byCategory));
  const liquid = byCategory.bankAccounts.plus(byCategory.cash);

  return {
    total: total.toFixed(2),
    liquid: liquid.toFixed(2),
    liquidPercent: percentOf(liquid, total),
    categories: (Object.keys(byCategory) as CategoryKey[])
      .filter((key) => byCategory[key].greaterThan(0))
      .map((key) => ({
        key,
        label: CATEGORY_LABELS[key],
        value: byCategory[key].toFixed(2),
        percent: percentOf(byCategory[key], total) ?? 0,
      })),
    accounts,
    cash,
    positions,
    missing: [
      ...[...accounts, ...cash].filter((r) => r.amount === null).map((r) => r.name),
      ...positions.filter((p) => p.current === null).map((p) => p.name),
    ],
  };
}

export interface FlowRow {
  /** 'YYYY', 'YYYY-MM' o '' para un total. */
  period: string;
  income: string;
  expense: string;
  savings: string;
  savingsPercent: number | null;
}

export interface CategoryRow {
  categoryId: string;
  total: string;
  percent: number;
  last12: string;
  last12Percent: number;
}

export interface CashFlowSummary {
  firstDate: string;
  months: number;
  totals: FlowRow;
  averages: { income: string; expense: string; savings: string };
  byYear: FlowRow[];
  last12Months: FlowRow[];
  incomeByCategory: CategoryRow[];
  expenseByCategory: CategoryRow[];
}

function flowRow(period: string, items: Transaction[]): FlowRow {
  const income = sum(items.filter((t) => t.type === 'INCOME').map((t) => t.amount));
  const expense = sum(items.filter((t) => t.type === 'EXPENSE').map((t) => t.amount));
  const savings = income.minus(expense);
  return {
    period,
    income: income.toFixed(2),
    expense: expense.toFixed(2),
    savings: savings.toFixed(2),
    savingsPercent: percentOf(savings, income),
  };
}

const monthIndex = (month: string) => parseInt(month.slice(0, 4), 10) * 12 + parseInt(month.slice(5, 7), 10) - 1;
const monthFromIndex = (index: number) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

function categoryRows(items: Transaction[], recent: Transaction[]): CategoryRow[] {
  const total = sum(items.map((t) => t.amount));
  const recentTotal = sum(recent.map((t) => t.amount));
  return [...new Set(items.map((t) => t.categoryId))]
    .map((categoryId) => {
      const amount = sum(items.filter((t) => t.categoryId === categoryId).map((t) => t.amount));
      const last12 = sum(recent.filter((t) => t.categoryId === categoryId).map((t) => t.amount));
      return {
        categoryId,
        total: amount.toFixed(2),
        percent: percentOf(amount, total) ?? 0,
        last12: last12.toFixed(2),
        last12Percent: percentOf(last12, recentTotal) ?? 0,
      };
    })
    .sort((a, b) => parseFloat(b.total) - parseFloat(a.total));
}

/** Todo el histórico hasta `today`; `null` si no hay ningún movimiento. */
export function buildCashFlow(transactions: Transaction[], today: string): CashFlowSummary | null {
  const past = transactions.filter((t) => t.date <= today);
  if (past.length === 0) return null;

  const firstDate = past.reduce((min, t) => (t.date < min ? t.date : min), past[0].date);
  const first = monthIndex(firstDate);
  const current = monthIndex(today);
  const months = current - first + 1;
  const totals = flowRow('', past);
  const average = (value: string) => new Decimal(value).div(months).toFixed(2);

  // Últimos 12 meses naturales con el actual incluido, sin meses anteriores al primer dato.
  const recentStart = Math.max(first, current - 11);
  const recent = past.filter((t) => monthIndex(t.date) >= recentStart);
  const ofType = (items: Transaction[], type: Transaction['type']) => items.filter((t) => t.type === type);

  return {
    firstDate,
    months,
    totals,
    averages: { income: average(totals.income), expense: average(totals.expense), savings: average(totals.savings) },
    byYear: [...new Set(past.map((t) => t.date.slice(0, 4)))].sort().map((year) =>
      flowRow(year, past.filter((t) => t.date.startsWith(year))),
    ),
    last12Months: Array.from({ length: current - recentStart + 1 }, (_, i) => {
      const month = monthFromIndex(recentStart + i);
      return flowRow(month, past.filter((t) => t.date.startsWith(month)));
    }),
    incomeByCategory: categoryRows(ofType(past, 'INCOME'), ofType(recent, 'INCOME')),
    expenseByCategory: categoryRows(ofType(past, 'EXPENSE'), ofType(recent, 'EXPENSE')),
  };
}
