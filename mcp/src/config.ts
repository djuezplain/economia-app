/** Spec 053 H4: el servidor MCP se configura solo con variables de entorno. */
export interface McpConfig {
  /** URL base de la API, sin barra final. */
  baseUrl: string;
  apiKey: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Lee `ECONOMIA_URL` y `ECONOMIA_API_KEY`. Si falta o no es válida alguna,
 * lanza un `ConfigError` en español para que el servidor falle al arrancar con
 * un mensaje claro, en vez de fallar más tarde en cada consulta.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): McpConfig {
  const rawUrl = env.ECONOMIA_URL?.trim();
  const apiKey = env.ECONOMIA_API_KEY?.trim();

  const missing = [!rawUrl && 'ECONOMIA_URL', !apiKey && 'ECONOMIA_API_KEY'].filter(Boolean);
  if (missing.length > 0) {
    throw new ConfigError(
      `Falta configurar ${missing.join(' y ')}. Indica la URL de la API y tu clave de acceso (se crea en Tu perfil) en la configuración del servidor.`,
    );
  }

  let url: URL;
  try {
    url = new URL(rawUrl as string);
  } catch {
    throw new ConfigError('ECONOMIA_URL no es una URL válida. Ejemplo: https://mi-api.example.com');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ConfigError('ECONOMIA_URL debe empezar por http:// o https://.');
  }
  if (!(apiKey as string).startsWith('eco_')) {
    throw new ConfigError('ECONOMIA_API_KEY no parece una clave de acceso: tiene que empezar por «eco_». Créala en Tu perfil.');
  }

  return { baseUrl: url.toString().replace(/\/+$/, ''), apiKey: apiKey as string };
}
