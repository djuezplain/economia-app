import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { eq } from 'drizzle-orm';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module.js';
import { DB } from '../src/db/db.module.js';
import type { Database } from '../src/db/db.module.js';
import {
  auditLogs,
  bankAccountBalances,
  bankAccounts,
  categories,
  emailTokens,
  fundSales,
  funds,
  oauthAccounts,
  products,
  receiptDocuments,
  receiptLines,
  receiptTagLinks,
  receiptTags,
  receipts,
  recurringOccurrenceResolutions,
  recurringReconciliationDismissals,
  recurringRemindersSent,
  recurringTransactions,
  sessions,
  shoppingListItems,
  shoppingLists,
  stockDividends,
  stockPurchases,
  stockSales,
  stockValuations,
  stocks,
  supermarkets,
  transactions,
  users,
  warrantyRemindersSent,
} from '../src/db/schema/index.js';
import { ECONOMIC_DATA_TABLE_ORDER } from '../src/data-export/account-export.types.js';
import { AuthService } from '../src/auth/auth.service.js';

describe('Exportar y eliminar cuenta (e2e) — spec 001 H8', () => {
  let app: INestApplication<App>;
  let db: Database;
  let authService: AuthService;

  const PASSWORD = 'Contraseña-Segura-123';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    db = moduleFixture.get<Database>(DB);
    authService = moduleFixture.get<AuthService>(AuthService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await db.delete(auditLogs);
    await db.delete(sessions);
    await db.delete(emailTokens);
    await db.delete(oauthAccounts);
    await db.delete(users);
  });

  async function createActiveUser(email: string) {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash, name: 'Usuario de Prueba', status: 'ACTIVE' })
      .returning();
    return user;
  }

  async function login(email: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return res.body.accessToken as string;
  }

  describe('GET /users/me/export', () => {
    it('sin autenticar, responde 401', async () => {
      await request(app.getHttpServer()).get('/users/me/export').expect(401);
    });

    it('sin datos, devuelve el perfil con todas las tablas de economicData vacías (H8 criterio 1 / spec 032 H1)', async () => {
      const user = await createActiveUser('exportar-vacio@example.com');
      const accessToken = await login(user.email);

      const res = await request(app.getHttpServer())
        .get('/users/me/export')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body).toHaveProperty('exportedAt');
      expect(res.body.formatVersion).toBe(1);
      expect(res.body.profile).toMatchObject({ id: user.id, email: user.email, name: 'Usuario de Prueba' });
      expect(res.body.profile).not.toHaveProperty('passwordHash');
      expect(Object.keys(res.body.economicData).sort()).toEqual([...ECONOMIC_DATA_TABLE_ORDER].sort());
      for (const key of ECONOMIC_DATA_TABLE_ORDER) {
        expect(res.body.economicData[key]).toEqual([]);
      }
    });

    // spec 002, T2.2: desde que existen categorías/movimientos reales (grupo
    // 2), el export deja de ser un placeholder — se avisó de este cambio al
    // revisar spec.md de la 002, pero no quedó anotado en plan.md; corregido
    // aquí como hueco encontrado, no como cambio de alcance (ver tasks.md
    // de la spec 002, T2.2).
    it('con movimientos reales, el export los incluye completos (spec 002, T2.2)', async () => {
      const owner = await createActiveUser('exportar-datos-dueno@example.com');
      const other = await createActiveUser('exportar-datos-otro@example.com');
      const [category] = await db
        .insert(categories)
        .values({ userId: owner.id, type: 'INCOME', name: 'Nómina' })
        .returning();
      await db.insert(transactions).values([
        { userId: owner.id, type: 'INCOME', date: '2026-08-01', categoryId: category.id, concept: 'Nómina agosto', amount: '2000.00' },
        { userId: other.id, type: 'INCOME', date: '2026-08-01', categoryId: category.id, concept: 'No debería salir', amount: '999.00' },
      ]);
      const accessToken = await login(owner.email);

      const res = await request(app.getHttpServer())
        .get('/users/me/export')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body.economicData.categories).toHaveLength(1);
      expect(res.body.economicData.categories[0]).toMatchObject({ id: category.id, name: 'Nómina' });
      expect(res.body.economicData.transactions).toHaveLength(1);
      expect(res.body.economicData.transactions[0]).toMatchObject({ concept: 'Nómina agosto', amount: '2000.00' });
    });

    // Spec 032, H1 criterio 1: el export ya no se queda solo en
    // categorías/movimientos (spec 002) — cubre también patrimonio, con
    // todo su historial anidado (compras/ventas/valoraciones/dividendos de
    // una acción, más una cuenta bancaria con su historial de saldos), y
    // sigue aislado por usuario.
    it('con patrimonio, el export incluye cuentas bancarias, acciones y todos sus historiales (spec 032 H1)', async () => {
      const owner = await createActiveUser('exportar-patrimonio-dueno@example.com');
      const other = await createActiveUser('exportar-patrimonio-otro@example.com');

      const [account] = await db.insert(bankAccounts).values({ userId: owner.id, bank: 'Banco Ejemplo', accountNumber: 'ES00' }).returning();
      await db.insert(bankAccountBalances).values({ bankAccountId: account.id, euros: '1000.00', date: '2026-08-01' });

      const [stock] = await db.insert(stocks).values({ userId: owner.id, custodyBank: 'Broker', stock: 'ACME' }).returning();
      await db.insert(stockPurchases).values({ stockId: stock.id, shareCount: '10', purchasePrice: '5', date: '2026-01-01' });
      await db.insert(stockSales).values({ stockId: stock.id, shareCount: '2', salePrice: '6', date: '2026-02-01' });
      await db.insert(stockValuations).values({ stockId: stock.id, pricePerShare: '7', date: '2026-03-01' });
      await db.insert(stockDividends).values({ stockId: stock.id, netAmount: '10.00', date: '2026-04-01' });

      const [otherStock] = await db.insert(stocks).values({ userId: other.id, custodyBank: 'Broker', stock: 'No debería salir' }).returning();
      await db.insert(stockPurchases).values({ stockId: otherStock.id, shareCount: '1', purchasePrice: '1', date: '2026-01-01' });

      const accessToken = await login(owner.email);
      const res = await request(app.getHttpServer())
        .get('/users/me/export')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body.economicData.bankAccounts).toHaveLength(1);
      expect(res.body.economicData.bankAccountBalances).toMatchObject([{ bankAccountId: account.id, euros: '1000.00' }]);
      expect(res.body.economicData.stocks).toHaveLength(1);
      expect(res.body.economicData.stocks[0]).toMatchObject({ id: stock.id, stock: 'ACME' });
      expect(res.body.economicData.stockPurchases).toMatchObject([{ stockId: stock.id, shareCount: '10.00000000' }]);
      expect(res.body.economicData.stockSales).toMatchObject([{ stockId: stock.id, shareCount: '2.00000000' }]);
      expect(res.body.economicData.stockValuations).toMatchObject([{ stockId: stock.id, pricePerShare: '7.00000000' }]);
      expect(res.body.economicData.stockDividends).toMatchObject([{ stockId: stock.id, netAmount: '10.00' }]);
    });
    it('incluye las ventas de fondos, solo las propias (spec 050 H2)', async () => {
      const owner = await createActiveUser('exportar-ventas-fondos@example.com');
      const other = await createActiveUser('exportar-ventas-fondos-otro@example.com');
      const [fund] = await db.insert(funds).values({ userId: owner.id, custodyBank: 'Banco', fund: 'Indexado' }).returning();
      await db.insert(fundSales).values({ fundId: fund.id, shareCount: '3', salePrice: '12.5', date: '2026-05-01' });
      const [otherFund] = await db.insert(funds).values({ userId: other.id, custodyBank: 'Banco', fund: 'Ajeno' }).returning();
      await db.insert(fundSales).values({ fundId: otherFund.id, shareCount: '1', salePrice: '1', date: '2026-05-01' });

      const res = await request(app.getHttpServer())
        .get('/users/me/export')
        .set('Authorization', `Bearer ${await login(owner.email)}`)
        .expect(200);

      expect(res.body.economicData.fundSales).toMatchObject([{ fundId: fund.id, shareCount: '3.00000000', date: '2026-05-01' }]);
    });
  });

  describe('DELETE /users/me', () => {
    it('sin autenticar, responde 401', async () => {
      await request(app.getHttpServer()).delete('/users/me').send({ password: PASSWORD }).expect(401);
    });

    it('sin contraseña en el body (cuenta con contraseña), responde 400 y no borra nada', async () => {
      const user = await createActiveUser('eliminar-sin-clave@example.com');
      const accessToken = await login(user.email);

      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({})
        .expect(400);

      const [stillThere] = await db.select().from(users).where(eq(users.id, user.id));
      expect(stillThere).toBeDefined();
    });

    it('con la contraseña incorrecta, responde 401 y no borra nada', async () => {
      const user = await createActiveUser('eliminar-clave-incorrecta@example.com');
      const accessToken = await login(user.email);

      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: 'ClaveIncorrecta123' })
        .expect(401);

      const [stillThere] = await db.select().from(users).where(eq(users.id, user.id));
      expect(stillThere).toBeDefined();
    });

    it('con la contraseña correcta, borra la cuenta de inmediato y en cascada (H8 criterios 2 y 3)', async () => {
      const user = await createActiveUser('eliminar-correcto@example.com');
      const accessToken = await login(user.email);

      // Rastro que debe sobrevivir al borrado (auditLogs.userId → SET NULL, no se borra el log).
      const [log] = await db
        .insert(auditLogs)
        .values({ userId: user.id, action: 'test_seed' })
        .returning();

      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: PASSWORD })
        .expect(204);

      const [deletedUser] = await db.select().from(users).where(eq(users.id, user.id));
      expect(deletedUser).toBeUndefined();

      const remainingSessions = await db.select().from(sessions).where(eq(sessions.userId, user.id));
      expect(remainingSessions).toHaveLength(0);

      // El log de auditoría sobrevive, pero ya no apunta a ningún usuario.
      const [survivingLog] = await db.select().from(auditLogs).where(eq(auditLogs.id, log.id));
      expect(survivingLog).toBeDefined();
      expect(survivingLog.userId).toBeNull();

      // Tras el borrado, ni siquiera las credenciales correctas dan acceso (criterio 3).
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: user.email, password: PASSWORD })
        .expect(401);

      // El propio access token (todavía no caducado) tampoco sirve ya para nada:
      // AuthGuard vuelve a comprobar el usuario contra la BD en cada petición.
      await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
    });

    it('borra también todo lo de los recibos recurrentes de la spec 049 (H8, plan 049 §1)', async () => {
      const user = await createActiveUser('eliminar-recibos@example.com');
      const accessToken = await login(user.email);
      const [cat] = await db.insert(categories).values({ userId: user.id, type: 'EXPENSE', name: 'Suministros' }).returning();
      const [tpl] = await db
        .insert(recurringTransactions)
        .values({
          userId: user.id, type: 'EXPENSE', categoryId: cat.id, concept: 'Luz', amount: '50.00', frequency: 'MONTHLY',
          startDate: '2026-01-05', variableAmount: true, reminderEnabled: true,
        })
        .returning();
      const [reconciled, dismissed] = await db
        .insert(transactions)
        .values([
          { userId: user.id, type: 'EXPENSE', date: '2026-03-04', categoryId: cat.id, concept: 'IBERDROLA', amount: '61.30' },
          { userId: user.id, type: 'EXPENSE', date: '2026-04-06', categoryId: cat.id, concept: 'Otra cosa', amount: '58.00' },
        ])
        .returning();
      await db.insert(recurringOccurrenceResolutions).values({
        recurringId: tpl.id, occurrenceDate: '2026-03-05', status: 'RECONCILED', transactionId: reconciled.id, reconciledAutomatically: true,
      });
      await db.insert(recurringReconciliationDismissals).values({ recurringId: tpl.id, occurrenceDate: '2026-04-05', transactionId: dismissed.id });
      await db.insert(recurringRemindersSent).values({ recurringId: tpl.id, occurrenceDate: '2026-05-05' });

      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: PASSWORD })
        .expect(204);

      expect(await db.select().from(recurringTransactions).where(eq(recurringTransactions.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(recurringOccurrenceResolutions).where(eq(recurringOccurrenceResolutions.recurringId, tpl.id))).toHaveLength(0);
      expect(await db.select().from(recurringReconciliationDismissals).where(eq(recurringReconciliationDismissals.recurringId, tpl.id))).toHaveLength(0);
      expect(await db.select().from(recurringRemindersSent).where(eq(recurringRemindersSent.recurringId, tpl.id))).toHaveLength(0);
      expect(await db.select().from(transactions).where(eq(transactions.userId, user.id))).toHaveLength(0);
    });

    it('borra también tickets, documentos (incluidos los pendientes), enlaces y listas de la spec 048 (H1 criterio 7)', async () => {
      const user = await createActiveUser('eliminar-tickets@example.com');
      const other = await createActiveUser('otro-usuario-tickets@example.com');
      const accessToken = await login(user.email);
      const [cat] = await db.insert(categories).values({ userId: user.id, type: 'EXPENSE', name: 'Compra' }).returning();
      const [movement] = await db
        .insert(transactions)
        .values({ userId: user.id, type: 'EXPENSE', date: '2026-10-01', categoryId: cat.id, concept: 'MERCADONA', amount: '12.50' })
        .returning();
      const [shop] = await db.insert(supermarkets).values({ userId: user.id, name: 'Mercadona' }).returning();
      const [product] = await db.insert(products).values({ userId: user.id, name: 'Leche' }).returning();
      const [linked, lineless] = await db
        .insert(receipts)
        .values([
          { userId: user.id, supermarketId: shop.id, date: '2026-10-01', transactionId: movement.id },
          { userId: user.id, supermarketId: shop.id, date: '2026-10-02', printedTotal: '30.00' },
        ])
        .returning();
      await db.insert(receiptLines).values([
        { receiptId: linked.id, productId: product.id, description: 'LECHE', quantity: '1', unit: 'ud', pricePerUnit: '1.000', amount: '1.00' },
        { receiptId: linked.id, productId: null, description: 'BOLSA', quantity: '1', unit: 'ud', pricePerUnit: '0.150', amount: '0.15' },
      ]);
      const doc = { mimeType: 'image/jpeg', sizeBytes: 3, sha256: 'a'.repeat(64), originalFilename: 'ticket.jpg', content: Buffer.from([1, 2, 3]) };
      await db.insert(receiptDocuments).values([
        { ...doc, userId: user.id, receiptId: linked.id },
        { ...doc, userId: user.id, receiptId: null }, // pendiente (vista previa sin confirmar)
        { ...doc, userId: other.id, receiptId: null }, // de otra cuenta: no se toca
      ]);
      const [list] = await db.insert(shoppingLists).values({ userId: user.id, name: 'Semana' }).returning();
      await db.insert(shoppingListItems).values({ shoppingListId: list.id, productId: product.id });

      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: PASSWORD })
        .expect(204);

      expect(await db.select().from(receipts).where(eq(receipts.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(receiptLines).where(eq(receiptLines.receiptId, linked.id))).toHaveLength(0);
      expect(await db.select().from(receiptDocuments).where(eq(receiptDocuments.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(supermarkets).where(eq(supermarkets.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(products).where(eq(products.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(shoppingLists).where(eq(shoppingLists.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(shoppingListItems).where(eq(shoppingListItems.shoppingListId, list.id))).toHaveLength(0);
      expect(await db.select().from(transactions).where(eq(transactions.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(receipts).where(eq(receipts.id, lineless.id))).toHaveLength(0);
      expect(await db.select().from(receiptDocuments).where(eq(receiptDocuments.userId, other.id))).toHaveLength(1);
    });

    it('borra también las ventas de fondos (spec 050 H2)', async () => {
      const user = await createActiveUser('eliminar-ventas-fondos@example.com');
      const accessToken = await login(user.email);
      const [fund] = await db.insert(funds).values({ userId: user.id, custodyBank: 'Banco', fund: 'Indexado' }).returning();
      await db.insert(fundSales).values({ fundId: fund.id, shareCount: '1', salePrice: '10', date: '2026-05-01' });

      await request(app.getHttpServer()).delete('/users/me').set('Authorization', `Bearer ${accessToken}`).send({ password: PASSWORD }).expect(204);

      expect(await db.select().from(fundSales).where(eq(fundSales.fundId, fund.id))).toHaveLength(0);
    });

    it('borra también etiquetas, enlaces y avisos de garantía de la spec 051, sin tocar los de otra cuenta', async () => {
      const user = await createActiveUser('eliminar-gestor@example.com');
      const other = await createActiveUser('otro-gestor@example.com');
      const accessToken = await login(user.email);
      const [shop] = await db.insert(supermarkets).values({ userId: user.id, name: 'Media Markt' }).returning();
      const [receipt] = await db
        .insert(receipts)
        .values({ userId: user.id, supermarketId: shop.id, date: '2026-10-15', printedTotal: '549.00', note: 'Serie', warrantyUntil: '2026-11-01' })
        .returning();
      const [tag] = await db.insert(receiptTags).values({ userId: user.id, name: 'Garantía' }).returning();
      await db.insert(receiptTagLinks).values({ receiptId: receipt.id, tagId: tag.id });
      await db.insert(warrantyRemindersSent).values({ receiptId: receipt.id, warrantyUntil: '2026-11-01' });
      await db.insert(receiptTags).values({ userId: other.id, name: 'Garantía' });

      await request(app.getHttpServer()).delete('/users/me').set('Authorization', `Bearer ${accessToken}`).send({ password: PASSWORD }).expect(204);

      expect(await db.select().from(receiptTags).where(eq(receiptTags.userId, user.id))).toHaveLength(0);
      expect(await db.select().from(receiptTagLinks).where(eq(receiptTagLinks.tagId, tag.id))).toHaveLength(0);
      expect(await db.select().from(warrantyRemindersSent).where(eq(warrantyRemindersSent.receiptId, receipt.id))).toHaveLength(0);
      expect(await db.select().from(receipts).where(eq(receipts.id, receipt.id))).toHaveLength(0);
      expect(await db.select().from(receiptTags).where(eq(receiptTags.userId, other.id))).toHaveLength(1);
    });

    it('en una cuenta sin contraseña (solo Google), exige y valida el email de confirmación en su lugar', async () => {
      const { accessToken, user } = await authService.loginWithGoogleProfile(
        { googleId: 'google-sub-eliminar-1', email: 'solo-google-eliminar@example.com', name: 'Usuario de Google' },
        {},
      );

      // El perfil expone hasPassword: false — es lo que le dice al frontend
      // qué formulario de confirmación mostrar (H8).
      const profileRes = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(profileRes.body.hasPassword).toBe(false);

      // Sin confirmEmail → 400.
      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({})
        .expect(400);

      // Con un email que no coincide → 401, no borra.
      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ confirmEmail: 'otro@example.com' })
        .expect(401);
      const [stillThere] = await db.select().from(users).where(eq(users.id, user.id));
      expect(stillThere).toBeDefined();

      // Con el email correcto → 204, sí borra.
      await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ confirmEmail: user.email })
        .expect(204);
      const [deletedUser] = await db.select().from(users).where(eq(users.id, user.id));
      expect(deletedUser).toBeUndefined();
    });
  });
});
