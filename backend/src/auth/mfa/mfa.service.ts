import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, count, eq, isNull, lt, or, sql } from 'drizzle-orm';
import * as argon2 from 'argon2';
import QRCode from 'qrcode';
import { DB } from '../../db/db.module.js';
import type { Database } from '../../db/db.module.js';
import { mfaChallenges, mfaRecoveryCodes, users } from '../../db/schema/index.js';
import { AuditLogService } from '../../audit/audit-log.service.js';
import { MailService } from '../../mail/mail.service.js';
import { mfaChangedEmail } from '../../mail/templates.js';
import { decryptSecret, encryptSecret, hasEncryptionKey } from '../../common/secret-encryption.util.js';
import { generateOpaqueToken, hashOpaqueToken } from '../../common/tokens.util.js';
import { SessionsService } from '../sessions.service.js';
import type { DeviceInfo, IssuedTokens } from '../sessions.service.js';
import { generateRecoveryCodes, generateSecret, hashRecoveryCode, normalizeCode, otpauthUri, verifyTotp } from './totp.util.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const LOCK_THRESHOLD = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
/** Cuentas sin contraseña: cuánto vale un inicio de sesión como confirmación de identidad. */
export const RECENT_LOGIN_SECONDS = 10 * 60;

const WRONG_CODE_MESSAGE = 'El código no es correcto.';
const EXPIRED_CHALLENGE_MESSAGE = 'El inicio de sesión ha caducado. Vuelve a empezar.';

type UserRow = typeof users.$inferSelect;

/** Lo que aporta el usuario autenticado para confirmar que es quien dice ser. */
export interface Identity {
  password?: string;
  /** `auth_time` del access token (segundos), solo tras un inicio de sesión real. */
  authTime?: number;
}

/**
 * Spec 055 (plan.md §3-§5): toda la verificación en dos pasos. Los códigos o
 * contraseñas incorrectos devuelven 400 en las rutas autenticadas, no 401: el
 * cliente web reintenta tras un 401 y contaría el fallo dos veces.
 */
@Injectable()
export class MfaService {
  private readonly logger = new Logger(MfaService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly sessions: SessionsService,
    private readonly mail: MailService,
    private readonly audit: AuditLogService,
  ) {}

  async status(userId: string): Promise<{ enabled: boolean; recoveryCodesLeft: number }> {
    const user = await this.findUser(userId);
    const [{ left }] = await this.db
      .select({ left: count() })
      .from(mfaRecoveryCodes)
      .where(and(eq(mfaRecoveryCodes.userId, userId), isNull(mfaRecoveryCodes.usedAt)));
    return { enabled: user.totpEnabledAt !== null, recoveryCodesLeft: left };
  }

  /** H1: guarda un secreto pendiente. No se exige hasta que `enable` confirme un código. */
  async setup(userId: string, identity: Identity): Promise<{ secret: string; qrCode: string }> {
    if (!hasEncryptionKey('TOTP_ENCRYPTION_KEY')) {
      throw new ServiceUnavailableException('La verificación en dos pasos no está configurada en este servidor.');
    }
    const user = await this.findUser(userId);
    if (user.totpEnabledAt) {
      throw new ConflictException('La verificación en dos pasos ya está activada.');
    }
    await this.confirmIdentity(user, identity);

    const secret = generateSecret();
    await this.db
      .update(users)
      .set({ totpSecret: encryptSecret(secret, 'TOTP_ENCRYPTION_KEY'), totpLastStep: null, updatedAt: new Date() })
      .where(and(eq(users.id, userId), isNull(users.totpEnabledAt)));
    return { secret, qrCode: await QRCode.toDataURL(otpauthUri(user.email, secret)) };
  }

