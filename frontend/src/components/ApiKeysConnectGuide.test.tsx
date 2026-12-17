import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiKeysConnectGuide } from './ApiKeysConnectGuide';
import { API_KEY_PLACEHOLDER, buildClaudeCodeCommand, buildDesktopConfig } from './api-keys-connect';

describe('ApiKeysConnectGuide (spec 053 T10)', () => {
  it('la configuración de Claude Desktop es un JSON válido con el marcador de clave', () => {
    const config = JSON.parse(buildDesktopConfig('https://api.example.com')) as {
      mcpServers: { economia: { command: string; args: string[]; env: Record<string, string> } };
    };
    const server = config.mcpServers.economia;

    expect(server.command).toBe('node');
    expect(server.env).toEqual({ ECONOMIA_URL: 'https://api.example.com', ECONOMIA_API_KEY: API_KEY_PLACEHOLDER });
  });

  it('el comando de Claude Code lleva la URL y el marcador', () => {
    const command = buildClaudeCodeCommand('https://api.example.com');

    expect(command).toContain('claude mcp add economia');
    expect(command).toContain('ECONOMIA_URL=https://api.example.com');
    expect(command).toContain(`ECONOMIA_API_KEY=${API_KEY_PLACEHOLDER}`);
  });

  it('lo que se muestra no contiene ninguna clave real, solo el marcador', () => {
    const { container } = render(<ApiKeysConnectGuide />);

    const text = container.textContent ?? '';
    expect(text).toContain(API_KEY_PLACEHOLDER);
    expect(text.replaceAll(API_KEY_PLACEHOLDER, '')).not.toMatch(/eco_[A-Za-z0-9_-]{20,}/);
  });

  it('cada bloque se copia con su botón', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    render(<ApiKeysConnectGuide />);

    const [desktop, code] = screen.getAllByRole('button', { name: 'Copiar' });
    await user.click(desktop);
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('"mcpServers"'));
    await user.click(code);
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('claude mcp add economia'));
    expect(await screen.findAllByRole('button', { name: 'Copiado' })).toHaveLength(2);
  });
});
