import { describe, expect, it } from 'vitest';
import { API_KEY_READABLE_PREFIXES, isApiKeyRouteAllowed } from './api-key-routes.js';

describe('isApiKeyRouteAllowed', () => {
  it('permite GET en un controlador de la lista, con o sin subruta y query', () => {
    expect(isApiKeyRouteAllowed('GET', '/categories')).toBe(true);
    expect(isApiKeyRouteAllowed('GET', '/categories/123')).toBe(true);
    expect(isApiKeyRouteAllowed('GET', '/categories?type=EXPENSE')).toBe(true);
  });

  it('no distingue mayúsculas, como el enrutado de Express', () => {
    expect(isApiKeyRouteAllowed('GET', '/Categories')).toBe(true);
    expect(isApiKeyRouteAllowed('GET', '/USERS/me')).toBe(false);
  });

  it('rechaza cualquier método que no sea GET', () => {
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
      expect(isApiKeyRouteAllowed(method, '/categories')).toBe(false);
    }
  });

  it('rechaza rutas que no están en la lista, incluidas las de cuenta', () => {
    for (const url of ['/users/me', '/users/me/api-keys', '/auth/login', '/data-import', '/receipts', '/', '', '/health']) {
      expect(isApiKeyRouteAllowed('GET', url)).toBe(false);
    }
  });

  it('no se deja engañar por prefijos parecidos, segmentos codificados ni dobles barras', () => {
    expect(isApiKeyRouteAllowed('GET', '/categories-secret')).toBe(false);
    expect(isApiKeyRouteAllowed('GET', '/categor%69es')).toBe(false);
    expect(isApiKeyRouteAllowed('GET', '//categories')).toBe(false);
    expect(isApiKeyRouteAllowed('GET', 'categories')).toBe(false);
  });

  describe('lista cerrada (spec 053 T6)', () => {
    /** Si esto falla, alguien ha cambiado qué puede leer una clave: es una decisión de seguridad, no un detalle. */
    it('es exactamente esta', () => {
      expect([...API_KEY_READABLE_PREFIXES].sort()).toEqual(
        [
          'bank-account-balances', 'bank-accounts', 'cash-balances', 'cash-holdings', 'categories', 'crypto-purchases',
          'crypto-valuations', 'cryptos', 'dashboard', 'expense-budgets', 'fund-dividends', 'fund-purchases', 'fund-sales',
          'fund-valuations', 'funds', 'goals-progress', 'pension-plan-contributions', 'pension-plan-valuations',
          'pension-plans', 'recurring-transactions', 'savings-goals', 'stock-dividends', 'stock-purchases', 'stock-sales',
          'stock-valuations', 'stocks', 'transactions', 'vehicle-valuations', 'vehicles',
        ].sort(),
      );
    });

    it('no tiene duplicados', () => {
      expect(new Set(API_KEY_READABLE_PREFIXES).size).toBe(API_KEY_READABLE_PREFIXES.length);
    });

    it('permite GET en cada prefijo y nada más', () => {
      for (const prefix of API_KEY_READABLE_PREFIXES) {
        expect(isApiKeyRouteAllowed('GET', `/${prefix}`)).toBe(true);
        for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'HEAD']) {
          expect(isApiKeyRouteAllowed(method, `/${prefix}`)).toBe(false);
        }
      }
    });

    it('deja fuera todo lo que no es consulta de datos económicos', () => {
      const closed = [
        'auth', 'users', 'users/me', 'users/me/api-keys', 'users/me/sessions', 'users/me/export', 'data-import', 'import/excel',
        'import/google-sheet', 'stock-import', 'receipt-import', 'receipts', 'receipt-tags', 'shopping-lists', 'products',
        'supermarkets', 'drive', 'auth/drive', 'scheduled-exports', 'health',
      ];
      for (const path of closed) expect(isApiKeyRouteAllowed('GET', `/${path}`)).toBe(false);
    });
  });
});
