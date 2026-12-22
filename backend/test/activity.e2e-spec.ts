import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { asc, eq, sql } from 'drizzle-orm';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import { Workbook } from 'exceljs';
import { AppModule } from '../src/app.module.js';
import { DB } from '../src/db/db.module.js';
import type { Database } from '../src/db/db.module.js';
import { auditLogs, categories, googleDriveConnections, transactions, users } from '../src/db/schema/index.js';
import { AuditLogService } from '../src/audit/audit-log.service.js';
import { encryptSecret } from '../src/common/secret-encryption.util.js';
import { GoogleDriveConfiguredGuard } from '../src/google-drive/google-drive-configured.guard.js';
import { GoogleDriveService } from '../src/google-drive/google-drive.service.js';
import { GoogleSheetsService } from '../src/import/google-sheets.service.js';
import type { ParsedWorkbook } from '../src/import/import.parsing.js';

/** Spec 056: actividad de la cuenta. */
describe('Actividad de la cuenta (e2e) — spec 056', () => {
  let app: INestApplication<App>;
  let db: Database;
  let workbook: ParsedWorkbook;
  const PASSWORD = 'Contraseña-Segura-123';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GoogleSheetsService)
      .useValue({
        isConfigured: () => true,
        serviceAccountEmail: () => 'x@example.com',
        extractSpreadsheetId: (input: string) => input,
        fetchWorkbook: async () => workbook,
      })
      .overrideGuard(GoogleDriveConfiguredGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    db = moduleFixture.get<Database>(DB);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    workbook = { incomeRows: [], expenseRows: [] };
    await db.delete(auditLogs);
    await db.delete(transactions);
    await db.delete(categories);
    await db.delete(users);
  });

  async function signIn(email: string) {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db.insert(users).values({ email, passwordHash, name: 'Usuario', status: 'ACTIVE' }).returning();
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD }).expect(200);
    await db.delete(auditLogs).where(eq(auditLogs.userId, user.id));
    return { id: user.id, bearer: `Bearer ${res.body.accessToken as string}` };
  }

  const http = () => request(app.getHttpServer());

  async function actions(userId: string) {
    const rows = await db.select().from(auditLogs).where(eq(auditLogs.userId, userId)).orderBy(asc(auditLogs.createdAt));
    return rows.map((r) => r.action);
  }

  describe('GET /users/me/activity', () => {
    it('sin autenticar, 401', async () => {
      await http().get('/users/me/activity').expect(401);
    });

    it('devuelve solo los eventos propios, con la forma acordada', async () => {
      const ana = await signIn('ana@example.com');
      const eva = await signIn('eva@example.com');
      await db.insert(auditLogs).values([
        { userId: ana.id, action: 'login_success', ipAddress: '10.0.0.1' },
        { userId: eva.id, action: 'login_failed' },
      ]);

      const res = await http().get('/users/me/activity').set('Authorization', ana.bearer).expect(200);

      expect(res.body.hasMore).toBe(false);
      expect(res.body.events).toEqual([
        { id: expect.any(String), action: 'login_success', ipAddress: '10.0.0.1', createdAt: expect.any(String) },
      ]);
    });

    it('pagina de 50 en 50 sin perder ni repetir eventos con la misma marca de tiempo', async () => {
      const ana = await signIn('ana@example.com');
      // Una sola sentencia: las 120 filas comparten `now()`.
      await db.execute(sql`insert into audit_logs (user_id, action) select ${ana.id}, 'login_success' from generate_series(1, 120)`);

      const seen: string[] = [];
      let before = '';
      for (const expected of [50, 50, 20]) {
        const res = await http().get(`/users/me/activity${before}`).set('Authorization', ana.bearer).expect(200);
        const events = res.body.events as { id: string }[];
        expect(events).toHaveLength(expected);
        expect(res.body.hasMore).toBe(expected === 50);
        seen.push(...events.map((e) => e.id));
        before = `?before=${events.at(-1)!.id}`;
      }
      expect(new Set(seen).size).toBe(120);
    });

    it('rechaza (400) un cursor ajeno o mal formado', async () => {
      const ana = await signIn('ana@example.com');
      const eva = await signIn('eva@example.com');
      const [other] = await db.insert(auditLogs).values({ userId: eva.id, action: 'login_success' }).returning();

      await http().get(`/users/me/activity?before=${other.id}`).set('Authorization', ana.bearer).expect(400);
      await http().get('/users/me/activity?before=nada').set('Authorization', ana.bearer).expect(400);
    });

    it('una clave de acceso no puede consultarla', async () => {
      const ana = await signIn('ana@example.com');
      const res = await http()
        .post('/users/me/api-keys')
        .set('Authorization', ana.bearer)
        .send({ name: 'Clave', expiresInDays: 30 })
        .expect(201);

      await http().get('/users/me/activity').set('Authorization', `Bearer ${res.body.key as string}`).expect(403);
    });
  });

  describe('salida de datos', () => {
    it('registra la descarga y la copia completa', async () => {
      const ana = await signIn('ana@example.com');

      await http().get('/users/me/export').set('Authorization', ana.bearer).expect(200);
      await http().get('/users/me/export/archive').set('Authorization', ana.bearer).expect(200);

      expect(await actions(ana.id)).toEqual(['data_exported', 'data_exported']);
    });

    it('registra guardar y desactivar la exportación programada, pero no un guardado rechazado', async () => {
      const ana = await signIn('ana@example.com');
      const config = { enabled: false, frequency: 'DAILY', timeOfDay: '08:00', destination: 'LOCAL' };

      await http().put('/scheduled-exports').set('Authorization', ana.bearer).send({ ...config, frequency: 'WEEKLY' }).expect(400);
      await http().put('/scheduled-exports').set('Authorization', ana.bearer).send(config).expect(200);
      await http().delete('/scheduled-exports').set('Authorization', ana.bearer).expect(204);

      expect(await actions(ana.id)).toEqual(['scheduled_export_changed', 'scheduled_export_disabled']);
    });

    it('registra la exportación a Drive solo si sube el fichero, y la desconexión', async () => {
      const ana = await signIn('ana@example.com');
      const drive = app.get(GoogleDriveService);
      await http().post('/drive/export').set('Authorization', ana.bearer).expect(404);
      await db.insert(googleDriveConnections).values({ userId: ana.id, refreshTokenEncrypted: encryptSecret('token') });
      // Solo se sustituye lo que habla con Google.
      const internals = drive as unknown as Record<'buildOAuthClient' | 'ensureFolder' | 'uploadResumable', (...args: unknown[]) => unknown>;
      vi.spyOn(internals, 'buildOAuthClient').mockReturnValue({ setCredentials: () => {} });
      vi.spyOn(internals, 'ensureFolder').mockResolvedValue('carpeta');
      vi.spyOn(internals, 'uploadResumable').mockResolvedValue({ fileId: 'f', webViewLink: 'l' });

      await http().post('/drive/export').set('Authorization', ana.bearer).expect(201);
      await http().delete('/drive/connection').set('Authorization', ana.bearer).expect(204);

      expect(await actions(ana.id)).toEqual(['drive_exported', 'drive_disconnected']);
    });
  });

  describe('entrada de datos', () => {
    it('registra la restauración de una copia, no un fichero inválido', async () => {
      const ana = await signIn('ana@example.com');
      const exported = await http().get('/users/me/export').set('Authorization', ana.bearer).expect(200);
      await db.delete(auditLogs);

      await http().post('/data-import/confirm').set('Authorization', ana.bearer).attach('file', Buffer.from('no'), 'export.json').expect(400);
      await http()
        .post('/data-import/confirm')
        .set('Authorization', ana.bearer)
        .attach('file', Buffer.from(JSON.stringify(exported.body)), 'export.json')
        .expect(201);

      expect(await actions(ana.id)).toEqual(['data_restored']);
    });

    it('registra la importación de Excel y la de acciones', async () => {
      const ana = await signIn('ana@example.com');
      const excel = new Workbook();
      excel.addWorksheet('Ingresos');
      excel.addWorksheet('Gastos');
      const csv = [
        '"Resumen de posiciones"', '"","Nombre","Símbolo","Precio actual"', '"","Repsol","REP","29,120"', '""',
        '"Posiciones abiertas"', '"","Nombre","Símbolo","Fecha apertura","Cantidad","Precio entrada"',
        '"","Repsol","REP","09/04/2025","260.00000000","9,607"', '""',
        '"Posiciones cerradas"', '"","Nombre","Símbolo","F. apertura","Cantidad","Precio entrada","Fecha cierre","Precio cierre"', '""',
      ].join('\n');

      await http()
        .post('/import/excel/confirm')
        .set('Authorization', ana.bearer)
        .attach('file', Buffer.from(await excel.xlsx.writeBuffer()), 'movimientos.xlsx')
        .expect(201);
      await http().post('/stock-import/confirm').set('Authorization', ana.bearer).attach('file', Buffer.from(csv), 'acciones.csv').expect(201);

      expect(await actions(ana.id)).toEqual(['data_imported', 'data_imported']);
    });

    it('registra Google Sheets solo cuando cambia algo', async () => {
      const ana = await signIn('ana@example.com');
      await http().put('/import/google-sheet/config').set('Authorization', ana.bearer).send({ spreadsheetId: 'hoja' }).expect(200);

      await http().post('/import/google-sheet/run').set('Authorization', ana.bearer).expect(201);
      expect(await actions(ana.id)).toEqual([]);

      workbook = { incomeRows: [{ rowNumber: 2, fecha: '2026-01-15', tipo: 'Nómina', concepto: 'Enero', valor: '2000' }], expenseRows: [] };
      await http().post('/import/google-sheet/run').set('Authorization', ana.bearer).expect(201);
      await http().post('/import/google-sheet/run').set('Authorization', ana.bearer).expect(201);

      expect(await actions(ana.id)).toEqual(['data_imported']);
    });
  });

  it('la conservación borra lo anterior a 12 meses, con y sin usuario', async () => {
    const ana = await signIn('ana@example.com');
    const old = new Date();
    old.setUTCMonth(old.getUTCMonth() - 13);
    await db.insert(auditLogs).values([
      { userId: ana.id, action: 'login_success', createdAt: old },
      { userId: null, action: 'login_failed', createdAt: old },
      { userId: ana.id, action: 'data_exported' },
    ]);

    await app.get(AuditLogService).purgeExpired();

    expect((await db.select().from(auditLogs)).map((r) => r.action)).toEqual(['data_exported']);
  });
});
