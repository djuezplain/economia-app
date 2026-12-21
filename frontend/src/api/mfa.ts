import { api } from './client';

/** Spec 055: gestión de la verificación en dos pasos (`/users/me/2fa`). */
export interface MfaStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

export interface MfaSetup {
  secret: string;
  qrCode: string;
}

export interface RecoveryCodes {
  recoveryCodes: string[];
}

export function getMfaStatus(): Promise<MfaStatus> {
  return api.get<MfaStatus>('/users/me/2fa');
}

export function setupMfa(password?: string): Promise<MfaSetup> {
  return api.post<MfaSetup>('/users/me/2fa/setup', password ? { password } : {});
}

export function enableMfa(code: string): Promise<RecoveryCodes> {
  return api.post<RecoveryCodes>('/users/me/2fa/enable', { code });
}

export function regenerateRecoveryCodes(code: string, password?: string): Promise<RecoveryCodes> {
  return api.post<RecoveryCodes>('/users/me/2fa/recovery-codes', { code, ...(password ? { password } : {}) });
}

export function disableMfa(code: string, password?: string): Promise<void> {
  return api.post<void>('/users/me/2fa/disable', { code, ...(password ? { password } : {}) });
}
