# Plan — Spec 053

**Fase:** 2 de 4.

## Decisiones sobre las preguntas abiertas de la spec
Hasta que se indique otra cosa: caducidades de 30 días, 90 días y 1 año (sin «sin caducidad»); máximo 5 claves activas; los movimientos recurrentes entran en la consulta.

## Visión general
Tres piezas:
1. **Backend:** tabla de claves, gestión desde el perfil y un camino de autenticación por clave, solo lectura y con lista cerrada de rutas.
2. **Frontend:** sección en «Tu perfil» para crear, ver y revocar claves.
3. **Servidor MCP** nuevo (`mcp/`, workspace del monorepo), que se ejecuta **en la máquina del usuario** por stdio, junto a Claude Desktop o Claude Code, y llama a la API de la app con la clave. No requiere cambios de despliegue.

## 1. Modelo de datos (migración 0036)
Tabla `api_keys`:
- `id` (uuid), `user_id` (FK a `users`, `ON DELETE CASCADE`: borrar la cuenta borra las claves).
- `name` (1–60 caracteres), `key_hash` (sha-256 en hexadecimal, único), `last4` (para reconocerla en la lista).
- `expires_at`, `last_used_at` (nullable), `revoked_at` (nullable), `created_at`.

La clave es `eco_` + 32 bytes aleatorios en base64url. Al tener entropía alta, sha-256 basta (argon2 se reserva para contraseñas) y permite buscar por hash en una consulta. Nunca se guarda ni se registra en claro; solo se devuelve en la respuesta de creación.

## 2. Endpoints de gestión (solo con sesión normal, nunca con clave)
`/users/me/api-keys`:
- `POST` `{ name, expiresInDays: 30 | 90 | 365 }` → 201 con la clave completa una sola vez. 409 si ya hay 5 activas (no revocadas ni caducadas).
- `GET` → lista con `id`, `name`, `last4`, `createdAt`, `expiresAt`, `lastUsedAt`, `status` (`active` | `expired` | `revoked`).
- `DELETE /:id` → marca `revoked_at`; 404 si no es del usuario (misma respuesta que si no existe).

Todas filtran por `user_id` del usuario autenticado. Auditoría con `api_key_created` y `api_key_revoked` (el tipo `AuditAction` crece; la columna es `varchar`, sin migración).

## 3. Autenticación por clave en `AuthGuard`
Si el `Bearer` empieza por `eco_`:
1. Se calcula el hash y se busca la clave; se rechaza (401, mensaje genérico) si no existe, está revocada, caducada o el usuario no existe.
2. **Fail-closed:** solo se permite `GET` sobre una **lista cerrada de rutas** (constante en un único archivo, con test que la fija): `transactions`, `categories`, `dashboard`, `expense-budgets`, `savings-goals`, `goals-progress`, `recurring-transactions`, y las listas de patrimonio (`bank-accounts`, `bank-account-balances`, `cash-holdings`, `cash-balances`, `stocks`, `stock-*`, `funds`, `fund-*`, `cryptos`, `crypto-*`, `vehicles`, `vehicle-valuations`, `pension-plans`, `pension-plan-*`). Cualquier otra ruta o método → 403. Quedan fuera `auth`, `users/me` (perfil, sesiones, claves), `data-import`, copia de seguridad, `scheduled-exports`, `drive`, `receipts`, `shopping-lists`, importaciones y todo lo que escribe.
3. Se deja `request.user` como hoy, más `request.apiKeyId`, así `RequireActiveUserGuard` sigue aplicando y una cuenta deshabilitada deja de funcionar al instante.
4. `last_used_at` se actualiza como mucho una vez por minuto. El primer uso queda en auditoría (`api_key_first_used`).
5. **Límite de peticiones:** 60 por minuto y clave, en memoria (ventana fija) → 429 con `Retry-After`. Es suficiente porque el despliegue tiene un único proceso de backend; si algún día hay varios, habrá que moverlo a la base de datos.

