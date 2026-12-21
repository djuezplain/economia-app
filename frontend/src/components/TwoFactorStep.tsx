import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../auth/auth-context';
import { ApiError } from '../api/client';

interface Props {
  mfaToken: string;
  onSuccess: () => void;
  /** El reto caducó o el usuario quiere volver al principio. */
  onRestart: () => void;
}

/** Spec 055 H3–H5: segundo paso del login, tanto con contraseña como con Google. */
export function TwoFactorStep({ mfaToken, onSuccess, onRestart }: Props) {
  const { completeTwoFactor, isOffline } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (isOffline) {
      setError('No hay conexión. Vuelve a conectarte para iniciar sesión.');
      return;
    }
    setIsSubmitting(true);
    try {
      await completeTwoFactor(mfaToken, code.trim());
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido comprobar el código.');
      setIsSubmitting(false);
    }
  }

  return (
    <main>
      <h1>Verificación en dos pasos</h1>
      <p>Escribe el código de 6 dígitos de tu app de autenticación, o uno de tus códigos de recuperación.</p>
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="mfaCode">Código</label>
          <input
            className="input"
            id="mfaCode"
            type="text"
            autoComplete="one-time-code"
            autoFocus
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>

        {error && <p role="alert">{error}</p>}

        <button type="submit" className="btn btn-primary" disabled={isSubmitting || code.trim() === ''}>
          {isSubmitting ? 'Comprobando…' : 'Verificar'}
        </button>
      </form>
      <p>
        <button type="button" className="btn btn-ghost" onClick={onRestart}>
          Volver a empezar
        </button>
      </p>
    </main>
  );
}
