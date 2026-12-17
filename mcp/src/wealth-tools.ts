import { buildWealthSummary, CATEGORY_LABELS } from './calculations';
import type { CategoryKey, Position } from './calculations';
import type { WealthDataSource } from './data';

/** Categorías de la herramienta `posiciones_inversion`, en los mismos términos que el informe. */
export const POSITION_CATEGORIES = ['stocks', 'funds', 'cryptos', 'pensionPlans', 'vehicles'] as const;
export type PositionCategory = (typeof POSITION_CATEGORIES)[number];

function positionView(p: Position) {
  return {
    categoria: CATEGORY_LABELS[p.category],
    nombre: p.name,
    detalle: p.detail,
    fechaAdquisicion: p.acquiredDate,
    invertido: p.invested,
    valorActual: p.current,
    plusvalia: p.gain,
    plusvaliaPorcentaje: p.gainPercent,
    fechaValoracion: p.valuationDate,
    dividendos: p.dividends,
    plusvaliaRealizada: p.realized,
  };
}

/**
 * `resumen_patrimonio` (spec 053 H4): total, liquidez y reparto por categoría
 * a la fecha de la última valoración o saldo conocido. Son los mismos
 * cálculos que el informe, con los números de cuenta enmascarados.
 */
export async function resumenPatrimonio(source: WealthDataSource) {
  const summary = buildWealthSummary(await source.load());
  return {
    patrimonioTotal: summary.total,
    liquidez: summary.liquid,
    liquidezPorcentaje: summary.liquidPercent,
    categorias: summary.categories.map((c) => ({ categoria: c.label, valor: c.value, porcentaje: c.percent })),
    cuentasBancarias: summary.accounts.map((a) => ({ nombre: a.name, cuenta: a.detail, saldo: a.amount, fecha: a.date })),
    efectivo: summary.cash.map((c) => ({ ubicacion: c.name, importe: c.amount, fecha: c.date })),
    sinValoracionNiSaldo: summary.missing,
  };
}

/** `posiciones_inversion`: posiciones abiertas, por categoría, con invertido, valor actual, plusvalía y dividendos. */
export async function posicionesInversion(source: WealthDataSource, categoria?: PositionCategory) {
  const summary = buildWealthSummary(await source.load());
  const keys: CategoryKey[] = categoria ? [categoria] : [...POSITION_CATEGORIES];
  return {
    posiciones: summary.positions.filter((p) => keys.includes(p.category)).map(positionView),
    sinValoracion: summary.missing,
  };
}