## 4. Frontend
- `api/api-keys.ts` con `listApiKeys`, `createApiKey`, `revokeApiKey`.
- Componente `ApiKeysSection` dentro de `ProfilePage`: formulario (nombre y caducidad), la clave recién creada en un bloque con botón de copiar y aviso de que no se volverá a ver, tabla de claves con estado y botón «Revocar» con confirmación, aviso de privacidad y bloque «Cómo conectar» con la configuración de Claude Desktop y de Claude Code (con `eco_TU_CLAVE` como marcador).
- Al cerrar o recargar, la clave completa desaparece (no se guarda en `localStorage`).

## 5. Servidor MCP (`mcp/`)
- Paquete `economia-mcp`, TypeScript estricto, `@modelcontextprotocol/sdk` y `zod`, transporte stdio. Configuración por variables de entorno `ECONOMIA_URL` y `ECONOMIA_API_KEY`; si falta alguna, falla al arrancar con un mensaje claro.
- Herramientas (descripciones en español):
  - `resumen_patrimonio`: total, liquidez y reparto por categoría a hoy.
  - `listar_movimientos`: filtros `dateFrom`, `dateTo`, `type`, `categoryId`, `q`, `page`; máximo 100 por llamada, con total y página siguiente.
  - `flujo_de_caja`: media mensual y serie por mes y año.
  - `posiciones_inversion`: por categoría, con invertido, valor actual, plusvalía, dividendos y fecha de adquisición.
  - `listar_categorias`, `presupuestos_y_objetivos`, `movimientos_recurrentes`.
- **Los cálculos no se duplican.** `resumen_patrimonio`, `flujo_de_caja` y `posiciones_inversion` reutilizan las funciones puras del frontend (`report.calculations.ts`, `wealth-evolution.calculations.ts`, `stock-shared.ts`): solo importan `decimal.js` y tipos, así que se empaquetan con esbuild al compilar el MCP. Así se cumple el criterio de que las cifras coinciden con el informe. **Primera tarea = comprobar esto con un prototipo**; si diera problemas, esas funciones pasan a un paquete `shared/` que usan ambos.
- Los números de cuenta salen enmascarados con la misma función del informe.
- Errores: 401/403/429 y fallos de red se traducen a mensajes claros; nunca se devuelve un resultado parcial.
- Distribución: `npm run build --workspace mcp` genera un único `dist/index.js`; el README explica el `command`/`args` para Claude Desktop y Claude Code.

## 6. Pruebas
- **Backend e2e:** ciclo de vida de la clave (crear, listar, usar, revocar), caducada y revocada rechazadas, usuario deshabilitado rechazado, límite de 5, **aislamiento entre usuarios** (no ver, usar ni revocar claves ajenas), clave sin acceso a rutas de escritura, de cuenta, de copia de seguridad ni a las no listadas, hash guardado y clave en claro ausente de la base y de los registros, auditoría, límite de peticiones, borrado en cascada al eliminar la cuenta.
- **Backend unitario:** generación y comparación de claves, ventana del límite, lista de rutas permitidas.
- **Frontend:** crear y copiar, aviso de «solo se muestra una vez», revocar con confirmación, estados.
- **MCP:** cada herramienta contra una API simulada; igualdad de cifras con las funciones del informe; errores.
- La copia de seguridad no incluye `api_keys` (no se añade a `ECONOMIC_DATA`), con test que lo fija.

## Casos límite
- Dos claves con el mismo nombre: permitido.
- Reloj: la caducidad se evalúa en el servidor.
- Respuesta de creación con `Cache-Control: no-store`.
- Una clave filtrada se revoca desde el perfil y deja de funcionar al instante; no hay forma de «rotarla» sin crear otra.
- Si el usuario cambia la contraseña, las claves siguen vivas (son independientes de las sesiones); el aviso de la pantalla lo dice.

## Riesgos
- Lo que Claude lee sale a un servicio externo: queda dicho en la pantalla y en el README.
- Ampliar después la lista de rutas permitidas (o añadir escritura) es una decisión de seguridad: exige tocar la constante, su test y una spec.
