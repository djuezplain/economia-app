import { render, screen, within } from '@testing-library/react';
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
    const expenses = screen.getByRole('table', { name: 'Gasto por categoría' });
    expect(within(expenses).getByRole('rowheader', { name: 'Vivienda' })).toBeInTheDocument();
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

  it('si falla una carga muestra el error y no deja exportar', async () => {
    mockApi('/stocks');
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Fallo del servidor');
    expect(screen.queryByRole('button', { name: 'Exportar a PDF' })).not.toBeInTheDocument();
  });
});
