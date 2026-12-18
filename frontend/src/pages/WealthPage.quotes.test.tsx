import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WealthPage } from './WealthPage';
import { AuthProvider } from '../auth/AuthContext';
import * as authApi from '../api/auth';
import * as usersApi from '../api/users';
import { api } from '../api/client';
import { resetForTests } from '../offline/connectivity';

const DATA: Record<string, unknown[]> = {
  '/stocks': [{ id: 's1', custodyBank: 'BBVA', stock: 'Inditex', quoteSymbol: 'ITX.MC', quoteName: 'Inditex SA' }],
  '/stock-purchases': [{ id: 'p1', stockId: 's1', shareCount: '10', purchasePrice: '30', date: '2026-01-01', createdAt: '2026-01-01' }],
  '/stock-valuations': [{ id: 'v1', stockId: 's1', pricePerShare: '50.50', date: '2026-12-17', source: 'AUTO', createdAt: '2026-12-17' }],
};

describe('WealthPage: cotizaciones automáticas (spec 054)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetForTests(true);
  });

  it('marca las valoraciones automáticas y, al actualizar con un fallo parcial, lo detalla y recarga', async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, 'refresh').mockResolvedValue({ accessToken: 'token-de-prueba' });
    vi.spyOn(usersApi, 'getProfile').mockResolvedValue({ status: 'ACTIVE' } as never);
    const get = vi.spyOn(api, 'get').mockImplementation(async (path) => (DATA[path] ?? []) as never);
    vi.spyOn(api, 'post').mockResolvedValue({ updated: 1, upToDate: 0, failed: [{ name: 'Rota', symbol: 'NOPE', error: 'No existe.' }] } as never);
    render(
      <AuthProvider>
        <MemoryRouter>
          <WealthPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(await screen.findByText(/Inditex SA \(ITX\.MC\)/)).toBeInTheDocument();
    expect(screen.getByText(/· auto/)).toBeInTheDocument();
    const loads = () => get.mock.calls.filter(([path]) => path === '/stock-valuations').length;
    const before = loads();

    await user.click(screen.getByRole('button', { name: 'Actualizar cotizaciones' }));

    expect(await screen.findByText('Rota (NOPE): No existe.')).toBeInTheDocument();
    expect(loads()).toBe(before + 1);
  });
});
