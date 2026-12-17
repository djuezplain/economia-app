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
import { apiKeys, users } from '../src/db/schema/index.js';

const PASSWORD = 'Contraseña-Segura-123';
const HASH = 'a'.repeat(63) + 'b';

/** Spec 053, T2: la tabla `api_keys`. */
describe('api_keys (e2e) — spec 053 T2', () => {
  let app: INestApplication<App>;
  let db: Database;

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
    await db.delete(users);
  });

  async function createUser(email: string) {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db.insert(users).values({ email, passwordHash, name: 'Usuario', status: 'ACTIVE' }).returning();
    return user;
  }

  const expires = () => new Date(Date.now() + 30 * 24 * 3600 * 1000);

  it('borrar la cuenta borra sus claves y no las de otros', async () => {
    const owner = await createUser('propietario@example.com');
    const other = await createUser('otro@example.com');
    await db.insert(apiKeys).values([
      { userId: owner.id, name: 'Claude Desktop', keyHash: HASH, last4: 'abcd', expiresAt: expires() },
      { userId: other.id, name: 'Otra', keyHash: 'c'.repeat(64), last4: 'wxyz', expiresAt: expires() },
    ]);

    await db.delete(users).where(eq(users.id, owner.id));

    const left = await db.select().from(apiKeys);
    expect(left.map((k) => k.name)).toEqual(['Otra']);
  });

  it('la huella es única', async () => {
    const owner = await createUser('unica@example.com');
    const row = { userId: owner.id, name: 'A', keyHash: HASH, last4: 'abcd', expiresAt: expires() };
    await db.insert(apiKeys).values(row);
    await expect(db.insert(apiKeys).values({ ...row, name: 'B' })).rejects.toThrow();
  });

  it('no forma parte de la copia de seguridad', async () => {
    const owner = await createUser('copia@example.com');
    await db.insert(apiKeys).values({ userId: owner.id, name: 'Secreta', keyHash: HASH, last4: 'abcd', expiresAt: expires() });
    const login = await request(app.getHttpServer()).post('/auth/login').send({ email: owner.email, password: PASSWORD }).expect(200);

    const res = await request(app.getHttpServer())
      .get('/users/me/export')
      .set('Authorization', `Bearer ${login.body.accessToken as string}`)
      .expect(200);

    const text = JSON.stringify(res.body);
    expect(text).not.toContain(HASH);
    expect(text).not.toContain('Secreta');
    expect(Object.keys(res.body)).not.toContain('apiKeys');
  });
});
