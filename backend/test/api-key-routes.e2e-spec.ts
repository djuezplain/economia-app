import { Test, TestingModule } from '@nestjs/testing';
import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { INestApplication, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { AppModule } from '../src/app.module.js';
import { AuthGuard } from '../src/auth/guards/auth.guard.js';
import { RequireActiveUserGuard } from '../src/auth/guards/require-active-user.guard.js';
import { API_KEY_READABLE_PREFIXES, isApiKeyRouteAllowed } from '../src/auth/guards/api-key-routes.js';

interface Route {
  controller: string;
  method: string;
  path: string;
  guards: unknown[];
}

const GUARDS_METADATA = '__guards__';
const first = (value: unknown): string => (Array.isArray(value) ? String(value[0] ?? '') : String(value ?? ''));

/**
 * Spec 053, T6: recorre las rutas reales de la app y fija qué puede hacer una
 * clave. Si alguien añade una ruta `GET` bajo un controlador permitido, o abre
 * otro, este test falla y obliga a revisarlo.
 */
describe('Rutas permitidas a una clave (e2e) — spec 053 T6', () => {
  let app: INestApplication;
  let routes: Route[];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule, DiscoveryModule] }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    routes = [];
    for (const wrapper of moduleFixture.get(DiscoveryService).getControllers()) {
      const instance = wrapper.instance as object | undefined;
      const type = wrapper.metatype as (Function & { prototype: object }) | null;
      if (!instance || !type) continue;
      const base = first(Reflect.getMetadata(PATH_METADATA, type));
      const classGuards = (Reflect.getMetadata(GUARDS_METADATA, type) as unknown[] | undefined) ?? [];
      for (const name of Object.getOwnPropertyNames(type.prototype)) {
        const handler = (type.prototype as Record<string, unknown>)[name];
        if (typeof handler !== 'function' || name === 'constructor') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const sub = first(Reflect.getMetadata(PATH_METADATA, handler));
        const handlerGuards = (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? [];
        routes.push({
          controller: type.name,
          method: RequestMethod[method],
          path: `/${[base, sub].filter((p) => p && p !== '/').join('/')}`,
          guards: [...classGuards, ...handlerGuards],
        });
      }
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('encuentra las rutas de la app', () => {
    expect(routes.length).toBeGreaterThan(100);
  });

  it('una clave solo puede llegar a rutas GET', () => {
    const reachable = routes.filter((r) => isApiKeyRouteAllowed(r.method, r.path));
    expect(reachable.filter((r) => r.method !== 'GET')).toEqual([]);
  });

  it('todas las rutas alcanzables con una clave exigen sesión y cuenta activa', () => {
    const reachable = routes.filter((r) => isApiKeyRouteAllowed(r.method, r.path));
    const unguarded = reachable.filter((r) => !r.guards.includes(AuthGuard) || !r.guards.includes(RequireActiveUserGuard));
    expect(unguarded.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });

  it('cada prefijo de la lista corresponde a un controlador real', () => {
    const bases = new Set(routes.map((r) => r.path.split('/')[1]));
    expect(API_KEY_READABLE_PREFIXES.filter((p) => !bases.has(p))).toEqual([]);
  });

  /** Si esto falla, una ruta nueva se ha vuelto accesible a las claves (o una se ha cerrado): revisar y actualizar. */
  it('las rutas alcanzables con una clave son exactamente estas', () => {
    const reachable = routes.filter((r) => isApiKeyRouteAllowed(r.method, r.path)).map((r) => `${r.method} ${r.path}`).sort();
    expect(reachable).toEqual(
      [
        'GET /bank-account-balances', 'GET /bank-accounts', 'GET /cash-balances', 'GET /cash-holdings', 'GET /categories',
        'GET /crypto-purchases', 'GET /crypto-valuations', 'GET /cryptos', 'GET /dashboard/category-comparison',
        'GET /dashboard/comparison', 'GET /dashboard/month', 'GET /dashboard/seasonal', 'GET /dashboard/year',
        'GET /expense-budgets', 'GET /fund-dividends', 'GET /fund-purchases', 'GET /fund-sales', 'GET /fund-valuations',
        'GET /funds', 'GET /goals-progress/month', 'GET /goals-progress/year', 'GET /pension-plan-contributions',
        'GET /pension-plan-valuations', 'GET /pension-plans', 'GET /recurring-transactions',
        'GET /recurring-transactions/:id/occurrences/:date/candidates', 'GET /recurring-transactions/occurrences',
        'GET /recurring-transactions/reconciliation', 'GET /savings-goals', 'GET /stock-dividends', 'GET /stock-purchases',
        'GET /stock-sales', 'GET /stock-valuations', 'GET /stocks', 'GET /transactions', 'GET /transactions/:id',
        'GET /vehicle-valuations', 'GET /vehicles',
      ].sort(),
    );
  });

  it('las rutas de cuenta, claves, copia de seguridad e importaciones no son alcanzables', () => {
    const closed = ['/users/me', '/users/me/api-keys', '/users/me/export', '/users/me/export/archive', '/users/me/sessions', '/data-import'];
    for (const path of closed) expect(isApiKeyRouteAllowed('GET', path)).toBe(false);
    const reachable = routes.filter((r) => isApiKeyRouteAllowed(r.method, r.path));
    expect(reachable.filter((r) => /^\/(users|auth|data-import|import|receipts?|drive|scheduled-exports)/.test(r.path))).toEqual([]);
  });
});
