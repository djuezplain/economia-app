import * as mfaApi from '../api/mfa';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiKeysSection } from './ApiKeysSection';
import * as keysApi from '../api/api-keys';
import { ApiError } from '../api/client';

const KEY: keysApi.ApiKeySummary = {
  id: 'k1',
  name: 'Claude Desktop',
  last4: 'ab12',
  createdAt: '2026-12-01T10:00:00.000Z',
  expiresAt: '2027-03-01T10:00:00.000Z',
  lastUsedAt: null,
  status: 'active',
};
const FULL_KEY = 'eco_' + 'x'.repeat(43);

describe('ApiKeysSection (spec 053 T9)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(mfaApi, 'getMfaStatus').mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sin claves, lo dice y avisa de que es solo lectura y de la privacidad', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([]);
    render(<ApiKeysSection />);

    expect(await screen.findByText('Todavía no has creado ninguna clave.')).toBeInTheDocument();
    expect(screen.getByText(/solo de lectura/)).toBeInTheDocument();
    expect(screen.getByText(/se envía a Anthropic/)).toBeInTheDocument();
  });

  it('incluye el bloque «Cómo conectar», sin insertar la clave recién creada', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([]);
    vi.spyOn(keysApi, 'createApiKey').mockResolvedValue({ ...KEY, key: FULL_KEY });
    const user = userEvent.setup();
    render(<ApiKeysSection />);
    expect(await screen.findByRole('heading', { name: 'Cómo conectar' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Nombre de la clave'), 'X');
    await user.click(screen.getByRole('button', { name: 'Crear clave' }));
    await screen.findByText(FULL_KEY);

    // La clave completa aparece una sola vez en pantalla: en su aviso, no en la configuración.
    expect(screen.getAllByText(FULL_KEY, { exact: false })).toHaveLength(1);
  });

  it('muestra estado, últimos 4 y último uso, sin la clave completa', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([
      KEY,
      { ...KEY, id: 'k2', name: 'Vieja', status: 'revoked', lastUsedAt: '2026-12-02T08:00:00.000Z' },
    ]);
    render(<ApiKeysSection />);

    await waitFor(() => expect(document.getElementById('api-keys-list')).not.toBeNull());
    const items = within(document.getElementById('api-keys-list') as HTMLElement).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText('eco_…ab12')).toBeInTheDocument();
    expect(within(items[0]).getByText(/Activa/)).toBeInTheDocument();
    expect(within(items[0]).getByText(/sin usar todavía/)).toBeInTheDocument();
    expect(within(items[1]).getByText(/Revocada/)).toBeInTheDocument();
    expect(within(items[1]).getByText(/último uso:/)).toBeInTheDocument();
    expect(within(items[1]).queryByRole('button')).not.toBeInTheDocument();
  });

  it('crear muestra la clave una vez con aviso, se puede copiar y se descarta', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([]);
    const create = vi.spyOn(keysApi, 'createApiKey').mockResolvedValue({ ...KEY, key: FULL_KEY });
    const user = userEvent.setup(); // instala su propio portapapeles simulado
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    render(<ApiKeysSection />);
    await screen.findByText('Todavía no has creado ninguna clave.');

    await user.type(screen.getByLabelText('Nombre de la clave'), '  Claude Desktop ');
    await user.selectOptions(screen.getByLabelText('Caduca en'), '365');
    await user.click(screen.getByRole('button', { name: 'Crear clave' }));

    expect(create).toHaveBeenCalledWith('Claude Desktop', 365);
    expect(await screen.findByText(FULL_KEY)).toBeInTheDocument();
    expect(screen.getByText(/solo se muestra una vez/)).toBeInTheDocument();
    expect(screen.getByText('eco_…ab12')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copiar clave' }));
    expect(writeText).toHaveBeenCalledWith(FULL_KEY);
    expect(await screen.findByRole('button', { name: 'Copiada' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ya la he guardado' }));
    expect(screen.queryByText(FULL_KEY)).not.toBeInTheDocument();
  });

  it('la clave completa no se guarda en el navegador ni reaparece al recargar la lista', async () => {
    // El entorno de test no garantiza `localStorage`: se sustituye por uno que registra lo que se guarda.
    const saved: string[] = [];
    const fakeStorage = { setItem: (_k: string, v: string) => void saved.push(v), getItem: () => null, removeItem: () => {}, clear: () => {} };
    vi.stubGlobal('localStorage', fakeStorage);
    vi.stubGlobal('sessionStorage', fakeStorage);
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([]);
    vi.spyOn(keysApi, 'createApiKey').mockResolvedValue({ ...KEY, key: FULL_KEY });
    const user = userEvent.setup();
    const first = render(<ApiKeysSection />);
    await screen.findByText('Todavía no has creado ninguna clave.');
    await user.type(screen.getByLabelText('Nombre de la clave'), 'X');
    await user.click(screen.getByRole('button', { name: 'Crear clave' }));
    await screen.findByText(FULL_KEY);

    expect(saved.join('|')).not.toContain(FULL_KEY);

    first.unmount();
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([KEY]);
    render(<ApiKeysSection />);
    await screen.findByText('eco_…ab12');
    expect(screen.queryByText(FULL_KEY)).not.toBeInTheDocument();
  });

  it('pide un nombre antes de crear', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([]);
    const create = vi.spyOn(keysApi, 'createApiKey');
    const user = userEvent.setup();
    render(<ApiKeysSection />);
    await screen.findByText('Todavía no has creado ninguna clave.');

    await user.click(screen.getByRole('button', { name: 'Crear clave' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ponle un nombre');
    expect(create).not.toHaveBeenCalled();
  });

  it('con 5 claves activas no deja crear otra', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => ({ ...KEY, id: `k${i}`, name: `Clave ${i}` })),
    );
    render(<ApiKeysSection />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tienes 5 claves activas');
    expect(screen.getByRole('button', { name: 'Crear clave' })).toBeDisabled();
  });

  it('las caducadas y revocadas no cuentan para el tope', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([
      ...Array.from({ length: 4 }, (_, i) => ({ ...KEY, id: `k${i}`, name: `Clave ${i}` })),
      { ...KEY, id: 'r', status: 'revoked' as const },
      { ...KEY, id: 'e', status: 'expired' as const },
    ]);
    render(<ApiKeysSection />);
    await screen.findAllByRole('listitem');

    expect(screen.getByRole('button', { name: 'Crear clave' })).toBeEnabled();
  });

  it('muestra el error del servidor al crear', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([]);
    vi.spyOn(keysApi, 'createApiKey').mockRejectedValue(new ApiError(409, 'Has alcanzado el máximo de claves activas.'));
    const user = userEvent.setup();
    render(<ApiKeysSection />);
    await screen.findByText('Todavía no has creado ninguna clave.');
    await user.type(screen.getByLabelText('Nombre de la clave'), 'X');
    await user.click(screen.getByRole('button', { name: 'Crear clave' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Has alcanzado el máximo');
  });

  it('revocar pide confirmación y, si se acepta, marca la clave como revocada', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([KEY]);
    const revoke = vi.spyOn(keysApi, 'revokeApiKey').mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<ApiKeysSection />);

    await user.click(await screen.findByRole('button', { name: 'Revocar la clave Claude Desktop' }));

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Claude Desktop'));
    expect(revoke).toHaveBeenCalledWith('k1');
    await waitFor(() => expect(screen.getByText(/Revocada/)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Revocar/ })).not.toBeInTheDocument();
  });

  it('si se cancela la confirmación, no se revoca nada', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([KEY]);
    const revoke = vi.spyOn(keysApi, 'revokeApiKey');
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    render(<ApiKeysSection />);

    await user.click(await screen.findByRole('button', { name: 'Revocar la clave Claude Desktop' }));

    expect(revoke).not.toHaveBeenCalled();
    expect(screen.getByText(/Activa/)).toBeInTheDocument();
  });

  it('si falla la carga, lo dice', async () => {
    vi.spyOn(keysApi, 'listApiKeys').mockRejectedValue(new ApiError(500, 'Error de servidor.'));
    render(<ApiKeysSection />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Error de servidor.');
  });

  it('con verificación en dos pasos (spec 055) pide un código y lo envía', async () => {
    vi.spyOn(mfaApi, 'getMfaStatus').mockResolvedValue({ enabled: true, recoveryCodesLeft: 10 });
    vi.spyOn(keysApi, 'listApiKeys').mockResolvedValue([]);
    const create = vi.spyOn(keysApi, 'createApiKey').mockRejectedValue(new ApiError(400, 'El código no es correcto.'));

    render(<ApiKeysSection />);
    await userEvent.type(await screen.findByLabelText('Código de verificación'), '123456');
    await userEvent.type(screen.getByLabelText('Nombre de la clave'), 'Claude');
    await userEvent.click(screen.getByRole('button', { name: 'Crear clave' }));

    expect(create).toHaveBeenCalledWith('Claude', 90, '123456');
  });
});
