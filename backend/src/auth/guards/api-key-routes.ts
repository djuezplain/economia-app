/**
 * Spec 053 (plan.md §3, T5/T6): lo único que una clave de acceso puede hacer.
 * Es una lista cerrada: solo `GET`, y solo sobre estos controladores, indicados
 * por su primer segmento de ruta. Todo lo que no figure aquí (cuenta,
 * sesiones, claves, copia de seguridad, importaciones, cualquier escritura y
 * cualquier ruta futura) se rechaza sin más, así que añadir una ruta nueva a
 * la API no la abre a las claves por accidente.
 *
 * Cada prefijo es un controlador que solo lee datos económicos del usuario
 * autenticado y no tiene efectos secundarios en sus rutas `GET` (revisado en
 * T6, también `recurring-transactions`: `occurrences`, `reconciliation` y
 * `candidates` solo leen). Ampliar la lista es una decisión de seguridad: hay
 * que tocar esta constante y el test que la fija (`api-key-routes.spec.ts` y
 * `api-key-routes.e2e-spec.ts`).
 */
export const API_KEY_READABLE_PREFIXES: readonly string[] = [
  // Movimientos, categorías y resúmenes.
  'transactions',
  'categories',
  'dashboard',
  // Presupuestos y objetivos de ahorro.
  'expense-budgets',
  'savings-goals',
  'goals-progress',
  // Movimientos recurrentes.
  'recurring-transactions',
  // Patrimonio: cuentas y efectivo.
  'bank-accounts',
  'bank-account-balances',
  'cash-holdings',
  'cash-balances',
  // Patrimonio: acciones.
  'stocks',
  'stock-purchases',
  'stock-sales',
  'stock-valuations',
  'stock-dividends',
  // Patrimonio: fondos de inversión.
  'funds',
  'fund-purchases',
  'fund-sales',
  'fund-valuations',
  'fund-dividends',
  // Patrimonio: cripto, vehículos y planes de pensiones.
  'cryptos',
  'crypto-purchases',
  'crypto-valuations',
  'vehicles',
  'vehicle-valuations',
  'pension-plans',
  'pension-plan-contributions',
  'pension-plan-valuations',
];

/**
 * Express enruta sin distinguir mayúsculas y la comparación debe hacerse sobre
 * el mismo segmento que decide a qué controlador llega la petición, así que se
 * normaliza el primer segmento a minúsculas. Un segmento con `%` nunca se
 * admite: no hay ruta legítima que lo lleve.
 */
export function isApiKeyRouteAllowed(method: string, url: string): boolean {
  if (method !== 'GET') return false;
  const path = url.split('?')[0].split('#')[0];
  const first = path.split('/')[1];
  if (!first || first.includes('%')) return false;
  return API_KEY_READABLE_PREFIXES.includes(first.toLowerCase());
}
