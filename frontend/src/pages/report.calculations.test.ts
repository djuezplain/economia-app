import { describe, expect, it } from 'vitest';
import { buildCashFlow, buildWealthSummary, maskAccountNumber } from './report.calculations';
import type { ReportData } from './report.calculations';
import type { Transaction } from '../api/transactions';

function data(overrides: Record<string, unknown[]> = {}): ReportData {
  const keys = [
    'bankAccounts', 'bankAccountBalances', 'stocks', 'stockPurchases', 'stockSales', 'stockValuations', 'stockDividends',
    'funds', 'fundPurchases', 'fundSales', 'fundValuations', 'fundDividends', 'cryptos', 'cryptoPurchases',
    'cryptoValuations', 'vehicles', 'vehicleValuations', 'pensionPlans', 'pensionPlanValuations',
    'pensionPlanContributions', 'cashHoldings', 'cashBalances',
  ];
  return { ...Object.fromEntries(keys.map((k) => [k, []])), ...overrides } as unknown as ReportData;
}

const buy = (id: string, stockId: string, shareCount: string, purchasePrice: string, date = '2025-01-01') => ({
  id, stockId, shareCount, purchasePrice, date, createdAt: date,
});

describe('fecha de adquisición', () => {
  it('es la primera compra o aportación, también con los datos en orden descendente', () => {
    const [stock, plan] = buildWealthSummary(
      data({
        stocks: [{ id: 'a', stock: 'A', custodyBank: 'B' }],
        stockPurchases: [buy('2', 'a', '1', '5', '2025-06-01'), buy('1', 'a', '1', '5', '2024-03-02')],
        pensionPlans: [{ id: 'pp', plan: 'P', managingEntity: 'G' }],
        pensionPlanContributions: [
          { pensionPlanId: 'pp', amount: '10', date: '2025-01-01' },
          { pensionPlanId: 'pp', amount: '10', date: '2023-05-05' },
        ],
      }),
    ).positions;
    expect(stock.acquiredDate).toBe('2024-03-02');
    expect(plan.acquiredDate).toBe('2023-05-05');
  });

  it('la indicada a mano manda sobre la primera compra', () => {
    const [stock] = buildWealthSummary(
      data({
        stocks: [{ id: 'a', stock: 'A', custodyBank: 'B', acquisitionDate: '2019-01-15' }],
        stockPurchases: [buy('1', 'a', '1', '5', '2024-03-02')],
      }),
    ).positions;
    expect(stock.acquiredDate).toBe('2019-01-15');
  });
});

describe('maskAccountNumber', () => {
  it('deja solo los 4 últimos caracteres', () => {
    expect(maskAccountNumber('ES91 2100 0418 4502 0005 1332')).toBe('•••• 1332');
    expect(maskAccountNumber('123')).toBe('••••');
  });
});

describe('buildWealthSummary', () => {
  it('calcula venta parcial y posición sin valoración, y omite la posición cerrada', () => {
    const summary = buildWealthSummary(
      data({
        stocks: [
          { id: 'a', stock: 'Parcial', custodyBank: 'B' },
          { id: 'b', stock: 'Cerrada', custodyBank: 'B' },
          { id: 'c', stock: 'SinValor', custodyBank: 'B' },
        ],
        stockPurchases: [buy('1', 'a', '10', '5'), buy('2', 'b', '2', '10'), buy('3', 'c', '1', '10')],
        stockSales: [
          { id: 's1', stockId: 'a', shareCount: '4', salePrice: '8', date: '2025-02-01', createdAt: '2' },
          { id: 's2', stockId: 'b', shareCount: '2', salePrice: '15', date: '2025-02-01', createdAt: '2' },
        ],
        stockValuations: [{ stockId: 'a', pricePerShare: '10', date: '2025-03-01' }],
        stockDividends: [{ stockId: 'a', netAmount: '3.50' }],
        bankAccounts: [{ id: 'k', bank: 'Banco', alias: null, accountNumber: '00001234' }],
        bankAccountBalances: [{ bankAccountId: 'k', euros: '40.00', date: '2025-03-01' }],
      }),
    );

    expect(summary.positions).toHaveLength(2);
    const [partial, unvalued] = summary.positions;
    expect(partial).toMatchObject({
      invested: '30.00', current: '60.00', gain: '30.00', gainPercent: 100, dividends: '3.50', realized: '12.00',
    });
    expect(unvalued).toMatchObject({ current: null, gain: null });
    expect(summary.total).toBe('100.00');
    expect(summary.liquidPercent).toBe(40);
    expect(summary.categories.map((c) => [c.key, c.percent])).toEqual([['bankAccounts', 40], ['stocks', 60]]);
    expect(summary.missing).toEqual(['SinValor']);
  });

  it('sin datos devuelve total cero y sin categorías', () => {
    const summary = buildWealthSummary(data());
    expect(summary).toMatchObject({ total: '0.00', liquidPercent: null, categories: [], positions: [], missing: [] });
  });
});

const tx = (date: string, type: 'INCOME' | 'EXPENSE', amount: string, categoryId: string) =>
  ({ date, type, amount, categoryId }) as Transaction;

describe('buildCashFlow', () => {
  it('agrega desde el primer movimiento, por año, mes y categoría', () => {
    const flow = buildCashFlow(
      [
        tx('2024-11-10', 'INCOME', '1000.00', 'nomina'),
        tx('2024-11-15', 'EXPENSE', '400.00', 'casa'),
        tx('2026-01-05', 'EXPENSE', '100.00', 'ocio'),
        tx('2026-12-31', 'EXPENSE', '999.00', 'futuro'),
      ],
      '2026-02-10',
    )!;

    expect(flow.firstDate).toBe('2024-11-10');
    expect(flow.months).toBe(16);
    expect(flow.totals).toMatchObject({ income: '1000.00', expense: '500.00', savings: '500.00', savingsPercent: 50 });
    expect(flow.averages.expense).toBe('31.25');
    expect(flow.byYear.map((y) => [y.period, y.savings])).toEqual([['2024', '600.00'], ['2026', '-100.00']]);
    expect(flow.last12Months).toHaveLength(12);
    expect(flow.last12Months[0].period).toBe('2025-03');
    expect(flow.expenseByCategory).toEqual([
      { categoryId: 'casa', total: '400.00', percent: 80, last12: '0.00', last12Percent: 0 },
      { categoryId: 'ocio', total: '100.00', percent: 20, last12: '100.00', last12Percent: 100 },
    ]);
  });

  it('devuelve null sin movimientos', () => {
    expect(buildCashFlow([], '2026-02-10')).toBeNull();
  });
});
