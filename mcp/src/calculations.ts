/**
 * Spec 053, T1: los cálculos del informe se reutilizan tal cual desde el
 * frontend (solo importan `decimal.js` y tipos), así las cifras que ve Claude
 * coinciden con las del informe y de "Resumen Patrimonio".
 */
export { buildCashFlow, buildWealthSummary, CATEGORY_LABELS, maskAccountNumber } from '../../frontend/src/pages/report.calculations';
export type { CashFlowSummary, CategoryKey, MonthFlow, Position, ReportData, WealthSummary } from '../../frontend/src/pages/report.calculations';
