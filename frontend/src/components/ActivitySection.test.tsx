import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as activityApi from '../api/activity';
import { ApiError } from '../api/client';
import { resetForTests } from '../offline/connectivity';
import { ActivitySection } from './ActivitySection';

const event = (id: string, action: string) => ({ id, action, ipAddress: '10.0.0.1', createdAt: '2026-12-01T10:00:00.000Z' });

describe('ActivitySection (spec 056)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetForTests(true);
  });

  it('muestra los eventos en castellano y carga los anteriores', async () => {
    const list = vi
      .spyOn(activityApi, 'listActivity')
      .mockResolvedValueOnce({ events: [event('1', 'login_success'), event('2', 'algo_nuevo')], hasMore: true })
      .mockResolvedValueOnce({ events: [event('3', 'data_exported')], hasMore: false });

    render(<ActivitySection locale="es" />);

    expect(await screen.findByText('Inicio de sesión')).toBeInTheDocument();
    expect(screen.getByText('Otro evento')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cargar anteriores' }));

    expect(await screen.findByText('Datos descargados')).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith('2');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Cargar anteriores' })).not.toBeInTheDocument();
  });

  it('avisa si no hay actividad', async () => {
    vi.spyOn(activityApi, 'listActivity').mockResolvedValue({ events: [], hasMore: false });

    render(<ActivitySection locale="es" />);

    expect(await screen.findByText('Todavía no hay actividad registrada.')).toBeInTheDocument();
  });

  it('muestra el error de la API', async () => {
    vi.spyOn(activityApi, 'listActivity').mockRejectedValue(new ApiError(500, 'Error de servidor.'));

    render(<ActivitySection locale="es" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Error de servidor.');
  });

  it('sin conexión, avisa y no llama a la API', () => {
    const list = vi.spyOn(activityApi, 'listActivity');
    resetForTests(false);

    render(<ActivitySection locale="es" />);

    expect(screen.getByText('Sin conexión no se puede consultar la actividad.')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });
});
