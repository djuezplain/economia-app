import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, INestApplication, NotFoundException } from '@nestjs/common';
import type { App } from 'supertest/types';
import { eq } from 'drizzle-orm';
import { AppModule } from '../src/app.module.js';
import { DB } from '../src/db/db.module.js';
import type { Database } from '../src/db/db.module.js';
import { apiKeys, users } from '../src/db/schema/index.js';
import { ApiKeysService } from '../src/api-keys/api-keys.service.js';
import { hashApiKey } from '../src/api-keys/api-key.util.js';

/** Spec 053, T3: el servicio de claves de acceso. */
describe('ApiKeysService (e2e) — spec 053 T3', () => {
  let app: INestApplication<App>;
  let db: Database;
  let service: ApiKeysService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    db = moduleFixture.get<Database>(DB);
    service = moduleFixture.get(ApiKeysService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await db.delete(apiKeys);
    await db.delete(users);
  });

  async function createUser(email: string) {
    const [user] = await db.insert(users).values({ email, passwordHash: 'x', name: 'Usuario', status: 'ACTIVE' }).returning();
    return user;
  }

  it('crea la clave, la devuelve completa una vez y guarda solo su huella', async () => {
    const user = await createUser('ana@example.com');

    const created = await service.create(user.id, '  Claude Desktop ', 90);

    expect(created.key).toMatch(/^eco_[A-Za-z0-9_-]{43}$/);
    expect(created).toMatchObject({ name: 'Claude Desktop', last4: created.key.slice(-4), status: 'active', lastUsedAt: null });
    const days = (created.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThanOrEqual(90);

    const [row] = await db.select().from(apiKeys);
    expect(row.keyHash).toBe(hashApiKey(created.key));
    expect(JSON.stringify(row)).not.toContain(created.key);
  });

  it('la lista no incluye la clave ni la huella y marca el estado', async () => {
    const user = await createUser('estados@example.com');
    const active = await service.create(user.id, 'Activa', 30);
    const expired = await service.create(user.id, 'Caducada', 30);
    const revoked = await service.create(user.id, 'Revocada', 30);
    await db.update(apiKeys).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(apiKeys.id, expired.id));
    await service.revoke(user.id, revoked.id);

    const list = await service.list(user.id);

    expect(list.map((k) => [k.name, k.status])).toEqual([['Revocada', 'revoked'], ['Caducada', 'expired'], ['Activa', 'active']]);
    expect(list.find((k) => k.id === active.id)).not.toHaveProperty('key');
    expect(JSON.stringify(list)).not.toContain('keyHash');
    expect(JSON.stringify(list)).not.toContain(active.key);
  });

  it('el tope de 5 cuenta solo las activas: revocadas y caducadas no cuentan', async () => {
    const user = await createUser('tope@example.com');
    const keys = [];
    for (let i = 0; i < 5; i++) keys.push(await service.create(user.id, `Clave ${i}`, 30));

    await expect(service.create(user.id, 'Sexta', 30)).rejects.toBeInstanceOf(ConflictException);

    await service.revoke(user.id, keys[0].id);
    await db.update(apiKeys).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(apiKeys.id, keys[1].id));
    await service.create(user.id, 'Séptima', 30);
    await service.create(user.id, 'Octava', 30);
    await expect(service.create(user.id, 'Novena', 30)).rejects.toBeInstanceOf(ConflictException);
  });

  it('creaciones simultáneas no se saltan el tope', async () => {
    const user = await createUser('carrera@example.com');

    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => service.create(user.id, `Clave ${i}`, 30)));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
    expect(await db.select().from(apiKeys)).toHaveLength(5);
  });

  it('el tope es por usuario', async () => {
    const a = await createUser('a@example.com');
    const b = await createUser('b@example.com');
    for (let i = 0; i < 5; i++) await service.create(a.id, `A${i}`, 30);

    await expect(service.create(b.id, 'B0', 30)).resolves.toMatchObject({ name: 'B0' });
  });

  it('aislamiento: un usuario no ve ni revoca las claves de otro', async () => {
    const owner = await createUser('propietario@example.com');
    const intruder = await createUser('intruso@example.com');
    const key = await service.create(owner.id, 'Mía', 30);

    expect(await service.list(intruder.id)).toEqual([]);
    await expect(service.revoke(intruder.id, key.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.revoke(owner.id, '00000000-0000-0000-0000-000000000000')).rejects.toBeInstanceOf(NotFoundException);
    expect((await service.list(owner.id))[0].status).toBe('active');
  });

  it('revocar dos veces conserva la primera fecha de revocación', async () => {
    const user = await createUser('doble@example.com');
    const key = await service.create(user.id, 'Doble', 30);

    await service.revoke(user.id, key.id);
    const [first] = await db.select().from(apiKeys);
    await service.revoke(user.id, key.id);
    const [second] = await db.select().from(apiKeys);

    expect(first.revokedAt).not.toBeNull();
    expect(second.revokedAt).toEqual(first.revokedAt);
  });
});
