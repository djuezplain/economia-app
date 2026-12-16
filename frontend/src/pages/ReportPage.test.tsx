import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportPage } from './ReportPage';
import { AuthProvider } from '../auth/AuthContext';
import * as authApi from '../api/auth';
import * as usersApi from '../api/users';
import { api, ApiError } from '../api/client';
import { resetForTests } from '../offline/connectivity';

const RESPONSES: Record<string, unknown> = {
  '/bank-accounts': [{ id: 'k', bank: 'Banco Uno', alias: 'Nómina', accountNumber: 'ES9121000418450200051332' }],
  '/bank-account-balances': [{ id: 'b', bankAccountId: 'k', euros: '1500.00', date: '2026-01-10' }],
  '/categories': [{ id: 'cat', name: 'Vivienda', type: 'EXPENSE' }],
  '/transactions': {
    items: [{ id: 't', type: 'EXPENSE', date: '2026-01-05', categoryId: 'cat', amount: '700.00' }],
    totalItems: 1,
  },
};

describe('ReportPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetForTests(true);
    vi.spyOn(authApi, 'refresh').mockResolvedValue({ accessToken: 'token' });
    vi.spyOn(usersApi, 'getProfile').mockResolvedValue({
      id: 'user-1', email: 'ana@example.com', name: 'Ana', currency: 'EUR', locale: 'es',
      status: 'ACTIVE', createdAt: '2026-01-01T00:00:00.000Z', hasPassword: true,
      recurringReminderEmails: false, warrantyReminderEmails: false,
    });
  });

  function mockApi(failing?: string) {
    vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
      const route = path.split('?')[0];
      if (route === failing) throw new ApiError(500, 'Fallo del servidor');
      return (RESPONSES[route] ?? []) as never;
    });
  }

  const renderPage = () =>
    render(
      <AuthProvider>
        <MemoryRouter>
          <ReportPage />
        </MemoryRouter>
      </AuthProvider>,
    );

  it('genera el informe con la cuenta enmascarada y lo exporta con el diálogo de impresión', async () => {
    mockApi();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderPage();

    const accounts = await screen.findByRole('table', { name: 'Cuentas bancarias' });
    expect(within(accounts).getByText('•••• 1332')).toBeInTheDocument();
    expect(screen.queryByText(/ES9121000418/)).not.toBeInTheDocument();
    const flow = screen.getByRole('table', { name: /Media mensual desde/ });
    expect(within(flow).getByRole('rowheader', { name: 'Gastos' })).toBeInTheDocument();
    const byYear = screen.getByRole('table', { name: 'Gastos por mes y año' });
    expect(within(byYear).getByRole('columnheader', { name: '2026' })).toBeInTheDocument();
    expect(within(byYear).getByRole('row', { name: /Enero 700,00/ })).toBeInTheDocument();
    expect(screen.queryByText(/Evolución del patrimonio/)).not.toBeInTheDocument();
    expect(screen.getByText('Sin posiciones registradas.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Exportar a PDF' }));
    expect(print).toHaveBeenCalledOnce();
  });

  it('deja fuera del PDF la sección desmarcada', async () => {
    mockApi();
    renderPage();

    const box = await screen.findByRole('checkbox', { name: 'Incluir Flujo de caja en el PDF' });
    const section = screen.getByRole('region', { name: 'Flujo de caja' });
    expect(box).toBeChecked();
    expect(section).not.toHaveClass('no-print');

    await userEvent.click(box);
    expect(section).toHaveClass('no-print');
    expect(screen.getByRole('region', { name: 'Patrimonio' })).not.toHaveClass('no-print');
  });

  it('guarda la fecha de adquisición editada y omite las posiciones cerradas', async () => {
    const buy = { date: '2024-03-02', createdAt: '1', purchasePrice: '5', shareCount: '2' };
    RESPONSES['/stocks'] = [
      { id: 'a', stock: 'Abierta', custodyBank: 'B' },
      { id: 'c', stock: 'Cerrada', custodyBank: 'B' },
    ];
    RESPONSES['/stock-purchases'] = [{ id: '1', stockId: 'a', ...buy }, { id: '2', stockId: 'c', ...buy }];
    RESPONSES['/stock-sales'] = [{ id: 's', stockId: 'c', shareCount: '2', salePrice: '9', date: '2025-01-01', createdAt: '2' }];
    mockApi();
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({} as never);
    renderPage();

    const input = await screen.findByLabelText('Fecha de adquisición de Abierta');
    expect(input).toHaveValue('2024-03-02');
    expect(screen.queryByText('Cerrada')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: '2020-05-10' } });
    fireEvent.blur(input);

    expect(await screen.findByText('10/05/2020')).toBeInTheDocument();
    expect(patch).toHaveBeenCalledWith('/stocks/a', { acquisitionDate: '2020-05-10' });
    for (const route of ['/stocks', '/stock-purchases', '/stock-sales']) delete RESPONSES[route];
  });

  it('quita del resumen de patrimonio la categoría desmarcada', async () => {
    RESPONSES['/stocks'] = [{ id: 'a', stock: 'Abierta', custodyBank: 'B' }];
    RESPONSES['/stock-purchases'] = [{ id: '1', stockId: 'a', date: '2026-01-02', createdAt: '1', purchasePrice: '5', shareCount: '2' }];
    RESPONSES['/stock-valuations'] = [{ id: 'v', stockId: 'a', pricePerShare: '50', date: '2026-01-10' }];
    mockApi();
    renderPage();

    const table = await screen.findByRole('table', { name: 'Reparto por categoría' });
    expect(within(table).getByRole('rowheader', { name: 'Acciones' })).toBeInTheDocument();
    expect(screen.getByText('1600,00 €')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Incluir Acciones en el PDF' }));

    const after = screen.getByRole('table', { name: 'Reparto por categoría' });
    expect(within(after).queryByRole('rowheader', { name: 'Acciones' })).not.toBeInTheDocument();
    expect(screen.queryByText('1600,00 €')).not.toBeInTheDocument();
    for (const route of ['/stocks', '/stock-purchases', '/stock-valuations']) delete RESPONSES[route];
  });

  it('quita del resumen las cuentas y el efectivo al desmarcarlos', async () => {
    mockApi();
    renderPage();

    const check = await screen.findByRole('checkbox', { name: 'Incluir Cuentas bancarias y efectivo en el PDF' });
    expect(screen.getByRole('table', { name: 'Reparto por categoría' })).toBeInTheDocument();

    await userEvent.click(check);

    expect(screen.queryByRole('table', { name: 'Reparto por categoría' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Liquidez \(cuentas/)).not.toBeInTheDocument();
    expect(check.closest('section')).toHaveClass('no-print');
  });

  it('muestra solo el total de cuentas y efectivo si se marca', async () => {
    mockApi();
    renderPage();

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Solo el total, sin el detalle' }));

    expect(screen.queryByRole('table', { name: 'Cuentas bancarias' })).not.toBeInTheDocument();
    expect(screen.getByText('Total cuentas bancarias y efectivo:')).toHaveTextContent('1500,00 €');
  });

  it('deja fuera del PDF y del resumen la acción desmarcada', async () => {
    RESPONSES['/stocks'] = [{ id: 'a', stock: 'Abierta', custodyBank: 'B' }];
    RESPONSES['/stock-purchases'] = [{ id: '1', stockId: 'a', date: '2026-01-02', createdAt: '1', purchasePrice: '5', shareCount: '2' }];
    RESPONSES['/stock-valuations'] = [{ id: 'v', stockId: 'a', pricePerShare: '50', date: '2026-01-10' }];
    mockApi();
    renderPage();

    const check = await screen.findByRole('checkbox', { name: 'Incluir Abierta en el PDF' });
    await userEvent.click(check);

    expect(check.closest('tr')).toHaveClass('no-print');
    expect(check.closest('section')).toHaveClass('no-print');
    const summary = screen.getByRole('table', { name: 'Reparto por categoría' });
    expect(within(summary).queryByRole('rowheader', { name: 'Acciones' })).not.toBeInTheDocument();
    for (const route of ['/stocks', '/stock-purchases', '/stock-valuations']) delete RESPONSES[route];
  });

  it('si falla una carga muestra el error y no deja exportar', async () => {
    mockApi('/stocks');
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Fallo del servidor');
    expect(screen.queryByRole('button', { name: 'Exportar a PDF' })).not.toBeInTheDocument();
  });
});
