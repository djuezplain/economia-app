import { randomBytes } from 'node:crypto';
import { generateURI, verify } from 'otplib';
import { hashOpaqueToken } from '../../common/tokens.util.js';

export { generateSecret } from 'otplib';

/**
 * Spec 055: TOTP con los valores que entiende Google Authenticator (SHA-1,
 * 6 dígitos, 30 s) y ±1 intervalo de tolerancia para el reloj del móvil.
 */
const TOLERANCE_SECONDS = 30;
const RECOVERY_CODE_COUNT = 10;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function otpauthUri(email: string, secret: string): string {
  return generateURI({ issuer: 'Economía', label: email, secret });
}

/** Devuelve el intervalo aceptado, o `null`. Los intervalos `<= lastStep` ya se usaron. */
export async function verifyTotp(
  secret: string,
  code: string,
  lastStep: number | null,
  epoch = Math.floor(Date.now() / 1000),
): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  try {
    const result = await verify({
      secret,
      token: code,
      epoch,
      epochTolerance: TOLERANCE_SECONDS,
      ...(lastStep === null ? {} : { afterTimeStep: lastStep }),
    });
    return result.valid && 'timeStep' in result ? result.timeStep : null;
  } catch {
    // otplib lanza si `lastStep` queda por delante de la ventana (reloj atrasado).
    return null;
  }
}

/** Quita espacios y guiones: se aceptan `123 456` y `abcde-fghij`. */
export function normalizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

export function hashRecoveryCode(code: string): string {
  return hashOpaqueToken(normalizeCode(code));
}

/** 10 códigos de 10 caracteres base32 (50 bits), en el formato `ABCDE-FGHIJ`. */
export function generateRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const chars = [...randomBytes(10)].map((byte) => BASE32[byte % 32]).join('');
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}
