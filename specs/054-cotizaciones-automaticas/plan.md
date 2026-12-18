# Plan 054 — Cotizaciones automáticas

**Spec:** [spec.md](spec.md) · **Fase:** 2 de 4

## 1. Modelo de datos (migración `0037`)

| Tabla | Cambio |
|---|---|
| `stocks`, `funds`, `cryptos` | `quote_symbol varchar(32)` y `quote_name varchar(200)`, ambas nulas (`null` = sin vincular) |
| `stock_valuations`, `fund_valuations`, `crypto_valuations` | `source varchar(6) not null default 'MANUAL'` (`MANUAL` / `AUTO`) |
| `stock_valuations`, `fund_valuations` | `price_per_share` pasa de `numeric(12,2)` a `numeric(18,8)` |
| Las tres de valoraciones | índice único parcial (posición, `date`) `where source = 'AUTO'` |

Columnas en las tablas existentes en vez de una tabla de vínculos: la relación es 1 a 1 y la exportación, importación y borrado de cuenta ya recorren esas tablas. Se verifica con un test de ida y vuelta.

**Efecto del cambio de precisión:** Postgres devolverá `"28.50000000"`. Hay que formatear el precio en todos los sitios donde hoy se pinta o se precarga en un formulario (mínimo 2 decimales, sin ceros sobrantes), incluida la exportación CSV del detalle de acción. Los DTO de valoración de acciones y fondos pasan a admitir 8 decimales; sin eso, editar una valoración automática fallaría.

## 2. Backend: módulo `quotes`

- `quote-source.ts`: interfaz `QuoteSource` con `search(query)`, `latest(symbol)` y `fxToEur(currency, date)`. Es el punto de sustitución si Yahoo deja de funcionar.
- `yahoo-quote-source.ts`: implementación con `fetch` nativo, sin dependencias nuevas.
  - Búsqueda: `/v1/finance/search`, filtrada por tipo (`EQUITY`/`ETF` para acciones, `MUTUALFUND`/`ETF` para fondos, `CRYPTOCURRENCY` para cripto).
  - Precio: `/v8/finance/chart/{symbol}`. La fecha es la de `regularMarketTime` en la zona horaria de la bolsa.
  - Cambio: `/v8/finance/chart/EUR{divisa}=X` con los últimos días; se toma el de la fecha del precio o el anterior más cercano.
  - Seguridad: host fijo, símbolo validado (`^[A-Z0-9.\-=^]{1,32}$`), timeout de 10 s, peticiones en serie.
- `quotes.calculations.ts` (funciones puras, con `decimal.js`): unidades menores (`GBp`, `ZAc`, `ILA` ÷ 100), conversión a euros con 8 decimales y elección del tipo de cambio.
- `quotes.service.ts`: `refreshUser(userId)`, usado por el botón y por la tarea diaria.
  1. Posiciones vinculadas con unidades en cartera (compras − ventas > 0; en cripto, compras).
  2. Un precio por símbolo, reutilizado en la misma pasada.
  3. Si ya hay cualquier valoración en esa posición y fecha, se omite. Si no, se inserta con `AUTO` (`onConflictDoNothing` cubre botón y tarea a la vez).
  4. Los fallos se recogen por posición y no detienen el resto.
- `quotes.scheduler.ts`: `@Cron('30 23 * * *', { timeZone: 'Europe/Madrid' })`, después del cierre de EE. UU., solo usuarios `ACTIVE`. Mismo patrón que `ScheduledExportsScheduler`.

## 3. Endpoints

Todos con `AuthGuard` y `RequireActiveUserGuard`; `:kind` es `stocks`, `funds` o `cryptos`.

| Método | Ruta | Para |
|---|---|---|
| `GET` | `/quotes/search?q=&kind=` | buscar |
| `GET` | `/quotes/preview?symbol=` | precio en euros antes de vincular |
| `PUT` / `DELETE` | `/quotes/links/:kind/:id` | vincular o quitar (404 si la posición no es propia) |
| `POST` | `/quotes/refresh` | «Actualizar ahora» |

Con límite de frecuencia: `refresh` 3 cada 10 min; `search` y `preview` 30 por minuto.

Los `update` de las tres valoraciones ponen `source = 'MANUAL'`. El cliente no puede enviar `source`.

## 4. Frontend

- `api/quotes.ts` y un componente `QuoteLink` (buscar, previsualizar, vincular, quitar, fecha del último precio y aviso de más de 7 días), usado en las tres secciones de `WealthPage` y en `StockDetailPage`.
- Botón «Actualizar cotizaciones» en `WealthPage` con el resumen de actualizadas y fallidas.
- Marca «auto» en los historiales de valoraciones.
- Sin conexión (spec 011), buscar, vincular y actualizar quedan deshabilitados.

## 5. Pruebas

- Unitarias: conversión, peniques, tipo de cambio ausente y lectura de respuestas de Yahoo guardadas como fixtures.
- Servicio y e2e con un `QuoteSource` falso: sin duplicados, no pisar manuales, fallo parcial, aislamiento entre usuarios, ida y vuelta de exportación e importación.
- Ningún test sale a internet.

## 6. Casos límite

- Fondo que publica el valor liquidativo con retraso: se guarda con su fecha real en la pasada siguiente.
- Si el servidor está apagado a las 23:30, ese día queda sin valoración; el botón recupera solo el último precio.
- Cripto cotiza a diario: genera una valoración cada día, también en fin de semana.
