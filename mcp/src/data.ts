import type { EconomiaClient } from './client';
import type { ReportData } from './calculations';

type Loaders = { [K in keyof ReportData]: string };

/** Las 22 listas que carga el informe, con su ruta de la API (todas están en la lista de solo lectura de las claves). */
const WEALTH_PATHS: Loaders = {
  bankAccounts: '/bank-accounts',
  bankAccountBalances: '/bank-account-balances',
  cashHoldings: '/cash-holdings',
  cashBalances: '/cash-balances',
  stocks: '/stocks',
  stockPurchases: '/stock-purchases',
  stockSales: '/stock-sales',
  stockValuations: '/stock-valuations',
  stockDividends: '/stock-dividends',
  funds: '/funds',
  fundPurchases: '/fund-purchases',
  fundSales: '/fund-sales',
  fundValuations: '/fund-valuations',
  fundDividends: '/fund-dividends',
  cryptos: '/cryptos',
  cryptoPurchases: '/crypto-purchases',
  cryptoValuations: '/crypto-valuations',
  vehicles: '/vehicles',
  vehicleValuations: '/vehicle-valuations',
  pensionPlans: '/pension-plans',
  pensionPlanValuations: '/pension-plan-valuations',
  pensionPlanContributions: '/pension-plan-contributions',
};

/**
 * Cargar el patrimonio son 22 peticiones y la clave admite 60 por minuto, así
 * que el resultado se reutiliza unos segundos: dos herramientas seguidas
 * (por ejemplo resumen y posiciones) no gastan la cuota dos veces.
 */
export const WEALTH_CACHE_MS = 30_000;

export class WealthDataSource {
  private cached: { at: number; data: Promise<ReportData> } | null = null;

  constructor(
    private readonly client: EconomiaClient,
    private readonly now: () => number = Date.now,
  ) {}

  load(): Promise<ReportData> {
    const now = this.now();
    if (this.cached && now - this.cached.at < WEALTH_CACHE_MS) return this.cached.data;

    const data = this.fetchAll();
    this.cached = { at: now, data };
    // Un fallo no se guarda: la siguiente llamada vuelve a intentarlo.
    data.catch(() => {
      if (this.cached?.data === data) this.cached = null;
    });
    return data;
  }

  private async fetchAll(): Promise<ReportData> {
    const keys = Object.keys(WEALTH_PATHS) as Array<keyof ReportData>;
    const lists = await Promise.all(keys.map((key) => this.client.get<unknown[]>(WEALTH_PATHS[key])));
    return Object.fromEntries(keys.map((key, i) => [key, lists[i]])) as unknown as ReportData;
  }
}
