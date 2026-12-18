import { useState } from 'react';
import { ApiError } from '../api/client';
import { refreshQuotes } from '../api/quotes';
import type { QuoteRefreshResult } from '../api/quotes';

/** Spec 054 H3: actualiza todas las posiciones vinculadas y dice qué ha pasado. */
export function RefreshQuotesButton({ onRefreshed }: { onRefreshed: () => Promise<void> | void }) {
  const [result, setResult] = useState<QuoteRefreshResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function handleClick() {
    setError(null);
    setResult(null);
    setIsBusy(true);
    try {
      setResult(await refreshQuotes());
      await onRefreshed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se han podido actualizar las cotizaciones.');
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className="no-print">
      <button type="button" className="btn btn-secondary" disabled={isBusy} onClick={() => void handleClick()}>
        {isBusy ? 'Actualizando…' : 'Actualizar cotizaciones'}
      </button>
      {result && (
        <p role="status">
          Actualizadas: {result.updated} · Ya al día: {result.upToDate} · Fallidas: {result.failed.length}
        </p>
      )}
      {result && result.failed.length > 0 && (
        <ul aria-label="Cotizaciones fallidas">
          {result.failed.map((f, i) => (
            <li key={i}>
              {f.name} ({f.symbol}): {f.error}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
