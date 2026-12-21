import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TwoFactorSection } from './TwoFactorSection';
import { AuthProvider } from '../auth/AuthContext';
import * as authApi from '../api/auth';
import * as mfaApi from '../api/mfa';
import { ApiError } from '../api/client';

describe('TwoFactorSection (spec 055)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'refresh').mockRejectedValue(new ApiError(401, 'No hay sesión.'));
    vi.spyOn(authApi, 'logout').mockResolvedValue({ message: 'ok' });
  });

  function renderSection(hasPassword = true) {
    return render(
      <AuthProvider>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<TwoFactorSection hasPassword={hasPassword} />} />
            <Route path="/login" element={<div>Pantalla de login</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );
  }

  it('activa: avisa de las claves, muestra el QR y enseña los códigos antes de cerrar la sesión', async () => {
    vi.spyOn(mfaApi, 'getMfaStatus').mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 });
    const setup = vi.spyOn(mfaApi, 'setupMfa').mockResolvedValue({ secret: 'CLAVE', qrCode: 'data:image/png;base64,x' });
    vi.spyOn(mfaApi, 'enableMfa').mockResolvedValue({ recoveryCodes: ['AAAAA-BBBBB'] });

    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Activar' }));
    expect(screen.getByText(/claves de acceso que ya hayas creado/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Tu contraseña'), 'secreta-123');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(setup).toHaveBeenCalledWith('secreta-123');
    await userEvent.type(await screen.findByLabelText('Código de verificación'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Activar verificación' }));

    expect(await screen.findByText('AAAAA-BBBBB')).toBeInTheDocument();
    expect(screen.queryByText('Pantalla de login')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /volver a entrar/ }));
    expect(await screen.findByText('Pantalla de login')).toBeInTheDocument();
  });

  it('sin verificación activada ofrece activarla, y no la desactivación', async () => {
    vi.spyOn(mfaApi, 'getMfaStatus').mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 });
    renderSection();
    expect(await screen.findByRole('button', { name: 'Activar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desactivar' })).not.toBeInTheDocument();
  });

  it('desactivar en una cuenta de Google pide solo el código y muestra el error del servidor', async () => {
    vi.spyOn(mfaApi, 'getMfaStatus').mockResolvedValue({ enabled: true, recoveryCodesLeft: 8 });
    const disable = vi.spyOn(mfaApi, 'disableMfa').mockRejectedValue(new ApiError(400, 'El código no es correcto.'));

    renderSection(false);
    expect(await screen.findByText(/Te quedan 8 códigos/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar' }));
    expect(screen.queryByLabelText('Tu contraseña')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Código de verificación'), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar verificación' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('El código no es correcto.');
    expect(disable).toHaveBeenCalledWith('000000', undefined);
  });
});
