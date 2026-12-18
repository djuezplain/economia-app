import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { eq } from 'drizzle-orm';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module.js';
import { QuotesRateLimitGuard } from '../src/quotes/quotes-rate-limit.guard.js';
import { DB } from '../src/db/db.module.js';
import type { Database } from '../src/db/db.module.js';
import { cryptoPurchases, cryptoValuations, cryptos, fundPurchases, fundValuations, funds, stockPurchases, stockSales, stockValuations, stocks, users } from '../src/db/schema/index.js';
import { QUOTE_SOURCE, QuoteError, type Quote, type QuoteSource } from '../src/quotes/quote-source.js';
import { QuotesScheduler } from '../src/quotes/quotes.scheduler.js';

const QUOTES: Record<string, Quote> = {
  'ITX.MC': { symbol: 'ITX.MC', name: 'Inditex', price: '50.5', currency: 'EUR', date: '2026-12-17' },
  AAPL: { symbol: 'AAPL', name: 'Apple', price: '200', currency: 'USD', date: '2026-12-17' },
  'BTC-EUR': { symbol: 'BTC-EUR', name: 'Bitcoin EUR', price: '42087.23', currency: 'EUR', date: '2026-12-18' },
  'FONDO.F': { symbol: 'FONDO.F', name: 'Fondo', price: '61.3779', currency: 'EUR', date: '2026-12-16' },
};

const fakeSource: QuoteSource = {
  search: async () => [
    { symbol: 'ITX.MC', name: 'Inditex', exchange: 'Madrid', type: 'EQUITY' },
    { symbol: 'BTC-EUR', name: 'Bitcoin EUR', exchange: 'CCC', type: 'CRYPTOCURRENCY' },
  ],
  latest: async (symbol) => {
    const quote = QUOTES[symbol];
    if (!quote) throw new QuoteError('Yahoo Finance no conoce ese valor.');
    return quote;
  },
  eurRates: async () => [{ date: '2026-12-17', rate: '1.25' }],
};

