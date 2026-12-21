import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { createApiKey, listApiKeys, MAX_ACTIVE_API_KEYS, revokeApiKey } from '../api/api-keys';
import type { ApiKeyExpiryDays, ApiKeyStatus, ApiKeySummary, CreatedApiKey } from '../api/api-keys';
import { ApiError } from '../api/client';
import { getMfaStatus } from '../api/mfa';
import { ApiKeysConnectGuide } from './ApiKeysConnectGuide';

const EXPIRY_OPTIONS: Array<{ value: ApiKeyExpiryDays; label: string }> = [
  { value: 30, label: '30 días' },
  { value: 90, label: '90 días' },
  { value: 365, label: '1 año' },
];

const STATUS_LABEL: Record<ApiKeyStatus, string> = {
  active: 'Activa',
  expired: 'Caducada',
  revoked: 'Revocada',
};

const formatDate = (iso: string) => new Date(iso).toLocaleDateString();
const formatDateTime = (iso: string) => new Date(iso).toLocaleString();

/**
 * Spec 053 H1–H2: claves personales para que Claude consulte los datos en
 * solo lectura. La clave completa solo existe en el estado de este
 * componente: no se guarda en `localStorage` ni en ningún otro sitio, y
 * desaparece al cerrar el aviso o recargar la página.
 */
export function ApiKeysSection() {
  const [keys, setKeys] = useState<ApiKeySummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [expiresInDays, setExpiresInDays] = useState<ApiKeyExpiryDays>(90);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  // Spec 055: con verificación en dos pasos, crear una clave pide un código.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');

  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  useEffect(() => {
    // Si falla, el servidor rechazará la creación explicando que falta el código.
    getMfaStatus()
      .then((status) => setNeedsCode(status.enabled))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    listApiKeys()
      .then((result) => {
        if (!cancelled) setKeys(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof ApiError ? err.message : 'No se han podido cargar tus claves.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeCount = keys?.filter((k) => k.status === 'active').length ?? 0;
  const limitReached = activeCount >= MAX_ACTIVE_API_KEYS;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setCreateError('Ponle un nombre a la clave para reconocerla después.');
      return;
    }
    setCreateError(null);
    setIsCreating(true);
    try {
      const result = await createApiKey(trimmed, expiresInDays, ...(needsCode ? [code] : []));
      setCode('');
      setCreated(result);
      setCopyState('idle');
      setName('');
      const { key: _key, ...summary } = result;
      void _key;
      setKeys((current) => [summary, ...(current ?? [])]);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'No se ha podido crear la clave.');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleCopy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.key);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  async function handleRevoke(key: ApiKeySummary) {
    if (!window.confirm(`¿Revocar la clave «${key.name}»? Dejará de funcionar de inmediato y no se puede deshacer.`)) return;
    setRevokeError(null);
    setRevokingId(key.id);
    try {
      await revokeApiKey(key.id);
      setKeys((current) => current?.map((k) => (k.id === key.id ? { ...k, status: 'revoked' } : k)) ?? current);
      if (created?.id === key.id) setCreated(null);
    } catch (err) {
      setRevokeError(err instanceof ApiError ? err.message : 'No se ha podido revocar la clave.');
      try {
        setKeys(await listApiKeys());
      } catch {
        // si tampoco se puede recargar, se deja la lista como estaba
      }
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <section aria-label="Claves de acceso">
      <h2>Acceso de Claude a tus datos</h2>
      <div className="card elev-sm">
        <p className="card-body">
          Crea una clave personal para que Claude pueda consultar tu economía. La clave es <strong>solo de lectura</strong>:
          no puede crear, cambiar ni borrar nada, ni entrar en tu cuenta.
        </p>
        <p className="card-meta">
          Privacidad: lo que Claude consulte con la clave se envía a Anthropic como parte de tu conversación. Revócala
          cuando ya no la necesites. Máximo {MAX_ACTIVE_API_KEYS} claves activas.
        </p>

        {created && (
          <div role="status" className="card elev-sm" aria-label="Clave recién creada">
            <p>
              <strong>Copia la clave ahora: solo se muestra una vez.</strong> Si la pierdes, revócala y crea otra.
            </p>
            <p>
              <code>{created.key}</code>
            </p>
            <button type="button" className="btn btn-secondary" onClick={() => void handleCopy()}>
              {copyState === 'copied' ? 'Copiada' : 'Copiar clave'}
            </button>{' '}
            <button type="button" className="btn btn-ghost" onClick={() => setCreated(null)}>
              Ya la he guardado
            </button>
            {copyState === 'failed' && <p role="alert">No se ha podido copiar: selecciónala y cópiala a mano.</p>}
          </div>
        )}

        <form onSubmit={handleCreate} noValidate>
          <div className="field">
            <label htmlFor="apiKeyName">Nombre de la clave</label>
            <input
              id="apiKeyName"
              className="input"
              maxLength={60}
              placeholder="Claude Desktop"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="apiKeyExpiry">Caduca en</label>
            <select
              id="apiKeyExpiry"
              className="input"
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value) as ApiKeyExpiryDays)}
            >
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {needsCode && (
            <div className="field">
              <label htmlFor="apiKeyCode">Código de verificación</label>
              <input
                id="apiKeyCode"
                className="input"
                autoComplete="one-time-code"
                maxLength={20}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
          )}
          {limitReached && <p role="alert">Ya tienes {MAX_ACTIVE_API_KEYS} claves activas: revoca alguna para crear otra.</p>}
          {createError && <p role="alert">{createError}</p>}
          <button type="submit" className="btn btn-primary" disabled={isCreating || limitReached}>
            {isCreating ? 'Creando…' : 'Crear clave'}
          </button>
        </form>
      </div>

      {loadError && <p role="alert">{loadError}</p>}
      {revokeError && <p role="alert">{revokeError}</p>}

      {keys !== null && keys.length === 0 && <p>Todavía no has creado ninguna clave.</p>}

      {keys !== null && keys.length > 0 && (
        <ul id="api-keys-list">
          {keys.map((key) => (
            <li className="card card-row" key={key.id}>
              <div>
                <strong>{key.name}</strong> <span className="card-meta">eco_…{key.last4}</span>
                <p className="card-meta">
                  {STATUS_LABEL[key.status]} · creada el {formatDate(key.createdAt)} · caduca el {formatDate(key.expiresAt)} ·{' '}
                  {key.lastUsedAt ? `último uso: ${formatDateTime(key.lastUsedAt)}` : 'sin usar todavía'}
                </p>
              </div>
              <div>
                {key.status === 'active' && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={revokingId === key.id}
                    onClick={() => void handleRevoke(key)}
                    aria-label={`Revocar la clave ${key.name}`}
                  >
                    {revokingId === key.id ? 'Revocando…' : 'Revocar'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <ApiKeysConnectGuide />
    </section>
  );
}
