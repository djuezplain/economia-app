import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { and, eq, isNull } from 'drizzle-orm';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import { generate } from 'otplib';
import { AppModule } from '../src/app.module.js';
import { DB } from '../src/db/db.module.js';
import type { Database } from '../src/db/db.module.js';
import { auditLogs, emailTokens, mfaChallenges, mfaRecoveryCodes, sessions, users } from '../src/db/schema/index.js';
import { AuthService } from '../src/auth/auth.service.js';
import type { MfaRequired } from '../src/auth/auth.service.js';
import { MfaService } from '../src/auth/mfa/mfa.service.js';
import { MailService } from '../src/mail/mail.service.js';
import type { MailMessage } from '../src/mail/mail.service.js';
import { hashOpaqueToken } from '../src/common/tokens.util.js';

/** Spec 055: verificación en dos pasos. */
describe('Verificación en dos pasos (e2e) — spec 055', () => {
  let app: INestApplication<App>;
  let db: Database;
  let sent: MailMessage[];
  const PASSWORD = 'Contraseña-Segura-123';
  const RESET_TOKEN = 'a'.repeat(64);
  let ip = 0;

  beforeAll(async () => {
    const mail = { send: async (m: MailMessage) => void sent.push(m) };
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();
    app = moduleFixture.createNestApplication({});
    // Cada petición de login usa su propia IP para no chocar con el límite por IP:
    // aquí se prueba el bloqueo por cuenta.
    (app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }).set('trust proxy', true);
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    // Escuchando de una vez: con peticiones simultáneas, supertest abriría un puerto por cada una.
    await app.listen(0);
    db = moduleFixture.get<Database>(DB);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    sent = [];
    await db.delete(auditLogs);
    await db.delete(users);
  });

  const server = () => app.getHttpServer();
  const post = (path: string, body: object, token?: string) => {
    ip += 1;
    const req = request(server()).post(path).set('X-Forwarded-For', `10.0.${ip >> 8}.${ip & 255}`).send(body);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  /** `offset` en intervalos de 30 s: cada código solo sirve una vez. */
  const totp = (secret: string, offset = 0) => generate({ secret, epoch: Math.floor(Date.now() / 1000) + offset * 30 });

  async function createUser(email = 'dos-pasos@example.com') {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const [user] = await db.insert(users).values({ email, passwordHash, name: 'Dos Pasos', status: 'ACTIVE' }).returning();
    return user;
  }

  const login = (email: string) => post('/auth/login', { email, password: PASSWORD }).expect(200);
  const userRow = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0];
  const activeSessions = (id: string) =>
    db.select().from(sessions).where(and(eq(sessions.userId, id), isNull(sessions.revokedAt)));

  /** Crea una cuenta y le activa el 2FA por la API. Usa el intervalo anterior, así quedan el actual y el siguiente. */
  async function enrolled(email = 'dos-pasos@example.com') {
    const user = await createUser(email);
    const token = (await login(email)).body.accessToken as string;
    const setup = await post('/users/me/2fa/setup', { password: PASSWORD }, token).expect(200);
    const secret = setup.body.secret as string;
    const enable = await post('/users/me/2fa/enable', { code: await totp(secret, -1) }, token).expect(200);
    return { user, token, secret, codes: enable.body.recoveryCodes as string[] };
  }

  const challenge = async (email: string) => (await login(email)).body.mfaToken as string;

  describe('activar (H1, H2)', () => {
    it('devuelve QR y clave, guarda el secreto cifrado y no exige nada hasta confirmar', async () => {
      const user = await createUser();
      const token = (await login(user.email)).body.accessToken as string;

      const setup = await post('/users/me/2fa/setup', { password: PASSWORD }, token).expect(200);
      expect(setup.body.qrCode).toMatch(/^data:image\/png;base64,/);
      expect(setup.headers['cache-control']).toBe('no-store');
      expect((await userRow(user.id)).totpSecret).not.toContain(setup.body.secret);

      await post('/users/me/2fa/enable', { code: '000000' }, token).expect(400);
      expect((await login(user.email)).body.accessToken).toEqual(expect.any(String));
    });

    it('con contraseña incorrecta responde 400 (no 401)', async () => {
      const user = await createUser();
      const token = (await login(user.email)).body.accessToken as string;
      await post('/users/me/2fa/setup', { password: 'otra-cosa-123' }, token).expect(400);
    });

    it('al activar entrega 10 códigos, cierra las sesiones, avisa y audita', async () => {
      const { user, token, codes } = await enrolled();

      expect(codes).toHaveLength(10);
      expect(await activeSessions(user.id)).toHaveLength(0);
      expect(sent.map((m) => m.subject)).toContain('Verificación en dos pasos activada');
      const rows = await db.select().from(mfaRecoveryCodes);
      expect(rows.map((r) => r.codeHash)).not.toContain(codes[0]);

      const status = await request(server()).get('/users/me/2fa').set('Authorization', `Bearer ${token}`).expect(200);
      expect(status.body).toEqual({ enabled: true, recoveryCodesLeft: 10 });
      const audit = await db.select().from(auditLogs);
      expect(audit.map((a) => a.action)).toContain('mfa_enabled');
    });

    it('en cuentas solo de Google exige un inicio de sesión reciente; un token refrescado no vale', async () => {
      const auth = app.get(AuthService, { strict: false });
      const result = await auth.loginWithGoogleProfile({ googleId: 'g-1', email: 'g@example.com', name: 'G' }, {});
      if (result.mfaRequired) throw new Error('No debería pedir código.');

      const cookie = `refresh_token=${result.refreshToken}`;
      const refreshed = await request(server()).post('/auth/refresh').set('Cookie', cookie).expect(200);
      await post('/users/me/2fa/setup', {}, refreshed.body.accessToken).expect(400);
      await post('/users/me/2fa/setup', {}, result.accessToken).expect(200);
    });
  });

  describe('login (H3-H5)', () => {
    it('sin código no hay sesión ni cookie, y el mfaToken no sirve como access token', async () => {
      const { user } = await enrolled();

      const res = await login(user.email);
      expect(res.body).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await activeSessions(user.id)).toHaveLength(0);
      await request(server()).get('/users/me').set('Authorization', `Bearer ${res.body.mfaToken}`).expect(401);
    });

    it('con el código correcto crea la sesión, y ni el reto ni el código sirven otra vez', async () => {
      const { user, secret } = await enrolled();
      const mfaToken = await challenge(user.email);
      const code = await totp(secret);

      const res = await post('/auth/2fa/verify', { mfaToken, code }).expect(200);
      expect(res.body.user).toMatchObject({ id: user.id });
      expect(res.headers['set-cookie']).toBeDefined();
      expect(await activeSessions(user.id)).toHaveLength(1);

      await post('/auth/2fa/verify', { mfaToken, code: await totp(secret, 1) }).expect(401);
      await post('/auth/2fa/verify', { mfaToken: await challenge(user.email), code }).expect(401);
    });

    it('dos peticiones simultáneas con el mismo código solo aceptan una', async () => {
      const { user, secret } = await enrolled();
      const [a, b] = [await challenge(user.email), await challenge(user.email)];
      const code = await totp(secret);

      const results = await Promise.all([a, b].map((mfaToken) => post('/auth/2fa/verify', { mfaToken, code })));
      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    });

    it('un reto caducado se rechaza', async () => {
      const { user, secret } = await enrolled();
      const mfaToken = await challenge(user.email);
      await db
        .update(mfaChallenges)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(mfaChallenges.tokenHash, hashOpaqueToken(mfaToken)));
      await post('/auth/2fa/verify', { mfaToken, code: await totp(secret) }).expect(401);
    });

    it('un código de recuperación vale una sola vez', async () => {
      const { user, codes } = await enrolled();

      await post('/auth/2fa/verify', { mfaToken: await challenge(user.email), code: codes[0].toLowerCase() }).expect(200);
      await post('/auth/2fa/verify', { mfaToken: await challenge(user.email), code: codes[0] }).expect(401);
      const audit = await db.select().from(auditLogs);
      expect(audit.map((a) => a.action)).toContain('mfa_recovery_used');
    });

    it('el quinto fallo bloquea, aunque se vuelva a meter la contraseña', async () => {
      const { user, secret } = await enrolled();

      for (let i = 0; i < 5; i++) {
        await post('/auth/2fa/verify', { mfaToken: await challenge(user.email), code: '000000' }).expect(401);
      }
      await post('/auth/2fa/verify', { mfaToken: await challenge(user.email), code: await totp(secret) }).expect(429);
    });

    it('una ráfaga simultánea no prueba más de 5 códigos', async () => {
      const { user } = await enrolled();
      const mfaToken = await challenge(user.email);

      const results = await Promise.all(
        Array.from({ length: 12 }, () => post('/auth/2fa/verify', { mfaToken, code: '000000' })),
      );
      expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
      expect((await userRow(user.id)).mfaLockedUntil).not.toBeNull();
    });

    it('con Google también se pide el código', async () => {
      const { user } = await enrolled();
      const auth = app.get(AuthService, { strict: false });

      const result = (await auth.loginWithGoogleProfile(
        { googleId: 'g-2', email: user.email, name: 'G' },
        {},
      )) as MfaRequired;
      expect(result).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
      expect(await activeSessions(user.id)).toHaveLength(0);
    });
  });

  describe('contraseña', () => {
    it('restablecerla anula los retos, y no desactiva el 2FA ni quita su bloqueo', async () => {
      const { user, secret } = await enrolled();
      const mfaToken = await challenge(user.email);
      const lockedUntil = new Date(Date.now() + 60_000);
      await db.update(users).set({ mfaLockedUntil: lockedUntil }).where(eq(users.id, user.id));
      await db.insert(emailTokens).values({
        userId: user.id,
        tokenHash: hashOpaqueToken(RESET_TOKEN),
        type: 'RESET_PASSWORD',
        expiresAt: new Date(Date.now() + 60_000),
      });

      await post('/auth/reset-password', { token: RESET_TOKEN, password: 'Otra-Contraseña-456' }).expect(200);

      await post('/auth/2fa/verify', { mfaToken, code: await totp(secret) }).expect(401);
      const row = await userRow(user.id);
      expect(row.totpEnabledAt).not.toBeNull();
      expect(row.mfaLockedUntil).toEqual(lockedUntil);
    });

    it('cambiarla anula los retos pendientes', async () => {
      const { user, token } = await enrolled();
      await challenge(user.email);

      await post(
        '/users/me/change-password',
        { currentPassword: PASSWORD, newPassword: 'Otra-Contraseña-456' },
        token,
      ).expect(200);
      expect(await db.select().from(mfaChallenges)).toHaveLength(0);
    });
  });

  describe('desactivar y regenerar (H6)', () => {
    it('regenerar anula los códigos anteriores', async () => {
      const { user, token, secret, codes } = await enrolled();

      const res = await post('/users/me/2fa/recovery-codes', { password: PASSWORD, code: await totp(secret) }, token).expect(200);
      expect(res.body.recoveryCodes).toHaveLength(10);
      await post('/auth/2fa/verify', { mfaToken: await challenge(user.email), code: codes[0] }).expect(401);
    });

    it('desactivar pide contraseña y código, y deja el login como antes', async () => {
      const { user, token, codes } = await enrolled();

      await post('/users/me/2fa/disable', { password: PASSWORD, code: '000000' }, token).expect(400);
      await post('/users/me/2fa/disable', { code: codes[0] }, token).expect(400);
      await post('/users/me/2fa/disable', { password: PASSWORD, code: codes[1] }, token).expect(204);

      expect((await login(user.email)).body.accessToken).toEqual(expect.any(String));
      expect(await db.select().from(mfaRecoveryCodes)).toHaveLength(0);
      expect((await userRow(user.id)).totpSecret).toBeNull();
    });

    it('lo que hace un usuario no afecta a otro', async () => {
      const a = await enrolled('a@example.com');
      const b = await enrolled('b@example.com');

      await post('/users/me/2fa/disable', { password: PASSWORD, code: b.codes[0] }, a.token).expect(400);
      await post('/users/me/2fa/disable', { password: PASSWORD, code: a.codes[0] }, a.token).expect(204);
      expect((await userRow(b.user.id)).totpEnabledAt).not.toBeNull();
    });
  });

  describe('claves de acceso y exportación', () => {
    it('crear una clave pide código; las rutas de 2FA no admiten claves y la exportación no lleva secretos', async () => {
      const { token, secret } = await enrolled();
      const body = { name: 'Claude', expiresInDays: 30 };

      await post('/users/me/api-keys', body, token).expect(400);
      const created = await post('/users/me/api-keys', { ...body, code: await totp(secret) }, token).expect(201);
      const key = created.body.key as string;

      await request(server()).get('/users/me/2fa').set('Authorization', `Bearer ${key}`).expect(403);
      const exported = await request(server()).get('/users/me/export').set('Authorization', `Bearer ${token}`).expect(200);
      expect(JSON.stringify(exported.body)).not.toMatch(/totp|mfa/i);
    });
  });

  it('una clave creada antes de activar sigue funcionando', async () => {
    const user = await createUser();
    const token = (await login(user.email)).body.accessToken as string;
    const created = await post('/users/me/api-keys', { name: 'Previa', expiresInDays: 30 }, token).expect(201);
    const setup = await post('/users/me/2fa/setup', { password: PASSWORD }, token).expect(200);
    await post('/users/me/2fa/enable', { code: await totp(setup.body.secret) }, token).expect(200);

    await request(server()).get('/categories').set('Authorization', `Bearer ${created.body.key}`).expect(200);
  });

  describe('recuperación por el administrador (H7)', () => {
    it('desactiva, quita el bloqueo y avisa; un email inexistente da error claro', async () => {
      const { user } = await enrolled();
      await db.update(users).set({ mfaLockedUntil: new Date(Date.now() + 60_000) }).where(eq(users.id, user.id));
      const mfa = app.get(MfaService, { strict: false });

      await mfa.adminDisable(user.email);

      const row = await userRow(user.id);
      expect(row.totpEnabledAt).toBeNull();
      expect(row.mfaLockedUntil).toBeNull();
      expect(sent.map((m) => m.subject)).toContain('Verificación en dos pasos desactivada');
      await expect(mfa.adminDisable('nadie@example.com')).rejects.toThrow('No existe');
    });
  });
});
