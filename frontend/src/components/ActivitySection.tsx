import { useEffect, useState } from 'react';
import { listActivity } from '../api/activity';
import type { ActivityPage } from '../api/activity';
import { ApiError } from '../api/client';
import { useConnectivity } from '../hooks/useConnectivity';

const DESCRIPTIONS: Record<string, string> = {
  login_success: 'Inicio de sesión',
  login_failed: 'Intento de inicio de sesión fallido',
  password_reset: 'Contraseña restablecida por email',
  password_changed: 'Contraseña cambiada',
  account_deleted: 'Cuenta eliminada',
  session_revoked: 'Sesión cerrada a distancia',
  api_key_created: 'Clave de acceso creada',
  api_key_revoked: 'Clave de acceso revocada',
  api_key_first_used: 'Primer uso de una clave de acceso',
  mfa_enabled: 'Verificación en dos pasos activada',
  mfa_disabled: 'Verificación en dos pasos desactivada',
  mfa_failed: 'Código de verificación incorrecto',
  mfa_recovery_used: 'Código de recuperación usado',
  data_exported: 'Datos descargados',
  data_restored: 'Copia de seguridad restaurada',
  data_imported: 'Datos importados',
  drive_exported: 'Datos exportados a Google Drive',
  drive_connected: 'Google Drive conectado',
  drive_disconnected: 'Google Drive desconectado',
  scheduled_export_changed: 'Exportación programada guardada',
  scheduled_export_disabled: 'Exportación programada desactivada',
};

const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : 'No se ha podido cargar tu actividad.');

/** Spec 056 H1–H2: eventos de seguridad de la propia cuenta, de solo lectura. */
export function ActivitySection({ locale }: { locale: string }) {
  const online = useConnectivity();
  const [page, setPage] = useState<ActivityPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    listActivity()
      .then((result) => {
        if (cancelled) return;
        setPage(result);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [online]);

  async function loadMore() {
    if (!page) return;
    setIsLoadingMore(true);
    setError(null);
    try {
      const next = await listActivity(page.events.at(-1)?.id);
      setPage({ events: [...page.events, ...next.events], hasMore: next.hasMore });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoadingMore(false);
    }
  }

  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <section aria-label="Actividad de la cuenta">
      <h2>Actividad de la cuenta</h2>
      <div className="card elev-sm">
        {!online ? (
          <p className="card-body">Sin conexión no se puede consultar la actividad.</p>
        ) : (
          <>
            <p className="card-meta">Los últimos 12 meses. Si algo no lo has hecho tú, cambia tu contraseña.</p>
            {error && <p role="alert">{error}</p>}
            {page?.events.length === 0 && <p>Todavía no hay actividad registrada.</p>}
            {page && page.events.length > 0 && (
              <ul style={{ maxHeight: '20rem', overflowY: 'auto', listStyle: 'none', paddingLeft: 0 }} tabIndex={0} aria-label="Eventos">
                {page.events.map((event) => (
                  <li key={event.id}>
                    <strong>{DESCRIPTIONS[event.action] ?? 'Otro evento'}</strong>
                    <p className="card-meta">
                      {format.format(new Date(event.createdAt))}
                      {event.ipAddress && ` · IP ${event.ipAddress}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {page?.hasMore && (
              <button type="button" className="btn btn-secondary" disabled={isLoadingMore} onClick={() => void loadMore()}>
                {isLoadingMore ? 'Cargando…' : 'Cargar anteriores'}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
