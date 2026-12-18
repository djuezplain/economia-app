import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from '../api/client';
import { linkQuote, previewQuote, searchQuotes, unlinkQuote } from '../api/quotes';
import type { QuoteKind, QuoteMatch, QuotePreview } from '../api/quotes';
import { formatPrice } from '../pages/home-shared';

const STALE_DAYS = 7;

interface Props {
  kind: QuoteKind;
  positionId: string;
  /** Nombre de la posición: distingue los botones de cada tarjeta y es la búsqueda inicial. */
  positionName: string;
  quoteSymbol?: string | null;
  quoteName?: string | null;
  valuations: Array<{ date: string; source?: 'MANUAL' | 'AUTO' }>;
  /** `false` en posiciones ya cerradas: no se actualizan, así que no se avisa. */
  held?: boolean;
  onChange: () => Promise<void> | void;
}

function isOlderThan(isoDate: string, days: number): boolean {
  return Date.now() - Date.parse(isoDate) > days * 86_400_000;
}

/** Spec 054 H1/H5: vincular una posición con su cotización en Yahoo Finance. */
export function QuoteLink({ kind, positionId, positionName, quoteSymbol, quoteName, valuations, held = true, onChange }: Props) {
  const [query, setQuery] = useState(positionName);
  const [matches, setMatches] = useState<QuoteMatch[] | null>(null);
  const [preview, setPreview] = useState<QuotePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const lastAutoDate = valuations.filter((v) => v.source === 'AUTO').reduce<string | null>((max, v) => (max && max > v.date ? max : v.date), null);

  async function run(action: () => Promise<void>) {
    setError(null);
    setIsBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido consultar la cotización.');
    } finally {
      setIsBusy(false);
    }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPreview(null);
    void run(async () => setMatches(await searchQuotes(query.trim(), kind)));
  }

  function handleConfirm(symbol: string) {
    void run(async () => {
      await linkQuote(kind, positionId, symbol);
      setMatches(null);
      setPreview(null);
      await onChange();
    });
  }

  function handleUnlink() {
    void run(async () => {
      await unlinkQuote(kind, positionId);
      await onChange();
    });
  }

  return (
    <div className="no-print">
      {quoteSymbol && (
        <p className="card-meta">
          Cotización automática: {quoteName} ({quoteSymbol}) ·{' '}
          {lastAutoDate ? `último precio automático: ${lastAutoDate}` : 'aún sin precio automático'}{' '}
          <button type="button" className="btn btn-ghost" aria-label={`Quitar cotización: ${positionName}`} disabled={isBusy} onClick={handleUnlink}>
            Quitar
          </button>
        </p>
      )}
      {quoteSymbol && held && lastAutoDate && isOlderThan(lastAutoDate, STALE_DAYS) && (
        <p role="alert">El precio de {positionName} lleva más de {STALE_DAYS} días sin actualizarse.</p>
      )}

      <details>
        <summary>{quoteSymbol ? 'Cambiar cotización' : 'Cotización automática: sin vincular'}</summary>
        <form onSubmit={handleSearch} aria-label={`Buscar cotización: ${positionName}`} noValidate>
          <div className="field">
            <label htmlFor={`quote-${positionId}`}>Nombre, ticker o ISIN</label>
            <input id={`quote-${positionId}`} className="input" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-secondary" disabled={isBusy || query.trim().length < 2}>
            {isBusy ? 'Consultando…' : 'Buscar'}
          </button>
        </form>

        {matches && matches.length === 0 && <p>Sin resultados. Prueba con el ISIN o el ticker.</p>}
        {matches && matches.length > 0 && (
          <ul aria-label={`Resultados para ${positionName}`}>
            {matches.map((match) => (
              <li key={match.symbol}>
                {match.name} · {match.symbol} · {match.exchange}{' '}
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-label={`Elegir ${match.symbol}`}
                  disabled={isBusy}
                  onClick={() => void run(async () => setPreview(await previewQuote(match.symbol)))}
                >
                  Elegir
                </button>
              </li>
            ))}
          </ul>
        )}

        {preview && (
          <p>
            {preview.name} ({preview.symbol}): {formatPrice(preview.priceEur)} a {preview.date}
            {preview.currency !== 'EUR' && ` (cotiza en ${preview.currency}: ${preview.price})`}{' '}
            <button type="button" className="btn btn-primary" disabled={isBusy} onClick={() => handleConfirm(preview.symbol)}>
              Vincular
            </button>
          </p>
        )}
      </details>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
