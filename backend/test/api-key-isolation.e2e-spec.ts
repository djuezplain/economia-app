import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import { eq } from 'drizzle-orm';
import { AppModule } from '../src/app.module.js';
import { DB } from '../src/db/db.module.js';
import type { Database } from '../src/db/db.module.js';
import * as s from '../src/db/schema/index.js';
import { ApiKeysService } from '../src/api-keys/api-keys.service.js';
import { ApiKeyRateLimiter } from '../src/api-keys/api-key-rate-limiter.js';
import { API_KEY_READABLE_PREFIXES } from '../src/auth/guards/api-key-routes.js';

/** Ids de lo sembrado para un usuario, por controlador (prefijo de ruta). */
type Seeded = Record<string, string[]> & { recurringId: string; transactionId: string };

/**
 * Spec 053, T8 (constitución §2): una clave solo ve los datos de su
 * propietario en TODAS las rutas de consulta. Se siembran datos distintos para
 * dos usuarios en cada tabla y se comprueba, ruta por ruta, que cada clave
 * recibe sus filas y ninguna de la otra.
 */
describe('Aislamiento de las claves entre usuarios (e2e) — spec 053 T8', () => {
  let app: INestApplication<App>;
  let db: Database;
  let keys: ApiKeysService;
  let limiter: ApiKeyRateLimiter;
  const PASSWORD = 'Contraseña-Segura-123';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    // Puerto fijo: ver el comentario de `api-key-auth.e2e-spec.ts`.
    await app.listen(0);
    db = moduleFixture.get<Database>(DB);
    keys = moduleFixture.get(ApiKeysService);
    limiter = app.get(ApiKeyRateLimiter);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    limiter.resetForTests();
    await db.delete(s.apiKeys);
    await db.delete(s.users);
  });

  async function createUser(email: string) {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db.insert(s.users).values({ email, passwordHash, name: 'Usuario', status: 'ACTIVE' }).returning();
    return user;
  }

  /** Una fila en cada tabla de consulta; `n` distingue los importes y nombres entre usuarios. */
  async function seed(userId: string, tag: string, n: number): Promise<Seeded> {
    const ids: Record<string, string[]> = {};
    const add = (prefix: string, rows: { id: string }[]) => {
      ids[prefix] = [...(ids[prefix] ?? []), ...rows.map((r) => r.id)];
    };
    const amount = `${n}11.11`;
    const date = '2026-12-05';

    const [category] = await db.insert(s.categories).values({ userId, type: 'EXPENSE', name: `Cat ${tag}` }).returning();
    add('categories', [category]);
    const [tx] = await db.insert(s.transactions).values({ userId, type: 'EXPENSE', date, categoryId: category.id, concept: `Gasto ${tag}`, amount }).returning();
    add('transactions', [tx]);
    // Mensual y anual: `goals-progress/year` solo mira el objetivo anual.
    add('savings-goals', await db.insert(s.savingsGoals).values(
      (['MONTHLY', 'ANNUAL'] as const).map((period) => ({ userId, period, targetType: 'AMOUNT' as const, targetValue: amount, alertThresholdPercent: '80' })),
    ).returning());
    add('expense-budgets', await db.insert(s.expenseBudgets).values({ userId, categoryId: category.id, targetType: 'AMOUNT', targetValue: amount, alertThresholdPercent: '80' }).returning());
    const [recurring] = await db.insert(s.recurringTransactions).values({ userId, type: 'EXPENSE', categoryId: category.id, concept: `Recurrente ${tag}`, amount, frequency: 'MONTHLY', startDate: '2026-01-01' }).returning();
    add('recurring-transactions', [recurring]);

    const [account] = await db.insert(s.bankAccounts).values({ userId, bank: `Banco ${tag}`, accountNumber: `ES00${n}0000000000000000` }).returning();
    add('bank-accounts', [account]);
    add('bank-account-balances', await db.insert(s.bankAccountBalances).values({ bankAccountId: account.id, euros: amount, date }).returning());
    const [cash] = await db.insert(s.cashHoldings).values({ userId, location: `Caja ${tag}` }).returning();
    add('cash-holdings', [cash]);
    add('cash-balances', await db.insert(s.cashBalances).values({ cashHoldingId: cash.id, amount, date }).returning());

    const [stock] = await db.insert(s.stocks).values({ userId, custodyBank: `Broker ${tag}`, stock: `Acción ${tag}` }).returning();
    add('stocks', [stock]);
    add('stock-purchases', await db.insert(s.stockPurchases).values({ stockId: stock.id, shareCount: '10', purchasePrice: amount, date }).returning());
    add('stock-sales', await db.insert(s.stockSales).values({ stockId: stock.id, shareCount: '1', salePrice: amount, date }).returning());
    add('stock-valuations', await db.insert(s.stockValuations).values({ stockId: stock.id, pricePerShare: amount, date }).returning());
    add('stock-dividends', await db.insert(s.stockDividends).values({ stockId: stock.id, netAmount: amount, date }).returning());

    const [fund] = await db.insert(s.funds).values({ userId, custodyBank: `Gestora ${tag}`, fund: `Fondo ${tag}` }).returning();
    add('funds', [fund]);
    add('fund-purchases', await db.insert(s.fundPurchases).values({ fundId: fund.id, shareCount: '10', purchasePrice: amount, date }).returning());
    add('fund-sales', await db.insert(s.fundSales).values({ fundId: fund.id, shareCount: '1', salePrice: amount, date }).returning());
    add('fund-valuations', await db.insert(s.fundValuations).values({ fundId: fund.id, pricePerShare: amount, date }).returning());
    add('fund-dividends', await db.insert(s.fundDividends).values({ fundId: fund.id, netAmount: amount, date }).returning());

    const [crypto] = await db.insert(s.cryptos).values({ userId, exchange: `Exchange ${tag}`, crypto: `Cripto ${tag}` }).returning();
    add('cryptos', [crypto]);
    add('crypto-purchases', await db.insert(s.cryptoPurchases).values({ cryptoId: crypto.id, quantity: '2', purchasePrice: amount, date }).returning());
    add('crypto-valuations', await db.insert(s.cryptoValuations).values({ cryptoId: crypto.id, pricePerUnit: amount, date }).returning());

    const [vehicle] = await db.insert(s.vehicles).values({ userId, brandModel: `Coche ${tag}`, plate: `${n}${n}${n}${n}XXX`, purchasePrice: amount, purchaseDate: date }).returning();
    add('vehicles', [vehicle]);
    add('vehicle-valuations', await db.insert(s.vehicleValuations).values({ vehicleId: vehicle.id, value: amount, date }).returning());

    const [plan] = await db.insert(s.pensionPlans).values({ userId, managingEntity: `Entidad ${tag}`, plan: `Plan ${tag}` }).returning();
    add('pension-plans', [plan]);
    add('pension-plan-contributions', await db.insert(s.pensionPlanContributions).values({ pensionPlanId: plan.id, amount, date }).returning());
    add('pension-plan-valuations', await db.insert(s.pensionPlanValuations).values({ pensionPlanId: plan.id, value: amount, date }).returning());

    return Object.assign(ids, { recurringId: recurring.id, transactionId: tx.id }) as Seeded;
  }

  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${key}`);

  async function twoUsers() {
    const a = await createUser('alfa@example.com');
    const b = await createUser('beta@example.com');
    return {
      a: { user: a, key: (await keys.create(a.id, 'Alfa', 30)).key, data: await seed(a.id, 'ALFA', 1) },
      b: { user: b, key: (await keys.create(b.id, 'Beta', 30)).key, data: await seed(b.id, 'BETA', 2) },
    };
  }

  const listPrefixes = API_KEY_READABLE_PREFIXES.filter((p) => !['dashboard', 'goals-progress'].includes(p));

  it('cada clave recibe sus filas y ninguna del otro usuario en todas las listas', async () => {
    const { a, b } = await twoUsers();

    for (const prefix of listPrefixes) {
      limiter.resetForTests();
      for (const [me, other] of [[a, b], [b, a]] as const) {
        const text = JSON.stringify((await get(`/${prefix}`, me.key).expect(200)).body);
        for (const id of me.data[prefix]) expect(text, `${prefix}: falta una fila propia`).toContain(id);
        for (const id of other.data[prefix]) expect(text, `${prefix}: aparece una fila ajena`).not.toContain(id);
      }
    }
  });

  it('un usuario sin datos recibe listas vacías, nunca las de otros', async () => {
    const { a, b } = await twoUsers();
    const empty = await createUser('vacio@example.com');
    const { key } = await keys.create(empty.id, 'Vacía', 30);

    for (const prefix of listPrefixes) {
      limiter.resetForTests();
      const text = JSON.stringify((await get(`/${prefix}`, key).expect(200)).body);
      for (const id of [...a.data[prefix], ...b.data[prefix]]) expect(text, `${prefix}: ve filas de otros`).not.toContain(id);
    }
  });

  it('un movimiento ajeno se pide por id y da 404; el propio da 200', async () => {
    const { a, b } = await twoUsers();
    await get(`/transactions/${a.data.transactionId}`, a.key).expect(200);
    await get(`/transactions/${b.data.transactionId}`, a.key).expect(404);
    await get(`/transactions/${a.data.transactionId}`, b.key).expect(404);
  });

  it('los resúmenes del dashboard y los objetivos solo suman lo propio', async () => {
    const { a, b } = await twoUsers();
    const pairs: [string, string][] = [
      ['/dashboard/month?month=2026-12', 'month'],
      ['/dashboard/year?year=2026', 'year'],
      ['/goals-progress/month?month=2026-12', 'goals-month'],
      ['/goals-progress/year?year=2026', 'goals-year'],
    ];

    for (const [path] of pairs) {
      limiter.resetForTests();
      const mine = JSON.stringify((await get(path, a.key).expect(200)).body);
      const theirs = JSON.stringify((await get(path, b.key).expect(200)).body);
      expect(mine, path).toContain('111.11');
      expect(mine, path).not.toContain('211.11');
      expect(theirs, path).toContain('211.11');
      expect(theirs, path).not.toContain('111.11');
    }
  });

  it('los movimientos recurrentes y su conciliación solo muestran los propios', async () => {
    const { a, b } = await twoUsers();
    const own = JSON.stringify((await get('/recurring-transactions/occurrences?from=2026-12-01&to=2026-12-31', a.key).expect(200)).body);
    expect(own).toContain(a.data.recurringId);
    expect(own).not.toContain(b.data.recurringId);

    await get('/recurring-transactions/reconciliation', a.key).expect(200).then((res) => {
      expect(JSON.stringify(res.body)).not.toContain(b.data.recurringId);
    });
    await get(`/recurring-transactions/${b.data.recurringId}/occurrences/2026-12-01/candidates`, a.key).expect(404);
  });

  it('una clave de un usuario no revoca ni ve las claves de otro, aunque conozca su id', async () => {
    const { a, b } = await twoUsers();
    const [keyOfB] = await keys.list(b.user.id);

    await request(app.getHttpServer()).delete(`/users/me/api-keys/${keyOfB.id}`).set('Authorization', `Bearer ${a.key}`).expect(403);
    await get('/users/me/api-keys', a.key).expect(403);
    expect((await keys.list(b.user.id))[0].status).toBe('active');
  });

  it('eliminar la cuenta elimina sus claves y deja de funcionar al instante, sin tocar las de otros', async () => {
    const { a, b } = await twoUsers();
    await get('/categories', b.key).expect(200);

    const login = await request(app.getHttpServer()).post('/auth/login').send({ email: b.user.email, password: PASSWORD }).expect(200);
    await request(app.getHttpServer())
      .delete('/users/me')
      .set('Authorization', `Bearer ${login.body.accessToken as string}`)
      .send({ password: PASSWORD })
      .expect(204);

    expect(await db.select().from(s.apiKeys).where(eq(s.apiKeys.userId, b.user.id))).toEqual([]);
    await get('/categories', b.key).expect(401);
    await get('/categories', a.key).expect(200);
    expect(await keys.list(a.user.id)).toHaveLength(1);
  });
});