describe('Cotizaciones automáticas (e2e) — spec 054', () => {
  let app: INestApplication<App>;
  let db: Database;
  const PASSWORD = 'Contraseña-Segura-123';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(QUOTE_SOURCE)
      .useValue(fakeSource)
      .compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    db = moduleFixture.get<Database>(DB);
  });

  afterAll(async () => {
    await db.delete(users);
    await app.close();
  });

  beforeEach(async () => {
    await db.delete(users);
    app.get(QuotesRateLimitGuard).resetForTests();
  });

  async function setup(email: string) {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db.insert(users).values({ email, passwordHash, name: 'Usuario', status: 'ACTIVE' }).returning();
    const login = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD }).expect(200);
    const bearer = `Bearer ${login.body.accessToken}`;
    const server = () => request(app.getHttpServer());
    return {
      user,
      get: (url: string) => server().get(url).set('Authorization', bearer),
      put: (url: string) => server().put(url).set('Authorization', bearer),
      post: (url: string) => server().post(url).set('Authorization', bearer),
      del: (url: string) => server().delete(url).set('Authorization', bearer),
    };
  }

  async function addStock(userId: string, name: string, quoteSymbol: string | null, shares = '10') {
    const [stock] = await db.insert(stocks).values({ userId, custodyBank: 'BBVA', stock: name, quoteSymbol }).returning();
    await db.insert(stockPurchases).values({ stockId: stock.id, shareCount: shares, purchasePrice: '1', date: '2026-01-01' });
    return stock;
  }

  const valuationsOf = (stockId: string) => db.query.stockValuations.findMany({ where: eq(stockValuations.stockId, stockId) });

  it('sin autenticar, 401', async () => {
    await request(app.getHttpServer()).post('/quotes/refresh').expect(401);
  });

  it('busca solo los tipos de la clase pedida y previsualiza en euros', async () => {
    const api = await setup('uno@example.com');
    const found = await api.get('/quotes/search?q=inditex&kind=stocks').expect(200);
    expect(found.body.map((m: { symbol: string }) => m.symbol)).toEqual(['ITX.MC']);

    const preview = await api.get('/quotes/preview?symbol=AAPL').expect(200);
    expect(preview.body.priceEur).toBe('160.00000000');
    await api.get('/quotes/preview?symbol=NOPE').expect(502);
    await api.get('/quotes/preview?symbol=a%20b').expect(400);
    await api.get('/quotes/search?q=x&kind=otra').expect(400);
  });

  it('vincula y quita el vínculo sin tocar las valoraciones; la posición de otro da 404', async () => {
    const api = await setup('uno@example.com');
    const other = await setup('otro@example.com');
    const stock = await addStock(api.user.id, 'Inditex', null);
    await db.insert(stockValuations).values({ stockId: stock.id, pricePerShare: '40', date: '2026-11-01' });

    await other.put(`/quotes/links/stocks/${stock.id}`).send({ symbol: 'ITX.MC' }).expect(404);
    await other.del(`/quotes/links/stocks/${stock.id}`).expect(404);
    await api.put(`/quotes/links/stocks/${stock.id}`).send({ symbol: 'NOPE' }).expect(502);
    await api.put(`/quotes/links/stocks/${stock.id}`).send({ symbol: 'ITX.MC' }).expect(200);
    expect(await db.query.stocks.findFirst({ where: eq(stocks.id, stock.id) })).toMatchObject({ quoteSymbol: 'ITX.MC', quoteName: 'Inditex' });

    await api.del(`/quotes/links/stocks/${stock.id}`).expect(204);
    expect(await db.query.stocks.findFirst({ where: eq(stocks.id, stock.id) })).toMatchObject({ quoteSymbol: null, quoteName: null });
    expect(await valuationsOf(stock.id)).toHaveLength(1);
  });

  it('actualiza acciones, fondos y cripto sin duplicar, y solo lo propio', async () => {
    const api = await setup('uno@example.com');
    const other = await setup('otro@example.com');
    const stock = await addStock(api.user.id, 'Apple', 'AAPL');
    const foreign = await addStock(other.user.id, 'Inditex', 'ITX.MC');
    const [fund] = await db.insert(funds).values({ userId: api.user.id, custodyBank: 'ING', fund: 'Fondo', quoteSymbol: 'FONDO.F' }).returning();
    await db.insert(fundPurchases).values({ fundId: fund.id, shareCount: '3', purchasePrice: '1', date: '2026-01-01' });
    const [crypto] = await db.insert(cryptos).values({ userId: api.user.id, exchange: 'X', crypto: 'BTC', quoteSymbol: 'BTC-EUR' }).returning();
    await db.insert(cryptoPurchases).values({ cryptoId: crypto.id, quantity: '0.5', purchasePrice: '1', date: '2026-01-01' });

    const first = await api.post('/quotes/refresh').expect(200);
    expect(first.body).toEqual({ updated: 3, upToDate: 0, failed: [] });
    const second = await api.post('/quotes/refresh').expect(200);
    expect(second.body).toEqual({ updated: 0, upToDate: 3, failed: [] });

    expect(await valuationsOf(stock.id)).toMatchObject([{ pricePerShare: '160.00000000', date: '2026-12-17', source: 'AUTO' }]);
    expect(await db.query.fundValuations.findMany({ where: eq(fundValuations.fundId, fund.id) })).toMatchObject([{ pricePerShare: '61.37790000', date: '2026-12-16' }]);
    expect(await db.query.cryptoValuations.findMany({ where: eq(cryptoValuations.cryptoId, crypto.id) })).toMatchObject([{ pricePerUnit: '42087.23000000' }]);
    expect(await valuationsOf(foreign.id)).toHaveLength(0);
  });

  it('no pisa una manual, omite lo ya vendido o sin vincular y sigue tras un fallo', async () => {
    const api = await setup('uno@example.com');
    const manual = await addStock(api.user.id, 'Inditex', 'ITX.MC');
    await db.insert(stockValuations).values({ stockId: manual.id, pricePerShare: '40', date: '2026-12-17' });
    const sold = await addStock(api.user.id, 'Vendida', 'ITX.MC');
    await db.insert(stockSales).values({ stockId: sold.id, shareCount: '10', salePrice: '2', date: '2026-02-01' });
    const unlinked = await addStock(api.user.id, 'Sin vincular', null);
    await addStock(api.user.id, 'Rota', 'NOPE');
    const good = await addStock(api.user.id, 'Apple', 'AAPL');

    const res = await api.post('/quotes/refresh').expect(200);

    expect(res.body).toEqual({ updated: 1, upToDate: 1, failed: [{ name: 'Rota', symbol: 'NOPE', error: 'Yahoo Finance no conoce ese valor.' }] });
    expect(await valuationsOf(manual.id)).toMatchObject([{ pricePerShare: '40.00000000', source: 'MANUAL' }]);
    expect(await valuationsOf(sold.id)).toHaveLength(0);
    expect(await valuationsOf(unlinked.id)).toHaveLength(0);
    expect(await valuationsOf(good.id)).toHaveLength(1);
  });

  it('limita «Actualizar ahora» a 3 veces cada 10 minutos', async () => {
    const api = await setup('uno@example.com');
    for (let i = 0; i < 3; i++) await api.post('/quotes/refresh').expect(200);
    await api.post('/quotes/refresh').expect(429);
  });

  it('la tarea diaria actualiza solo a los usuarios activos', async () => {
    const api = await setup('uno@example.com');
    const pending = await setup('dos@example.com');
    await db.update(users).set({ status: 'PENDING_VERIFICATION' }).where(eq(users.id, pending.user.id));
    const active = await addStock(api.user.id, 'Inditex', 'ITX.MC');
    const inactive = await addStock(pending.user.id, 'Inditex', 'ITX.MC');

    await app.get(QuotesScheduler).run();

    expect(await valuationsOf(active.id)).toHaveLength(1);
    expect(await valuationsOf(inactive.id)).toHaveLength(0);
  });
});
