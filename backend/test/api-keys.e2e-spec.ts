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
import { apiKeys, auditLogs, users } from '../src/db/schema/index.js';

/** Spec 053, T4: `/users/me/api-keys`. */
describe('Claves de acceso (e2e) — spec 053 T4', () => {
  let app: INestApplication<App>;
  let db: Database;
  const PASSWORD = 'Contraseña-Segura-123';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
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
    await db.delete(apiKeys);
    await db.delete(auditLogs);
    await db.delete(users);
  });

  async function createUser(email: string, status: 'ACTIVE' | 'PENDING_VERIFICATION' = 'ACTIVE') {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db.insert(users).values({ email, passwordHash, name: 'Usuario', status }).returning();
    return user;
  }

  async function login(email: string) {
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD }).expect(200);
    return `Bearer ${res.body.accessToken as string}`;
  }

  const http = () => request(app.getHttpServer());

  describe('autenticación', () => {
    it('sin sesión responde 401 en las tres rutas', async () => {
      await http().get('/users/me/api-keys').expect(401);
      await http().post('/users/me/api-keys').send({ name: 'x', expiresInDays: 30 }).expect(401);
      await http().delete('/users/me/api-keys/00000000-0000-0000-0000-000000000000').expect(401);
    });

    it('con la cuenta sin verificar responde 403', async () => {
      const user = await createUser('pendiente@example.com', 'PENDING_VERIFICATION');
      await http().get('/users/me/api-keys').set('Authorization', await login(user.email)).expect(403);
    });
  });

  describe('POST', () => {
    it('crea la clave: 201, clave completa una vez, sin caché y con auditoría', async () => {
      const user = await createUser('ana@example.com');
      const auth = await login(user.email);

      const res = await http().post('/users/me/api-keys').set('Authorization', auth).send({ name: ' Claude Desktop ', expiresInDays: 90 }).expect(201);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.key).toMatch(/^eco_[A-Za-z0-9_-]{43}$/);
      expect(res.body).toMatchObject({ name: 'Claude Desktop', status: 'active', last4: res.body.key.slice(-4) });

      const rows = await db.select().from(auditLogs).where(eq(auditLogs.action, 'api_key_created'));
      expect(rows).toHaveLength(1);
      expect(rows[0].userId).toBe(user.id);
      expect(JSON.stringify(await db.select().from(auditLogs))).not.toContain(res.body.key);
      expect(JSON.stringify(await db.select().from(apiKeys))).not.toContain(res.body.key);
    });

    it('valida nombre y caducidad, y rechaza campos extra', async () => {
      const user = await createUser('valida@example.com');
      const auth = await login(user.email);
      const post = (body: object) => http().post('/users/me/api-keys').set('Authorization', auth).send(body);

      await post({ expiresInDays: 30 }).expect(400);
      await post({ name: '', expiresInDays: 30 }).expect(400);
      await post({ name: '   ', expiresInDays: 30 }).expect(400);
      await post({ name: 'a'.repeat(61), expiresInDays: 30 }).expect(400);
      await post({ name: 'Bien', expiresInDays: 7 }).expect(400);
      await post({ name: 'Bien', expiresInDays: '30' }).expect(400);
      await post({ name: 'Bien' }).expect(400);
      await post({ name: 'Bien', expiresInDays: 30, userId: 'otro' }).expect(400);
      await post({ name: 'a'.repeat(60), expiresInDays: 365 }).expect(201);
    });

    it('al llegar a 5 activas, la sexta da 409', async () => {
      const user = await createUser('tope@example.com');
      const auth = await login(user.email);
      const post = () => http().post('/users/me/api-keys').set('Authorization', auth).send({ name: 'Clave', expiresInDays: 30 });

      for (let i = 0; i < 5; i++) await post().expect(201);
      await post().expect(409);
      expect(await db.select().from(apiKeys)).toHaveLength(5);
    });
  });

  describe('GET', () => {
    it('lista solo las propias, sin clave ni huella, con su estado', async () => {
      const owner = await createUser('propietario@example.com');
      const other = await createUser('otro@example.com');
      const ownerAuth = await login(owner.email);
      const created = await http().post('/users/me/api-keys').set('Authorization', ownerAuth).send({ name: 'Mía', expiresInDays: 30 }).expect(201);
      await http().post('/users/me/api-keys').set('Authorization', await login(other.email)).send({ name: 'Ajena', expiresInDays: 30 }).expect(201);

      const res = await http().get('/users/me/api-keys').set('Authorization', ownerAuth).expect(200);

      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({ id: created.body.id, name: 'Mía', status: 'active' });
      expect(res.body[0]).not.toHaveProperty('key');
      expect(JSON.stringify(res.body)).not.toContain('keyHash');
      expect(JSON.stringify(res.body)).not.toContain(created.body.key);
    });
  });

  describe('DELETE', () => {
    it('revoca la clave: 204, estado revocada y auditoría', async () => {
      const user = await createUser('revoca@example.com');
      const auth = await login(user.email);
      const created = await http().post('/users/me/api-keys').set('Authorization', auth).send({ name: 'Mía', expiresInDays: 30 }).expect(201);

      await http().delete(`/users/me/api-keys/${created.body.id}`).set('Authorization', auth).expect(204);
      await http().delete(`/users/me/api-keys/${created.body.id}`).set('Authorization', auth).expect(204);

      const list = await http().get('/users/me/api-keys').set('Authorization', auth).expect(200);
      expect(list.body[0].status).toBe('revoked');
      expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'api_key_revoked'))).toHaveLength(2);
    });

    it('no se puede revocar la clave de otro usuario: 404 y sigue activa', async () => {
      const owner = await createUser('duena@example.com');
      const intruder = await createUser('intruso@example.com');
      const ownerAuth = await login(owner.email);
      const created = await http().post('/users/me/api-keys').set('Authorization', ownerAuth).send({ name: 'Mía', expiresInDays: 30 }).expect(201);

      await http().delete(`/users/me/api-keys/${created.body.id}`).set('Authorization', await login(intruder.email)).expect(404);

      const list = await http().get('/users/me/api-keys').set('Authorization', ownerAuth).expect(200);
      expect(list.body[0].status).toBe('active');
      expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'api_key_revoked'))).toHaveLength(0);
    });

    it('un id que no es uuid da 400 y uno inexistente 404', async () => {
      const user = await createUser('ids@example.com');
      const auth = await login(user.email);
      await http().delete('/users/me/api-keys/no-es-uuid').set('Authorization', auth).expect(400);
      await http().delete('/users/me/api-keys/00000000-0000-0000-0000-000000000000').set('Authorization', auth).expect(404);
    });
  });
});
