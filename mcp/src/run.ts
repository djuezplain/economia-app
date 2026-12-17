import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { EconomiaClient } from './client';
import { ConfigError, loadConfig } from './config';
import { createServer } from './server';

/**
 * Arranca el servidor por stdio. Por stdout solo debe salir el protocolo MCP,
 * así que todo lo demás va a stderr. Devuelve el código de salida si no puede
 * arrancar (configuración incorrecta); si arranca, se queda escuchando.
 */
export async function run(env: Record<string, string | undefined> = process.env): Promise<number | null> {
  let config;
  try {
    config = loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`economia-mcp: ${err.message}\n`);
      return 1;
    }
    throw err;
  }

  await createServer(new EconomiaClient(config)).connect(new StdioServerTransport());
  return null;
}
