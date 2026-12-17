import type { McpConfig } from './config';

/** Error con un mensaje listo para mostrar al usuario (en español, sin detalles internos). */
export class EconomiaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'EconomiaError';
  }
}

export interface ClientOptions {
  /** Para tests: sustituye a `fetch`. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  totalItems: number;
}

export type Query = Record<string, string | number | boolean | undefined>;

const DEFAULT_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 200;
/** Tope de páginas por consulta: 25 x 200 = 5.000 filas. Pasarse es un error, nunca un resultado recortado. */
export const MAX_PAGES = 25;

/**
 * Cliente de solo lectura de la API (spec 053, plan.md §5). Solo hace `GET`.
 * Cualquier fallo se traduce a un `EconomiaError` y no se devuelve nada a medias.
 */
export class EconomiaClient {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: McpConfig,
    options: ClientOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async get<T>(path: string, query: Query = {}): Promise<T> {
    const url = new URL(`${this.config.baseUrl}${path}`);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.config.apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new EconomiaError(`La API no ha respondido en ${Math.round(this.timeoutMs / 1000)} segundos. Inténtalo de nuevo.`);
      }
      throw new EconomiaError(`No se ha podido conectar con la API (${this.config.baseUrl}). Comprueba ECONOMIA_URL y tu conexión.`);
    }

    if (!response.ok) throw toApiError(response);

    try {
      return (await response.json()) as T;
    } catch {
      throw new EconomiaError('La API ha devuelto una respuesta que no se puede leer.', response.status);
    }
  }

  /**
   * Recorre todas las páginas de un listado paginado (`items`, `page`,
   * `limit`, `totalItems`). Si una página falla, o el listado pasa de
   * `MAX_PAGES`, lanza un error: no se devuelven resultados parciales.
   */
  async getAll<T>(path: string, query: Query = {}): Promise<T[]> {
    const all: T[] = [];
    let totalItems = Infinity;

    for (let page = 1; all.length < totalItems; page++) {
      if (page > MAX_PAGES) {
        throw new EconomiaError(
          `Hay demasiados resultados (más de ${MAX_PAGES * PAGE_SIZE}). Acota la consulta, por ejemplo con un rango de fechas.`,
        );
      }
      const result = await this.get<Page<T>>(path, { ...query, page, limit: PAGE_SIZE });
      if (!Array.isArray(result.items)) throw new EconomiaError('La API ha devuelto un listado con un formato inesperado.');
      all.push(...result.items);
      totalItems = result.totalItems;
      if (result.items.length === 0) break;
    }
    return all;
  }
}

function toApiError(response: Response): EconomiaError {
  const { status } = response;
  if (status === 401) {
    return new EconomiaError('La clave de acceso no es válida, ha caducado o se ha revocado. Crea otra en Tu perfil y actualiza ECONOMIA_API_KEY.', status);
  }
  if (status === 403) {
    return new EconomiaError('La clave no permite esta consulta: es de solo lectura y solo puede ver datos económicos. Si tu cuenta está deshabilitada, tampoco funcionará.', status);
  }
  if (status === 404) {
    return new EconomiaError('La API no ha encontrado lo que se pedía.', status);
  }
  if (status === 429) {
    const wait = Number(response.headers.get('Retry-After'));
    const hint = Number.isFinite(wait) && wait > 0 ? ` Vuelve a intentarlo en ${Math.ceil(wait)} segundos.` : ' Espera un minuto.';
    return new EconomiaError(`Se ha superado el límite de 60 consultas por minuto de la clave.${hint}`, status);
  }
  if (status >= 500) {
    return new EconomiaError(`La API ha tenido un error interno (${status}). Inténtalo de nuevo más tarde.`, status);
  }
  return new EconomiaError(`La API ha rechazado la consulta (${status}).`, status);
}
