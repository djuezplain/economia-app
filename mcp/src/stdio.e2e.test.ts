import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const KEY = 'eco_' + 'k'.repeat(43);

/**
 * Spec 053, T15: se empaqueta el servidor como lo hace `npm run build`, se
 * lanza como proceso (igual que hará Claude) y se habla con él por stdio contra
 * una API simulada en un puerto local.
 */
describe('servidor MCP empaquetado, por stdio', () => {
  let outDir: string;
  let entry: string;
  let api: Server;
  let apiUrl: string;
  const seen: Array<{ url: string; method: string; auth: string | undefined }> = [];

  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'economia-mcp-'));
    entry = join(outDir, 'index.js');
    await build({
      entryPoints: ['src/index.ts'],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      banner: { js: '#!/usr/bin/env node' },
      outfile: entry,
      logLevel: 'silent',
    });

    api = createServer((req, res) => {
      seen.push({ url: req.url ?? '', method: req.method ?? '', auth: req.headers.authorization });
      res.setHeader('Content-Type', 'application/json');
      if (req.headers.authorization !== `Bearer ${KEY}`) {
        res.statusCode = 401;
        res.end('{}');
      } else if (req.url?.startsWith('/categories')) {
        res.end(JSON.stringify([{ id: 'c1', userId: 'u1', type: 'EXPENSE', name: 'Alquiler', parentId: null }]));
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => api.close(resolve));
    rmSync(outDir, { recursive: true, force: true });
  });

  const connect = async (apiKey: string) => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: { PATH: process.env.PATH ?? '', ECONOMIA_URL: apiUrl, ECONOMIA_API_KEY: apiKey },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(transport);
    return client;
  };

  it('genera un único fichero, sin depender de node_modules', () => {
    expect(readdirSync(outDir)).toEqual(['index.js']);
  });

  it('arranca, anuncia las siete herramientas y responde consultas con la clave', async () => {
    const client = await connect(KEY);

    const { tools } = await client.listTools();
    expect(tools).toHaveLength(7);

    const result = await client.callTool({ name: 'listar_categorias', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse((result.content as Array<{ text: string }>)[0].text).categorias[0].nombre).toBe('Alquiler');
    await client.close();

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.method === 'GET' && r.auth === `Bearer ${KEY}`)).toBe(true);
  });

  it('con una clave que la API rechaza, la herramienta da un error claro', async () => {
    const client = await connect('eco_' + 'x'.repeat(43));

    const result = await client.callTool({ name: 'listar_categorias', arguments: {} });

    expect(result.isError).toBe(true);
    expect((result.content as Array<{ text: string }>)[0].text).toMatch(/revocado/);
    await client.close();
  });

  it('sin configuración, falla al arrancar con un mensaje por stderr y sin escribir en stdout', () => {
    const run = spawnSync(process.execPath, [entry], { env: { PATH: process.env.PATH }, encoding: 'utf8' });

    expect(run.status).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr).toMatch(/Falta configurar ECONOMIA_URL y ECONOMIA_API_KEY/);
  });
});