  async enable(userId: string, code: string, ipAddress?: string): Promise<{ recoveryCodes: string[] }> {
    const user = await this.findUser(userId);
    if (user.totpEnabledAt || !user.totpSecret) {
      throw new ConflictException('No hay ninguna activación pendiente.');
    }
    await this.requireValidCode(user, code, ipAddress);

    const recoveryCodes = await this.db.transaction(async (tx) => {
      const enabled = await tx
        .update(users)
        .set({ totpEnabledAt: new Date(), updatedAt: new Date() })
        .where(and(eq(users.id, userId), isNull(users.totpEnabledAt)))
        .returning({ id: users.id });
      if (enabled.length === 0) throw new ConflictException('La verificación en dos pasos ya está activada.');
      const codes = generateRecoveryCodes();
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
      await tx.insert(mfaRecoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
      return codes;
    });

    await this.afterChange(user, true, ipAddress);
    return { recoveryCodes };
  }

  async regenerateRecoveryCodes(
    userId: string,
    identity: Identity,
    code: string,
    ipAddress?: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const user = await this.findEnabledUser(userId);
    await this.confirmIdentity(user, identity);
    await this.requireValidCode(user, code, ipAddress);

    const recoveryCodes = generateRecoveryCodes();
    await this.db.transaction(async (tx) => {
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
      await tx.insert(mfaRecoveryCodes).values(recoveryCodes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
    });
    return { recoveryCodes };
  }

  async disable(userId: string, identity: Identity, code: string, ipAddress?: string): Promise<void> {
    const user = await this.findEnabledUser(userId);
    await this.confirmIdentity(user, identity);
    await this.requireValidCode(user, code, ipAddress);
    await this.remove(user, ipAddress);
  }

  /** H7: recuperación por quien administra el servidor (`scripts/disable-2fa.ts`). */
  async adminDisable(email: string): Promise<void> {
    const user = await this.db.query.users.findFirst({ where: eq(users.email, email) });
    if (!user) throw new Error(`No existe ninguna cuenta con el email ${email}.`);
    if (!user.totpEnabledAt) throw new Error(`La cuenta ${email} no tiene activada la verificación en dos pasos.`);
    await this.remove(user);
  }

  /** Spec 055: con 2FA activado, crear una clave de acceso pide un código. */
  async requireCodeIfEnabled(userId: string, code: string | undefined, ipAddress?: string): Promise<void> {
    const user = await this.findUser(userId);
    if (!user.totpEnabledAt) return;
    if (!code) throw new BadRequestException('Introduce un código de tu app de autenticación.');
    await this.requireValidCode(user, code, ipAddress);
  }

  async createChallenge(userId: string): Promise<string> {
    const { plaintext, hash } = generateOpaqueToken();
    await this.db
      .insert(mfaChallenges)
      .values({ userId, tokenHash: hash, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) });
    return plaintext;
  }

  /** Un cambio o reset de contraseña anula los logins a medias. */
  async invalidateChallenges(userId: string): Promise<void> {
    await this.db.delete(mfaChallenges).where(eq(mfaChallenges.userId, userId));
  }

  /** Segundo paso del login (H3-H5): aquí, y solo aquí, nace la sesión. */
  async completeChallenge(
    mfaToken: string,
    code: string,
    device: DeviceInfo,
  ): Promise<IssuedTokens & { user: { id: string; email: string; name: string; status: string } }> {
    const challenge = await this.db.query.mfaChallenges.findFirst({
      where: eq(mfaChallenges.tokenHash, hashOpaqueToken(mfaToken)),
    });
    if (!challenge || challenge.usedAt || challenge.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException(EXPIRED_CHALLENGE_MESSAGE);
    }
    const user = await this.findUser(challenge.userId);
    if (!user.totpEnabledAt) throw new UnauthorizedException(EXPIRED_CHALLENGE_MESSAGE);

    if (!(await this.checkCode(user, code, device.ipAddress))) {
      throw new UnauthorizedException(WRONG_CODE_MESSAGE);
    }

    const consumed = await this.db
      .update(mfaChallenges)
      .set({ usedAt: new Date() })
      .where(and(eq(mfaChallenges.id, challenge.id), isNull(mfaChallenges.usedAt)))
      .returning({ id: mfaChallenges.id });
    if (consumed.length === 0) throw new UnauthorizedException(EXPIRED_CHALLENGE_MESSAGE);

    await this.audit.record('login_success', { userId: user.id, ipAddress: device.ipAddress });
    const tokens = await this.sessions.issueForUser(user.id, device, true);
    return { ...tokens, user: { id: user.id, email: user.email, name: user.name, status: user.status } };
  }

  private async requireValidCode(user: UserRow, code: string, ipAddress?: string): Promise<void> {
    if (!(await this.checkCode(user, code, ipAddress))) {
      throw new BadRequestException(WRONG_CODE_MESSAGE);
    }
  }

  /** Comprueba y consume un código TOTP o de recuperación. */
  private async checkCode(user: UserRow, code: string, ipAddress?: string): Promise<boolean> {
    const normalized = normalizeCode(code);
    const valid = await this.attempt(user.id, async () => {
      if (/^\d{6}$/.test(normalized)) return this.consumeTotp(user, normalized);
      // Los códigos de recuperación solo existen con el 2FA activado.
      const used = await this.db
        .update(mfaRecoveryCodes)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(mfaRecoveryCodes.userId, user.id),
            eq(mfaRecoveryCodes.codeHash, hashRecoveryCode(normalized)),
            isNull(mfaRecoveryCodes.usedAt),
          ),
        )
        .returning({ id: mfaRecoveryCodes.id });
      if (used.length > 0) await this.audit.record('mfa_recovery_used', { userId: user.id, ipAddress });
      return used.length > 0;
    });

