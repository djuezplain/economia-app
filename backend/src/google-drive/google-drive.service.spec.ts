import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { Logger } from '@nestjs/common';
import { GaxiosError } from 'gaxios';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { encryptSecret } from '../common/secret-encryption.util.js';
import { GoogleDriveService } from './google-drive.service.js';

// Spec 032 H4 criterio 8 (T13.1): un fallo de Drive deja rastro en el log, sin secretos.
describe('GoogleDriveService: registro de fallos', () => {
  beforeAll(() => {
    process.env.DRIVE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  });
  afterEach(() => vi.restoreAllMocks());

  async function failWith(error: Error): Promise<{ logged: string; thrown: string }> {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const connection = { refreshTokenEncrypted: encryptSecret('refresh-secreto'), folderId: 'carpeta' };
    const db = { query: { googleDriveConnections: { findFirst: vi.fn().mockResolvedValue(connection) } } };
    const service = new GoogleDriveService({} as never, {} as never, db as never, {} as never);
    vi.spyOn(service, 'buildOAuthClient').mockReturnValue({
      setCredentials: vi.fn(),
      request: vi.fn().mockRejectedValue(error),
    } as never);

    const thrown = await service.exportToDrive('user').catch((e: Error) => e.message);
    return { logged: log.mock.calls.flat().join('\n'), thrown: String(thrown) };
  }

  it('registra el paso, el estado y el error de Google, sin token ni cabeceras', async () => {
    const config = { url: new URL('https://www.googleapis.com/x'), headers: new Headers({ Authorization: 'Bearer token-secreto' }) };
    const response = { status: 403, bodyUsed: true, data: { error: { message: 'storageQuotaExceeded' } }, config };
    const { logged, thrown } = await failWith(new GaxiosError('Forbidden', config as never, response as never));

    expect(logged).toContain('comprobar carpeta');
    expect(logged).toContain('403');
    expect(logged).toContain('storageQuotaExceeded');
    expect(logged).not.toMatch(/token-secreto|refresh-secreto|Authorization/);
    expect(thrown).toContain('Inténtalo de nuevo más tarde');
  });

  it('registra también los fallos que no vienen de Google', async () => {
    const { logged } = await failWith(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));

    expect(logged).toContain('socket hang up');
    expect(logged).toContain('ECONNRESET');
  });

  // T13.2: las cabeceras de gaxios en Node son las de `node-fetch`, no el `Headers` global.
  it('sube el fichero a la URL que llega en cabeceras con `.get()` que no son `Headers`', async () => {
    const connection = { refreshTokenEncrypted: encryptSecret('refresh-secreto'), folderId: 'carpeta' };
    const db = { query: { googleDriveConnections: { findFirst: vi.fn().mockResolvedValue(connection) } } };
    const archives = {
      writeArchive: vi.fn(async (_user: string, file: string) => {
        await writeFile(file, 'zip');
        return { sizeBytes: 3 };
      }),
    };
    const service = new GoogleDriveService({} as never, archives as never, db as never, { record: vi.fn() } as never);
    const headers = { get: (name: string) => (name === 'location' ? 'https://subida' : null) };
    const request = vi.fn(async (options: { url: string; method?: string; data?: unknown }) => {
      if (options.method === 'POST') return { headers };
      if (options.method === 'PUT') {
        for await (const _chunk of options.data as AsyncIterable<unknown>);
        return { data: { id: 'fichero', webViewLink: 'enlace' } };
      }
      return { data: { id: 'carpeta' } };
    });
    vi.spyOn(service, 'buildOAuthClient').mockReturnValue({ setCredentials: vi.fn(), request } as never);

    await expect(service.exportToDrive('user')).resolves.toEqual({ fileId: 'fichero', webViewLink: 'enlace' });
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: 'https://subida', method: 'PUT' }));
  });
});
