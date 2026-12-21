import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { ApiError } from '../api/client';
import { disableMfa, enableMfa, getMfaStatus, regenerateRecoveryCodes, setupMfa } from '../api/mfa';
import type { MfaSetup, MfaStatus } from '../api/mfa';

type Action = 'activate' | 'regenerate' | 'disable';

const ACTION_LABEL: Record<Action, string> = {
  activate: 'Continuar',
  regenerate: 'Generar códigos nuevos',
  disable: 'Desactivar verificación',
};

/**
 * Spec 055 H1, H2 y H6. Los códigos de recuperación solo viven en el estado de
 * este componente. Activar cierra todas las sesiones en el servidor, pero la
 * local no se cierra hasta que el usuario confirma que los ha guardado.
 */
export function TwoFactorSection({ hasPassword }: { hasPassword: boolean }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [justEnabled, setJustEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    getMfaStatus()
      .then(setStatus)
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'No se ha podido cargar la verificación.'));
  }, []);

  function reset() {
    setAction(null);
    setSetup(null);
    setPassword('');
    setCode('');
    setError(null);
  }

  async function signOut() {
    try {
      await logout();
    } catch {
      // El servidor ya ha cerrado todas las sesiones: solo queda la local.
    }
    navigate('/login');
  }

  async function run(task: () => Promise<void>) {
    setError(null);
    setIsBusy(true);
    try {
      await task();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido completar la operación.');
    } finally {
      setIsBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const secretWord = hasPassword ? password : undefined;
    void run(async () => {
      if (setup) {
        const result = await enableMfa(code.trim());
        reset();
        setJustEnabled(true);
        setCodes(result.recoveryCodes);
      } else if (action === 'activate') {
        setSetup(await setupMfa(secretWord));
      } else if (action === 'regenerate') {
        const result = await regenerateRecoveryCodes(code.trim(), secretWord);
        reset();
        setCodes(result.recoveryCodes);
        setStatus({ enabled: true, recoveryCodesLeft: result.recoveryCodes.length });
      } else {
        await disableMfa(code.trim(), secretWord);
        await signOut();
      }
    });
  }

  const asksCode = setup !== null || action === 'regenerate' || action === 'disable';

  return (
    <section aria-label="Verificación en dos pasos">
      <h2>Verificación en dos pasos</h2>
      <div className="card elev-sm">
        {codes ? (
          <>
            <p role="status">
              <strong>Guarda estos códigos de recuperación: solo se muestran una vez.</strong> Cada uno sirve una vez, si
              no tienes el móvil.
            </p>
            <ul aria-label="Códigos de recuperación">
              {codes.map((c) => (
                <li key={c}>
                  <code>{c}</code>
                </li>
              ))}
            </ul>
            <p>
              <a
                className="btn btn-secondary"
                download="codigos-recuperacion.txt"
                href={`data:text/plain;charset=utf-8,${encodeURIComponent(codes.join('\n'))}`}
              >
                Descargar
              </a>{' '}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void run(() => navigator.clipboard.writeText(codes.join('\n')))}
              >
                Copiar
              </button>{' '}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => (justEnabled ? void signOut() : setCodes(null))}
              >
                {justEnabled ? 'Ya los he guardado, volver a entrar' : 'Ya los he guardado'}
              </button>
            </p>
          </>
        ) : (
          <>
            {status && (
              <p className="card-body">
                {status.enabled
                  ? `Activada. Te quedan ${status.recoveryCodesLeft} códigos de recuperación.`
                  : 'Desactivada. Actívala para que, además de tu contraseña o tu cuenta de Google, haga falta tu móvil.'}
              </p>
            )}

            {status && !action && (
              <p>
                {status.enabled ? (
                  <>
                    <button type="button" className="btn btn-secondary" onClick={() => setAction('regenerate')}>
                      Nuevos códigos
                    </button>{' '}
                    <button type="button" className="btn btn-ghost" onClick={() => setAction('disable')}>
                      Desactivar
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => setAction('activate')}>
                    Activar
                  </button>
                )}
              </p>
            )}

            {action && (
              <form onSubmit={handleSubmit} noValidate>
                {action === 'activate' && (
                  <p className="card-meta">
                    Al activarla se cerrarán todas tus sesiones. Las claves de acceso que ya hayas creado seguirán
                    funcionando sin código: revoca las que no uses.
                  </p>
                )}

                {setup && (
                  <>
                    <p>Escanea este código con Google Authenticator u otra app, o escribe la clave a mano.</p>
                    <img src={setup.qrCode} alt="Código QR para tu app de autenticación" width={200} height={200} />
                    <p>
                      <code style={{ wordBreak: 'break-all' }}>{setup.secret}</code>
                    </p>
                  </>
                )}

                {!setup &&
                  (hasPassword ? (
                    <div className="field">
                      <label htmlFor="mfaPassword">Tu contraseña</label>
                      <input
                        id="mfaPassword"
                        type="password"
                        className="input"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  ) : (
                    <p className="card-meta">
                      Como entras con Google, hace falta que hayas iniciado sesión hace menos de 10 minutos.
                    </p>
                  ))}

                {asksCode && (
                  <div className="field">
                    <label htmlFor="mfaManageCode">Código de verificación</label>
                    <input
                      id="mfaManageCode"
                      className="input"
                      autoComplete="one-time-code"
                      maxLength={20}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </div>
                )}

                <button type="submit" className="btn btn-primary" disabled={isBusy}>
                  {setup ? 'Activar verificación' : ACTION_LABEL[action]}
                </button>{' '}
                <button type="button" className="btn btn-secondary" disabled={isBusy} onClick={reset}>
                  Cancelar
                </button>
              </form>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}
