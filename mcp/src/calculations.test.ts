import { describe, expect, it } from 'vitest';
import { buildCashFlow, buildWealthSummary } from './calculations';
import type { ReportData } from './calculations';

const keys = [
  'bankAccounts', 'bankAccountBalances', 'stocks', 'stockPurchases', 'stockSales', 'stockValuations', 'stockDividends',
  'funds', 'fundPurchases', 'fundSales', 'fundValuations', 'fundDividends', 'cryptos', 'cryptoPurchases',
  'cryptoValuations', 'vehicles', 'vehicleValuations', 'pensionPlans', 'pensionPlanValuations',
  'pensionPlanContributions', 'cashHoldings', 'cashBalances',
];
const empty = Object.fromEntries(keys.map((k) => [k, []]));

describe('cálculos compartidos con el informe', () => {
  it('da las mismas cifras que el test del informe en el frontend', () => {
    const summary = buildWealthSummary({
      ...empty,
      stocks: [{ id: 'a', stock: 'Parcial', custodyBank: 'B' }],
      stockPurchases: [{ id: '1', stockId: 'a', shareCount: '10', purchasePrice: '5', date: '2025-01-01', createdAt: '2025-01-01' }],
      stockSales: [{ id: 's1', stockId: 'a', shareCount: '4', salePrice: '8', date: '2025-02-01', createdAt: '2' }],
      stockValuations: [{ stockId: 'a', pricePerShare: '10', date: '2025-03-01' }],
      stockDividends: [{ stockId: 'a', netAmount: '3.50' }],
      bankAccounts: [{ id: 'k', bank: 'Banco', alias: null, accountNumber: '00001234' }],
      bankAccountBalances: [{ bankAccountId: 'k', euros: '40.00', date: '2025-03-01' }],
    } as unknown as ReportData);

    expect(summary.total).toBe('100.00');
    expect(summary.positions[0]).toMatchObject({ invested: '30.00', current: '60.00', dividends: '3.50', realized: '12.00' });
  });

  it('calcula la media mensual del flujo de caja', () => {
    const flow = buildCashFlow(
      [
        { date: '2024-11-10', type: 'INCOME', amount: '1000.00', categoryId: 'n' },
        { date: '2024-11-15', type: 'EXPENSE', amount: '400.00', categoryId: 'c' },
      ] as never,
      '2024-12-31',
    );
    expect(flow).toMatchObject({ months: 2, income: '500.00', expense: '200.00', savings: '300.00' });
  });
});
