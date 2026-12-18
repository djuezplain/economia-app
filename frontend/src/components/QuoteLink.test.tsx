import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as quotesApi from '../api/quotes';
import { ApiError } from '../api/client';
import { QuoteLink } from './QuoteLink';
import { RefreshQuotesButton } from './RefreshQuotesButton';

const base = { kind: 'stocks' as const, positionId: 's1', positionName: 'Inditex', valuations: [], onChange: vi.fn() };

describe('QuoteLink (spec 054)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('busca, previsualiza en euros y vincula', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    vi.spyOn(quotesApi, 'searchQuotes').mockResolvedValue([{ symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' }]);
    vi.spyOn(quotesApi, 'previewQuote').mockResolvedValue({ symbol: 'AAPL', name: 'Apple Inc.', price: '200', currency: 'USD', date: '2026-12-17', priceEur: '160.00000000' });
    const link = vi.spyOn(quotesApi, 'linkQuote').mockResolvedValue({} as never);
    render(<QuoteLink {...base} onChange={onChange} />);

    await user.click(screen.getByText('Cotización automática: sin vincular'));
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    await user.click(await screen.findByRole('button', { name: 'Elegir AAPL' }));
    expect(await screen.findByText(/160,00\s€ a 2026-12-17 \(cotiza en USD: 200\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Vincular' }));

    expect(link).toHaveBeenCalledWith('stocks', 's1', 'AAPL');
    expect(onChange).toHaveBeenCalled();
  });

  it('muestra el error de la fuente', async () => {
    const user = userEvent.setup();
    vi.spyOn(quotesApi, 'searchQuotes').mockRejectedValue(new ApiError(502, 'No se ha podido conectar con Yahoo Finance.'));
    render(<QuoteLink {...base} />);

    await user.click(screen.getByText('Cotización automática: sin vincular'));
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Yahoo Finance');
  });

  it('vinculada: fecha del último precio automático, aviso si es antiguo y quitar', async () => {
    const user = userEvent.setup();
    const unlink = vi.spyOn(quotesApi, 'unlinkQuote').mockResolvedValue();
    const valuations = [
      { date: '2020-01-02', source: 'AUTO' as const },
      { date: '2026-12-01', source: 'MANUAL' as const },
    ];
    render(<QuoteLink {...base} quoteSymbol="ITX.MC" quoteName="Inditex SA" valuations={valuations} />);

    expect(screen.getByText(/último precio automático: 2020-01-02/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('más de 7 días');
    await user.click(screen.getByRole('button', { name: 'Quitar cotización: Inditex' }));
    expect(unlink).toHaveBeenCalledWith('stocks', 's1');
  });

  it('no avisa en una posición cerrada', () => {
    render(<QuoteLink {...base} quoteSymbol="ITX.MC" quoteName="Inditex SA" valuations={[{ date: '2020-01-02', source: 'AUTO' }]} held={false} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('RefreshQuotesButton (spec 054)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('resume lo actualizado y detalla los fallos', async () => {
    const user = userEvent.setup();
    const onRefreshed = vi.fn();
    vi.spyOn(quotesApi, 'refreshQuotes').mockResolvedValue({ updated: 2, upToDate: 1, failed: [{ name: 'Rota', symbol: 'NOPE', error: 'No existe.' }] });
    render(<RefreshQuotesButton onRefreshed={onRefreshed} />);

    await user.click(screen.getByRole('button', { name: 'Actualizar cotizaciones' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Actualizadas: 2 · Ya al día: 1 · Fallidas: 1');
    expect(screen.getByText('Rota (NOPE): No existe.')).toBeInTheDocument();
    expect(onRefreshed).toHaveBeenCalled();
  });
});
