import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, XAxis, YAxis } from 'recharts';
import { useAuth } from '../auth/auth-context';
import { useConnectivity } from '../hooks/useConnectivity';
import { listBankAccountBalances } from '../api/bank-account-balances';
import { listBankAccounts } from '../api/bank-accounts';
import { listCashBalances } from '../api/cash-balances';
import { listCashHoldings } from '../api/cash-holdings';
import { listCryptoPurchases } from '../api/crypto-purchases';
import { listCryptoValuations } from '../api/crypto-valuations';
import { listCryptos } from '../api/cryptos';
import { listFundDividends } from '../api/fund-dividends';
import { listFundPurchases } from '../api/fund-purchases';
import { listFundSales } from '../api/fund-sales';
import { listFundValuations } from '../api/fund-valuations';
import { listFunds, updateFund } from '../api/funds';
import { listPensionPlanContributions } from '../api/pension-plan-contributions';
import { listPensionPlanValuations } from '../api/pension-plan-valuations';
import { listPensionPlans, updatePensionPlan } from '../api/pension-plans';
import { listStockDividends } from '../api/stock-dividends';
import { listStockPurchases } from '../api/stock-purchases';
import { listStockSales } from '../api/stock-sales';
import { listStockValuations } from '../api/stock-valuations';
import { listStocks, updateStock } from '../api/stocks';
import { listTransactions } from '../api/transactions';
import type { Transaction } from '../api/transactions';
import { listVehicleValuations } from '../api/vehicle-valuations';
import { listVehicles } from '../api/vehicles';
import { ApiError } from '../api/client';
import { CHART_AXIS_PROPS, CHART_GRID_PROPS, CHART_LEGEND_PROPS, CHART_LINE_PROPS } from '../components/chart-theme';
import { formatCurrency } from './home-shared';
import { todayIso } from './movements-shared';
import { buildCashFlow, buildWealthSummary, CATEGORY_LABELS } from './report.calculations';
import type { CategoryKey, LiquidityRow, MonthFlow, Position, ReportData } from './report.calculations';
import { earliestDataDate } from './wealth-evolution.calculations';

const PAGE_SIZE = 200; // máximo que acepta `GET /transactions`
const CHART_WIDTH = 680;

const CATEGORY_COLORS: Record<CategoryKey, string> = {
  bankAccounts: 'var(--wealth-cat-bank)',
  stocks: 'var(--wealth-cat-stocks)',
  funds: 'var(--wealth-cat-funds)',
  cryptos: 'var(--wealth-cat-crypto)',
  vehicles: 'var(--wealth-cat-vehicles)',
  pensionPlans: 'var(--wealth-cat-pension)',
  cash: 'var(--wealth-cat-cash)',
};

const INVESTMENT_CATEGORIES: CategoryKey[] = ['stocks', 'funds', 'cryptos', 'pensionPlans', 'vehicles'];