    if (valid) {
      await this.db.update(users).set({ mfaFailedCount: 0, mfaLockedUntil: null }).where(eq(users.id, user.id));
    } else {
      await this.audit.record('mfa_failed', { userId: user.id, ipAddress });
    }
    return valid;
  }

  private async consumeTotp(user: UserRow, code: string): Promise<boolean> {
    if (!user.totpSecret) return false;
    const secret = decryptSecret(user.totpSecret, 'TOTP_ENCRYPTION_KEY');
    const step = await verifyTotp(secret, code, user.totpLastStep);
    if (step === null) return false;
    // Atómico: de dos peticiones con el mismo código solo una actualiza la fila.
    const updated = await this.db
      .update(users)
      .set({ totpLastStep: step })
      .where(and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))))
      .returning({ id: users.id });
    return updated.length > 0;
  }

  /**
   * Cuenta el intento ANTES de comprobarlo, de forma atómica: así una ráfaga de
   * peticiones simultáneas tampoco prueba más de 5 códigos. Un acierto devuelve
   * su intento; solo un código correcto pone el contador a cero (`checkCode`),
   * nunca una contraseña correcta.
   */
  private async attempt(userId: string, check: () => Promise<boolean>): Promise<boolean> {
    const [row] = await this.db
      .update(users)
      .set({ mfaFailedCount: sql`${users.mfaFailedCount} + 1` })
      .where(and(eq(users.id, userId), or(isNull(users.mfaLockedUntil), lt(users.mfaLockedUntil, new Date()))))
      .returning({ attempts: users.mfaFailedCount });
    if (!row) throw this.locked();
    if (row.attempts > LOCK_THRESHOLD) {
      await this.lock(userId);
      throw this.locked();
    }

    const valid = await check();
    if (valid) {
      await this.db
        .update(users)
        .set({ mfaFailedCount: sql`greatest(${users.mfaFailedCount} - 1, 0)` })
        .where(eq(users.id, userId));
    } else if (row.attempts >= LOCK_THRESHOLD) {
      await this.lock(userId);
    }
    return valid;
  }

  private async lock(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({ mfaFailedCount: 0, mfaLockedUntil: new Date(Date.now() + LOCK_DURATION_MS) })
      .where(eq(users.id, userId));
  }

  private locked(): HttpException {
    return new HttpException(
      'Demasiados intentos fallidos. La verificación está bloqueada 15 minutos.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async confirmIdentity(user: UserRow, identity: Identity): Promise<void> {
    if (!user.passwordHash) {
      const age = Math.floor(Date.now() / 1000) - (identity.authTime ?? 0);
      if (age > RECENT_LOGIN_SECONDS) {
        throw new BadRequestException('Para confirmar que eres tú, cierra sesión y vuelve a entrar con Google.');
      }
      return;
    }
    const { password } = identity;
    if (!password) throw new BadRequestException('Introduce tu contraseña para confirmar.');
    const hash = user.passwordHash;
    if (!(await this.attempt(user.id, () => argon2.verify(hash, password)))) {
      throw new BadRequestException('La contraseña no es correcta.');
    }
  }

  private async remove(user: UserRow, ipAddress?: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          totpSecret: null,
          totpEnabledAt: null,
          totpLastStep: null,
          mfaFailedCount: 0,
          mfaLockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, user.id));
      await tx.delete(mfaChallenges).where(eq(mfaChallenges.userId, user.id));
    });
    await this.afterChange(user, false, ipAddress);
  }

  private async afterChange(user: UserRow, enabled: boolean, ipAddress?: string): Promise<void> {
    await this.sessions.revokeAllForUser(user.id, 'MFA_CHANGED');
    await this.audit.record(enabled ? 'mfa_enabled' : 'mfa_disabled', { userId: user.id, ipAddress });
    // El cambio ya está hecho: un fallo del correo no puede tumbar la respuesta
    // que lleva los códigos de recuperación.
    try {
      await this.mail.send(mfaChangedEmail({ to: user.email, name: user.name, enabled }));
    } catch (err) {
      this.logger.error('No se ha podido enviar el aviso de cambio de la verificación en dos pasos.', err as Error);
    }
  }

  private async findEnabledUser(userId: string): Promise<UserRow> {
    const user = await this.findUser(userId);
    if (!user.totpEnabledAt) throw new ConflictException('La verificación en dos pasos no está activada.');
    return user;
  }

  private async findUser(userId: string): Promise<UserRow> {
    const user = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user) throw new UnauthorizedException('El usuario ya no existe.');
    return user;
  }
}
