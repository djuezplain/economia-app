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
import { ApiKeysService } from '../src/api-keys/api-keys.service.js';
import { generateApiKey } from '../src/api-keys/api-key.util.js';
import { ApiKeyRateLimiter } from '../src/api-keys/api-key-rate-limiter.js';
import { API_KEY_READABLE_PREFIXES } from '../src/auth/guards/api-key-routes.js';

/** Spec 053, T5: autenticación con clave de acceso en `AuthGuard`. */
describe('Autenticación por clave (e2e) — spec 053 T5', () => {
  let app: INestApplication<App>;
  let db: Database;
  let service: ApiKeysService;
  let limiter: ApiKeyRateLimiter;
  const PASSWORD = 'Contraseña-Segura-123';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    // Escuchando en un puerto fijo durante todo el fichero: con cientos de
    // peticiones seguidas, supertest abriría un puerto efímero por petición y
    // una conexión reutilizada (keep-alive) podía acabar en el servidor de otro
    // fichero de test (404, 405 o 200 donde tocaba 429).
    await app.listen(0);
    db = moduleFixture.get<Database>(DB);
    service = moduleFixture.get(ApiKeysService);
    limiter = app.get(ApiKeyRateLimiter);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    limiter.resetForTests();
    await db.delete(apiKeys);
    await db.delete(auditLogs);
    await db.delete(users);
  });

  async function createUser(email: string, status: 'ACTIVE' | 'PENDING_VERIFICATION' | 'DISABLED' = 'ACTIVE') {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db.insert(users).values({ email, passwordHash, name: 'Usuario', status }).returning();
    return user;
  }

  async function keyFor(userId: string) {
    return service.create(userId, 'Claude', 30);
  }

  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${key}`);

  describe('claves válidas', () => {
    it('una clave activa consulta una ruta permitida', async () => {
      const user = await createUser('ana@example.com');
      const { key } = await keyFor(user.id);
      await get('/categories', key).expect(200);
    });

    it('solo ve los datos de su propietario', async () => {
      const owner = await createUser('propietario@example.com');
      const other = await createUser('otro@example.com');
      const { key } = await keyFor(owner.id);
      const { categories } = await import('../src/db/schema/index.js');
      await db.insert(categories).values([
        { userId: owner.id, name: 'Mía', type: 'EXPENSE' },
        { userId: other.id, name: 'Ajena', type: 'EXPENSE' },
      ]);

      const res = await get('/categories', key).expect(200);

      expect(res.body.map((c: { name: string }) => c.name)).toEqual(['Mía']);
    });
  });

  describe('lista de rutas de consulta (T6)', () => {
    // Estos prefijos no tienen un `GET` en la propia raíz o piden parámetros.
    const needsParams = new Set(['dashboard', 'goals-progress']);

    it('cada controlador de la lista se puede leer con una clave y no se puede escribir', async () => {
      const user = await createUser('lista@example.com');
      const { key } = await keyFor(user.id);
      const auth = `Bearer ${key}`;

      for (const prefix of API_KEY_READABLE_PREFIXES) {
        limiter.resetForTests(); // 29 prefijos x 3 peticiones superan el límite por minuto
        if (!needsParams.has(prefix)) await get(`/${prefix}`, key).expect(200);
        // 403 si la ruta existe (el guard la cierra) o 404 si el controlador no la tiene: nunca pasa.
        const post = await request(app.getHttpServer()).post(`/${prefix}`).set('Authorization', auth).send({});
        const del = await request(app.getHttpServer()).delete(`/${prefix}/00000000-0000-0000-0000-000000000000`).set('Authorization', auth);
        expect([403, 404], `POST /${prefix}`).toContain(post.status);
        expect([403, 404], `DELETE /${prefix}/:id`).toContain(del.status);
        if (prefix !== 'dashboard' && prefix !== 'goals-progress') expect(post.status, `POST /${prefix}`).toBe(403);
      }
    });

    it('los resúmenes responden con una clave', async () => {
      const user = await createUser('resumenes@example.com');
      const { key } = await keyFor(user.id);
      await get('/dashboard/month?month=2026-12', key).expect(200);
      await get('/goals-progress/month?month=2026-12', key).expect(200);
    });
  });

  describe('claves rechazadas (401)', () => {
    it('una clave desconocida', async () => {
      await get('/categories', generateApiKey().plaintext).expect(401);
    });

    it('revocada', async () => {
      const user = await createUser('revocada@example.com');
      const { key, id } = await keyFor(user.id);
      await service.revoke(user.id, id);
      await get('/categories', key).expect(401);
    });

    it('caducada', async () => {
      const user = await createUser('caducada@example.com');
      const { key, id } = await keyFor(user.id);
      await db.update(apiKeys).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(apiKeys.id, id));
      await get('/categories', key).expect(401);
    });

    it('con el mismo mensaje para todas, sin revelar el motivo', async () => {
      const user = await createUser('mensaje@example.com');
      const { key, id } = await keyFor(user.id);
      await service.revoke(user.id, id);
      const revoked = await get('/categories', key).expect(401);
      const unknown = await get('/categories', generateApiKey().plaintext).expect(401);
      expect(revoked.body.message).toBe(unknown.body.message);
    });

    it('una clave inválida da 401 también en rutas no permitidas (no revela qué rutas existen)', async () => {
      await get('/users/me', generateApiKey().plaintext).expect(401);
    });
  });

  describe('cuenta del propietario', () => {
    it('una cuenta deshabilitada deja de funcionar al instante', async () => {
      const user = await createUser('deshabilitada@example.com');
      const { key } = await keyFor(user.id);
      await get('/categories', key).expect(200);

      await db.update(users).set({ status: 'DISABLED' }).where(eq(users.id, user.id));

      await get('/categories', key).expect(403);
    });

    it('una cuenta sin verificar tampoco accede', async () => {
      const user = await createUser('pendiente@example.com', 'PENDING_VERIFICATION');
      const { key } = await keyFor(user.id);
      await get('/categories', key).expect(403);
    });
  });

  describe('solo lectura sobre rutas permitidas (403)', () => {
    it('no puede escribir', async () => {
      const user = await createUser('escribe@example.com');
      const { key } = await keyFor(user.id);
      const auth = `Bearer ${key}`;
      const http = () => request(app.getHttpServer());

      await http().post('/categories').set('Authorization', auth).send({ name: 'Nueva', type: 'EXPENSE' }).expect(403);
      await http().patch('/categories/00000000-0000-0000-0000-000000000000').set('Authorization', auth).send({ name: 'x' }).expect(403);
      await http().delete('/categories/00000000-0000-0000-0000-000000000000').set('Authorization', auth).expect(403);
      await http().head('/categories').set('Authorization', auth).expect(403);
    });

    it('no puede entrar en la cuenta ni gestionar claves', async () => {
      const user = await createUser('cuenta@example.com');
      const { key, id } = await keyFor(user.id);
      const auth = `Bearer ${key}`;
      const http = () => request(app.getHttpServer());

      await get('/users/me', key).expect(403);
      await get('/users/me/api-keys', key).expect(403);
      await get('/users/me/export', key).expect(403);
      await get('/users/me/sessions', key).expect(403);
      await http().post('/users/me/api-keys').set('Authorization', auth).send({ name: 'Otra', expiresInDays: 30 }).expect(403);
      await http().delete(`/users/me/api-keys/${id}`).set('Authorization', auth).expect(403);
      expect((await service.list(user.id))[0].status).toBe('active');
    });

    it('las mayúsculas no abren rutas cerradas', async () => {
      const user = await createUser('mayus@example.com');
      const { key } = await keyFor(user.id);
      await get('/USERS/ME', key).expect(403);
      await get('/Categories', key).expect(200);
    });
  });

  describe('último uso y auditoría', () => {
    it('el primer uso fija last_used_at y queda en auditoría una sola vez', async () => {
      const user = await createUser('uso@example.com');
      const { key, id } = await keyFor(user.id);

      await get('/categories', key).expect(200);
      await get('/categories', key).expect(200);

      const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
      expect(row.lastUsedAt).not.toBeNull();
      const events = await db.select().from(auditLogs).where(eq(auditLogs.action, 'api_key_first_used'));
      expect(events).toHaveLength(1);
      expect(events[0].userId).toBe(user.id);
      expect(JSON.stringify(await db.select().from(auditLogs))).not.toContain(key);
    });

    it('last_used_at se refresca como mucho una vez por minuto', async () => {
      const user = await createUser('minuto@example.com');
      const { key, id } = await keyFor(user.id);
      await get('/categories', key).expect(200);
      const [first] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));

      await get('/categories', key).expect(200);
      const [again] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
      expect(again.lastUsedAt).toEqual(first.lastUsedAt);

      const old = new Date(Date.now() - 2 * 60_000);
      await db.update(apiKeys).set({ lastUsedAt: old }).where(eq(apiKeys.id, id));
      await get('/categories', key).expect(200);
      const [later] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
      expect(later.lastUsedAt!.getTime()).toBeGreaterThan(old.getTime() + 60_000);
      expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'api_key_first_used'))).toHaveLength(1);
    });

    it('un intento rechazado no cuenta como uso', async () => {
      const user = await createUser('rechazo@example.com');
      const { key, id } = await keyFor(user.id);
      await get('/users/me', key).expect(403);
      const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, id));
      expect(row.lastUsedAt).toBeNull();
    });
  });

  describe('límite de peticiones (T7)', () => {
    it('la petición 61 en un minuto da 429 con Retry-After', async () => {
      const user = await createUser('limite@example.com');
      const { key } = await keyFor(user.id);

      for (let i = 0; i < 60; i++) await get('/categories', key).expect(200);
      const blocked = await get('/categories', key).expect(429);

      expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
      expect(blocked.body.message).toContain('Demasiadas peticiones');
    });

    it('el límite es por clave: otra clave, aunque sea del mismo usuario, sigue funcionando', async () => {
      const user = await createUser('dos@example.com');
      const first = await keyFor(user.id);
      const second = await keyFor(user.id);
      for (let i = 0; i < 60; i++) await get('/categories', first.key).expect(200);
      await get('/categories', first.key).expect(429);

      await get('/categories', second.key).expect(200);
    });

    it('también cuentan las peticiones rechazadas con 403, para no poder sondear rutas sin límite', async () => {
      const user = await createUser('sondeo@example.com');
      const { key } = await keyFor(user.id);
      for (let i = 0; i < 60; i++) await get('/users/me', key).expect(403);
      await get('/categories', key).expect(429);
    });

    it('una clave inválida no gasta cuota de ninguna clave válida', async () => {
      const user = await createUser('invalida@example.com');
      const { key } = await keyFor(user.id);
      for (let i = 0; i < 70; i++) await get('/categories', generateApiKey().plaintext).expect(401);
      await get('/categories', key).expect(200);
    });

    it('la sesión normal (JWT) no tiene este límite', async () => {
      const user = await createUser('jwtlibre@example.com');
      const login = await request(app.getHttpServer()).post('/auth/login').send({ email: user.email, password: PASSWORD }).expect(200);
      const auth = `Bearer ${login.body.accessToken as string}`;
      for (let i = 0; i < 65; i++) await request(app.getHttpServer()).get('/categories').set('Authorization', auth).expect(200);
    });
  });

  describe('sesión normal', () => {
    it('el JWT sigue funcionando igual en cuenta y claves', async () => {
      const user = await createUser('jwt@example.com');
      const login = await request(app.getHttpServer()).post('/auth/login').send({ email: user.email, password: PASSWORD }).expect(200);
      const auth = `Bearer ${login.body.accessToken as string}`;

      await request(app.getHttpServer()).get('/users/me').set('Authorization', auth).expect(200);
      await request(app.getHttpServer()).get('/users/me/api-keys').set('Authorization', auth).expect(200);
      await request(app.getHttpServer()).post('/categories').set('Authorization', auth).send({ name: 'Con JWT', type: 'EXPENSE' }).expect(201);
    });
  });
});