async function loadTransactions(): Promise<Transaction[]> {
  const first = await listTransactions({ limit: PAGE_SIZE, page: 1 });
  const items = [...first.items];
  for (let page = 2; items.length < first.totalItems; page++) {
    const next = await listTransactions({ limit: PAGE_SIZE, page });
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  return items;
}

async function loadReport(): Promise<{ data: ReportData; transactions: Transaction[] }> {
  const [
    bankAccounts, bankAccountBalances, stocks, stockPurchases, stockSales, stockValuations, stockDividends,
    funds, fundPurchases, fundSales, fundValuations, fundDividends, cryptos, cryptoPurchases, cryptoValuations,
    vehicles, vehicleValuations, pensionPlans, pensionPlanValuations, pensionPlanContributions,
    cashHoldings, cashBalances, transactions,
  ] = await Promise.all([
    listBankAccounts(), listBankAccountBalances(), listStocks(), listStockPurchases(), listStockSales(),
    listStockValuations(), listStockDividends(), listFunds(), listFundPurchases(), listFundSales(),
    listFundValuations(), listFundDividends(), listCryptos(), listCryptoPurchases(), listCryptoValuations(),
    listVehicles(), listVehicleValuations(), listPensionPlans(), listPensionPlanValuations(),
    listPensionPlanContributions(), listCashHoldings(), listCashBalances(), loadTransactions(),
  ]);
  return {
    data: {
      bankAccounts, bankAccountBalances, stocks, stockPurchases, stockSales, stockValuations, stockDividends,
      funds, fundPurchases, fundSales, fundValuations, fundDividends, cryptos, cryptoPurchases, cryptoValuations,
      vehicles, vehicleValuations, pensionPlans, pensionPlanValuations, pensionPlanContributions,
      cashHoldings, cashBalances,
    },
    transactions,
  };
}

const longDate = (iso: string) => iso.split('-').reverse().join('/');
const percent = (value: number | null) =>
  value === null ? '—' : `${value.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`;
const money = (value: string | null) => (value === null ? '—' : formatCurrency(value));
const compact = (value: number) => value.toLocaleString('es-ES', { notation: 'compact' });

/** `screenOnly` es una celda extra al final de cada fila que no se imprime; `excluded` deja la fila fuera del PDF. */
function Table({
  caption,
  head,
  rows,
  screenOnly,
}: {
  caption: string;
  head: string[];
  rows: Array<{ key: string; cells: ReactNode[]; excluded?: boolean; extra?: ReactNode }>;
  screenOnly?: string;
}) {
  return (
    <div className="report-scroll">
      <table className="table report-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
            {screenOnly && (
              <th scope="col" className="no-print">
                {screenOnly}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={row.excluded ? 'no-print report-row-excluded' : undefined}>
              {row.cells.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={i}>{cell}</td>
                ),
              )}
              {screenOnly && <td className="no-print">{row.extra}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const FLOW_SERIES = [
  { key: 'income', label: 'Ingresos', color: 'var(--chart-2)' },
  { key: 'expense', label: 'Gastos', color: 'var(--chart-5)' },
  { key: 'savings', label: 'Ahorro', color: 'var(--chart-4)' },
] as const;

/** Un mes por fila y un año por columna; «—» fuera del periodo con datos. */
function MonthByYearTable({ caption, months, field }: { caption: string; months: MonthFlow[]; field: keyof Omit<MonthFlow, 'month'> }) {
  const byMonth = new Map(months.map((m) => [m.month, m[field]]));
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))];
  return (
    <Table
      caption={caption}
      head={['Mes', ...years]}
      rows={MONTHS.map((name, i) => ({
        key: name,
        cells: [
          name,
          ...years.map((year) => {
            const value = byMonth.get(`${year}-${String(i + 1).padStart(2, '0')}`);
            return value === undefined ? '—' : money(value.toFixed(2));
          }),
        ],
      }))}
    />
  );
}

function LiquidityTable({ caption, detailHead, rows }: { caption: string; detailHead: string; rows: LiquidityRow[] }) {
  if (rows.length === 0) return null;
  return (
    <Table
      caption={caption}
      head={['Nombre', detailHead, 'Saldo', 'A fecha']}
      rows={rows.map((r) => ({
        key: r.id,
        cells: [r.name, r.detail || '—', r.amount === null ? 'Sin saldo' : money(r.amount), r.date ? longDate(r.date) : '—'],
      }))}
    />
  );
}

/** Bloque del informe con su casilla; desmarcado sigue en pantalla pero no sale en el PDF. */
function ReportSection({
  id,
  title,
  level: Heading = 'h2',
  included,
  onToggle,
  empty,
  children,
}: {
  /** Marcada pero sin nada que imprimir: fuera del PDF, visible en pantalla. */
  empty?: boolean;
  id: string;
  title: string;
  level?: 'h2' | 'h3';
  included: boolean;
  onToggle: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={!included ? 'no-print report-excluded' : empty ? 'no-print' : undefined}>
      <div className="report-section-head">
        <Heading id={id}>{title}</Heading>
        <label className="no-print">
          <input type="checkbox" checked={included} onChange={() => onToggle(id)} aria-label={`Incluir ${title} en el PDF`} />{' '}
          Incluir en el PDF
        </label>
      </div>
      {children}
    </section>
  );
}

/** Qué lista y qué llamada guardan la fecha de cada categoría con fecha editable. */
const DATED = {
  stocks: { list: 'stocks', update: updateStock },
  funds: { list: 'funds', update: updateFund },
  pensionPlans: { list: 'pensionPlans', update: updatePensionPlan },
} as const;

type DatedCategory = keyof typeof DATED;

/**
 * Fecha de adquisición: campo en pantalla, texto en el PDF. Se guarda al salir
 * del campo o con Intro (al teclear el año, `change` salta con fechas a medias).
 */
function AcquisitionDate({ position, onSave }: { position: Position; onSave: (date: string | null) => Promise<void> }) {
  const current = position.acquiredDate ?? '';
  const [value, setValue] = useState(current);
  useEffect(() => setValue(current), [current]);

  async function save(input: HTMLInputElement) {
    // Fecha incompleta o anterior a 1900 (año a medio escribir) o futura: se deja como estaba.
    if (input.validity.badInput || (value && (value < '1900-01-01' || value > todayIso()))) return setValue(current);
    if (value === current) return;
    await onSave(value || null).catch(() => setValue(current));
  }

  return (
    <>
      <input
        type="date"
        className="input report-date no-print"
        aria-label={`Fecha de adquisición de ${position.name}`}
        min="1900-01-01"
        max={todayIso()}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={(e) => void save(e.target)}
        onKeyDown={(e) => e.key === 'Enter' && void save(e.currentTarget)}
      />
      <span className="print-only">{current ? longDate(current) : '—'}</span>
    </>
  );
}

function PositionTables({
  category,
  positions,
  onSaveDate,
  excluded,
  onToggle,
}: {
  excluded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  category: CategoryKey;
  positions: Position[];
  onSaveDate: (category: DatedCategory, id: string, date: string | null) => Promise<void>;
}) {
  const label = CATEGORY_LABELS[category];
  const traded = category === 'stocks' || category === 'funds';
  const custody = category === 'vehicles' ? 'Matrícula' : 'Entidad';
  const datedCategory = category in DATED ? (category as DatedCategory) : null;
  const acquired = (p: Position) =>
    datedCategory ? [<AcquisitionDate position={p} onSave={(date) => onSaveDate(datedCategory, p.id, date)} />] : [];

  return (
    <>
      <Table
        caption={`${label}: posiciones`}
        head={[
          'Posición', custody, ...(datedCategory ? ['Adquirido el'] : []), 'Invertido', 'Valor actual', 'Plusvalía latente', '%',
          'Valorado el', ...(traded ? ['Dividendos', 'Realizada'] : []),
        ]}
        screenOnly={category === 'stocks' ? 'En el PDF' : undefined}
        rows={positions.map((p) => ({
          key: p.id,
          excluded: excluded.has(`stock-${p.id}`),
          extra: category === 'stocks' && (
            <input
              type="checkbox"
              checked={!excluded.has(`stock-${p.id}`)}
              onChange={() => onToggle(`stock-${p.id}`)}
              aria-label={`Incluir ${p.name} en el PDF`}
            />
          ),
          cells: [
            p.name,
            p.detail,
            ...acquired(p),
            money(p.invested),
            p.current === null ? 'Sin valoración' : money(p.current),
            money(p.gain),
            percent(p.gainPercent),
            p.valuationDate ? longDate(p.valuationDate) : '—',
            ...(traded ? [money(p.dividends), money(p.realized)] : []),
          ],
        }))}
      />
    </>
  );
}

/**
 * Spec 052. Informe de la situación actual y todo el histórico, para entregar a
 * un asesor financiero. Se exporta a PDF con el diálogo de impresión.
 */
export function ReportPage() {
  const { user, isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const isOnline = useConnectivity();
  const [report, setReport] = useState<Awaited<ReturnType<typeof loadReport>> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const today = todayIso();
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setExcluded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const sectionProps = (id: string) => ({ id, included: !excluded.has(id), onToggle: () => toggle(id) });
  /** Fuera del PDF por su categoría o, en las acciones, una a una. */
  const isExcluded = (p: Position) => excluded.has(`report-${p.category}`) || excluded.has(`stock-${p.id}`);

  const [onlyLiquidTotal, setOnlyLiquidTotal] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function saveDate(category: DatedCategory, id: string, date: string | null) {
    setSaveError(null);
    const { list, update } = DATED[category];
    try {
      await update(id, { acquisitionDate: date });
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'No se ha podido guardar la fecha.');
      throw err;
    }
    setReport(
      (current) =>
        current && {
          ...current,
          data: {
            ...current.data,
            [list]: current.data[list].map((item) => (item.id === id ? { ...item, acquisitionDate: date } : item)),
          },
        },
    );
  }

  useEffect(() => {
    if (!isAuthenticated || !isOnline) return;
    let cancelled = false;
    setLoadError(null);
    setReport(null);
    loadReport().then(
      (loaded) => {
        if (!cancelled) setReport(loaded);
      },
      (err) => {
        if (!cancelled) setLoadError(err instanceof ApiError ? err.message : 'No se han podido cargar los datos del informe.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isOnline]);

  // El navegador propone el título de la página como nombre del PDF.
  useEffect(() => {
    const previous = document.title;
    document.title = `Informe financiero ${today}`;
    return () => {
      document.title = previous;
    };
  }, [today]);

  const view = useMemo(() => {
    if (!report) return null;
    const { data, transactions } = report;
    const wealth = buildWealthSummary(data);
    // Las categorías desmarcadas no salen en el resumen de Patrimonio ni en sus gráficos.
    const hidden = INVESTMENT_CATEGORIES.filter((c) => excluded.has(`report-${c}`));
    const included = {
      ...data,
      stocks: data.stocks.filter((s) => !excluded.has(`stock-${s.id}`)),
      ...Object.fromEntries(hidden.map((c) => [c, []])),
      ...(excluded.has('report-liquidity') && { bankAccounts: [], cashHoldings: [] }),
    };
    const summary = buildWealthSummary(included);
    const flow = buildCashFlow(transactions, today);
    const earliestWealth = earliestDataDate(data);
    const firstDate = [earliestWealth, flow?.firstDate].filter((d): d is string => Boolean(d)).sort()[0] ?? null;
    return { wealth, summary, flow, firstDate };
  }, [report, today, excluded]);

  if (isAuthLoading) {
    return (
      <main>
        <p>Comprobando tu sesión…</p>
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <main>
        <h1>Informe para asesor financiero</h1>
        <p role="alert">Tienes que iniciar sesión para ver esto.</p>
        <p>
          <Link to="/login">Iniciar sesión</Link>
        </p>
      </main>
    );
  }

  if (!isOnline) {
    return (
      <main>
        <h1>Informe para asesor financiero</h1>
        <p role="status">Esta página requiere conexión a internet.</p>
      </main>
    );
  }

  return (
    <main className="report-page">
      <h1>Informe para asesor financiero</h1>
      {loadError && <p role="alert">{loadError}</p>}
      {!view && !loadError && <p role="status">Preparando el informe…</p>}

      {view && report && (
        <>
          <p className="report-meta">
            {user && <>Titular: {user.name || user.email} · </>}
            Situación a {longDate(today)}
            {view.firstDate && <> · Datos desde el {longDate(view.firstDate)}</>} · Importes en euros
          </p>
          <p className="no-print">
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              Exportar a PDF
            </button>{' '}
            <span className="report-hint">En el diálogo de impresión, elige «Guardar como PDF».</span>
          </p>

          <ReportSection title="Patrimonio" {...sectionProps('report-wealth')}>
            {view.summary.missing.length > 0 && (
              <p className="report-warning">
                No suman en el total por no tener valoración o saldo: {view.summary.missing.join(', ')}.
              </p>
            )}
            {view.summary.categories.length === 0 ? (
              <p>Sin datos de patrimonio.</p>
            ) : (
              <>
                <p>
                  Patrimonio total: <strong>{money(view.summary.total)}</strong>
                  {!excluded.has('report-liquidity') && (
                    <>
                      {' '}
                      · Liquidez (cuentas y efectivo): <strong>{money(view.summary.liquid)}</strong> (
                      {percent(view.summary.liquidPercent)})
                    </>
                  )}
                </p>
                <Table
                  caption="Reparto por categoría"
                  head={['Categoría', 'Importe', '% del total']}
                  rows={view.summary.categories.map((c) => ({ key: c.key, cells: [c.label, money(c.value), percent(c.percent)] }))}
                />
                <div className="report-chart" aria-hidden="true">
                  <BarChart
                    layout="vertical"
                    width={CHART_WIDTH}
                    height={40 + view.summary.categories.length * 30}
                    data={view.summary.categories.map((c) => ({ ...c, amount: parseFloat(c.value) }))}
                  >
                    <XAxis type="number" tickFormatter={compact} {...CHART_AXIS_PROPS} />
                    <YAxis type="category" dataKey="label" width={140} {...CHART_AXIS_PROPS} tick={{ ...CHART_AXIS_PROPS.tick, fill: 'var(--text)' }} />
                    <Bar dataKey="amount" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                      {view.summary.categories.map((c) => (
                        <Cell key={c.key} fill={CATEGORY_COLORS[c.key]} />
                      ))}
                    </Bar>
                  </BarChart>
                </div>
              </>
            )}
            {view.wealth.accounts.length + view.wealth.cash.length > 0 && (
              <ReportSection title="Cuentas bancarias y efectivo" level="h3" {...sectionProps('report-liquidity')}>
                <p className="no-print">
                  <label>
                    <input type="checkbox" checked={onlyLiquidTotal} onChange={(e) => setOnlyLiquidTotal(e.target.checked)} />{' '}
                    Solo el total, sin el detalle
                  </label>
                </p>
                {onlyLiquidTotal ? (
                  <p>
                    Total cuentas bancarias y efectivo: <strong>{money(view.wealth.liquid)}</strong>
                  </p>
                ) : (
                  <>
                    <LiquidityTable caption="Cuentas bancarias" detailHead="Número" rows={view.wealth.accounts} />
                    <LiquidityTable caption="Efectivo" detailHead="Detalle" rows={view.wealth.cash} />
                  </>
                )}
              </ReportSection>
            )}
          </ReportSection>

          <ReportSection title="Flujo de caja" {...sectionProps('report-flow')}>
            {!view.flow ? (
              <p>Sin movimientos registrados.</p>
            ) : (
              <>
                <Table
                  caption={`Media mensual desde el ${longDate(view.flow.firstDate)} (${view.flow.months} ${view.flow.months === 1 ? 'mes' : 'meses'})`}
                  head={['Concepto', 'Media mensual']}
                  rows={[
                    { key: 'income', cells: ['Ingresos', money(view.flow.income)] },
                    { key: 'expense', cells: ['Gastos', money(view.flow.expense)] },
                    { key: 'savings', cells: ['Ahorro', money(view.flow.savings)] },
                    { key: 'pct', cells: ['% de ahorro', percent(view.flow.savingsPercent)] },
                  ]}
                />
                <figure className="report-figure">
                  <figcaption>Evolución mensual del flujo de caja (el mes actual está en curso)</figcaption>
                  <div className="report-chart" aria-hidden="true">
                    <ComposedChart width={CHART_WIDTH} height={260} data={view.flow.byMonth}>
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis
                        dataKey="month"
                        minTickGap={20}
                        tickFormatter={(m: string) => `${m.slice(5, 7)}/${m.slice(2, 4)}`}
                        {...CHART_AXIS_PROPS}
                      />
                      <YAxis width={60} tickFormatter={compact} {...CHART_AXIS_PROPS} />
                      <Legend {...CHART_LEGEND_PROPS} />
                      {FLOW_SERIES.slice(0, 2).map((f) => (
                        <Bar key={f.key} dataKey={f.key} name={f.label} fill={f.color} isAnimationActive={false} />
                      ))}
                      <Line {...CHART_LINE_PROPS} dataKey="savings" name="Ahorro" stroke="var(--chart-4)" isAnimationActive={false} />
                    </ComposedChart>
                  </div>
                </figure>
                {FLOW_SERIES.map((f) => (
                  <MonthByYearTable key={f.key} caption={`${f.label} por mes y año`} months={view.flow!.byMonth} field={f.key} />
                ))}
              </>
            )}
          </ReportSection>

          <section
            aria-labelledby="report-investments"
            className={
              view.wealth.positions.length > 0 && view.wealth.positions.every(isExcluded)
                ? 'no-print'
                : undefined
            }
          >
            <h2 id="report-investments">Detalle de inversiones y bienes</h2>
            <p className="report-hint no-print">
              La fecha de adquisición se puede editar; si la dejas vacía se usa la primera compra o aportación.
            </p>
            {saveError && <p role="alert">{saveError}</p>}
            {view.wealth.positions.length === 0 ? (
              <p>Sin posiciones registradas.</p>
            ) : (
              INVESTMENT_CATEGORIES.map((category) => {
                const positions = view.wealth.positions.filter((p) => p.category === category);
                return positions.length > 0 ? (
                  <ReportSection
                    key={category}
                    level="h3"
                    title={CATEGORY_LABELS[category]}
                    {...sectionProps(`report-${category}`)}
                    empty={positions.every(isExcluded)}
                  >
                    <PositionTables
                      category={category}
                      positions={positions}
                      onSaveDate={saveDate}
                      excluded={excluded}
                      onToggle={toggle}
                    />
                  </ReportSection>
                ) : null;
              })
            )}
          </section>
        </>
      )}
    </main>
  );
}
