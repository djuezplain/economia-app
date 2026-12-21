import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { ApiError } from '../api/client';
import { GOOGLE_LOGIN_URL } from '../api/auth';
import { TwoFactorStep } from '../components/TwoFactorStep';
import { REGISTRATION_ENABLED } from '../registration';

export function LoginPage() {
  const { login, isOffline } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    // Spec 011 (modo offline), H6 criterio 2: comprobado antes de intentar
    // la petición, para no dejar que falle con un error de red poco claro.
    if (isOffline) {
      setFormError('No hay conexión. Vuelve a conectarte para iniciar sesión.');
      return;
    }
    setIsSubmitting(true);
    try {
      const pendingToken = await login(email, password);
      if (pendingToken) {
        setMfaToken(pendingToken);
        setPassword('');
      } else {
        navigate('/');
      }
    } catch (err) {
      // H4 criterio 2: el backend ya responde con un mensaje genérico que no
      // filtra si el email existe o si la cuenta está bloqueada — aquí solo
      // se muestra tal cual.
      setFormError(err instanceof ApiError ? err.message : 'No se ha podido iniciar sesión.');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (mfaToken) {
    return <TwoFactorStep mfaToken={mfaToken} onSuccess={() => navigate('/')} onRestart={() => setMfaToken(null)} />;
  }

  return (
    <main>
      <h1>Iniciar sesión</h1>
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            className="input"
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="password">Contraseña</label>
          <input
            className="input"
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        {formError && <p role="alert">{formError}</p>}

        <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Iniciando sesión…' : 'Iniciar sesión'}
        </button>
      </form>

      <p>
        <Link to="/forgot-password">¿Olvidaste tu contraseña?</Link>
      </p>

      {/* Enlace normal, no un manejador de JS: es una navegación completa del
          navegador hacia el backend, que a su vez redirige a Google (H3). */}
      <p>
        <a href={GOOGLE_LOGIN_URL}>Continuar con Google</a>
      </p>

      {REGISTRATION_ENABLED && (
        <p>
          ¿No tienes cuenta? <Link to="/register">Crear cuenta</Link>
        </p>
      )}
    </main>
  );
}
