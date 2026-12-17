# Tasks — Spec 053

**Fase:** 3 de 4. Una tarea = como mucho un commit o PR. Orden pensado para que cada una se pueda verificar sola.

## Prototipo
- **T1 — Prototipo de los cálculos compartidos.** Crear el workspace `mcp/` vacío (TypeScript estricto, esbuild) y comprobar que se empaquetan `report.calculations.ts`, `wealth-evolution.calculations.ts` y `stock-shared.ts` del frontend. Criterio: un test del paquete llama a `buildWealthSummary` con datos de ejemplo y devuelve las mismas cifras que el test del frontend. Si no se puede, se decide aquí pasarlas a `shared/` y se ajusta el plan antes de seguir.

## Backend
- **T2 — Tabla y migración.** `api_keys` en el esquema, migración 0036 y borrado en cascada con el usuario. Criterio: la migración se aplica sobre una base limpia y sobre una con datos; `api_keys` no aparece en la copia de seguridad (test que lo fija).
- **T3 — Servicio de claves.** Generar `eco_` + 32 bytes en base64url, guardar sha-256 y `last4`, listar con estado, revocar, tope de 5 activas. Tests unitarios (formato, hash, estados `active`/`expired`/`revoked`, tope). Todo filtrado por `user_id`.
- **T4 — Endpoints `/users/me/api-keys`.** `POST` (201, `Cache-Control: no-store`), `GET`, `DELETE /:id`, con `AuthGuard` + `RequireActiveUserGuard` y DTO validado (`name` 1–60, `expiresInDays` ∈ {30, 90, 365}). Auditoría `api_key_created` y `api_key_revoked`. Tests e2e: ciclo de vida, 409 al sexto, **otro usuario no ve ni revoca la clave (404)**, clave en claro ausente de la base y de la auditoría.
- **T5 — Autenticación por clave en `AuthGuard`.** Camino `eco_`: rechazo de claves inexistentes, revocadas o caducadas y de usuarios inexistentes; `request.apiKeyId`; `last_used_at` como mucho una vez por minuto; auditoría `api_key_first_used`. Test unitario del guard y e2e con usuario deshabilitado (rechazado al instante).
- **T6 — Solo lectura y lista cerrada de rutas.** Constante única con las rutas permitidas, solo `GET`, fail-closed. Tests: cada ruta permitida responde; escritura, `users/me`, `auth`, copia de seguridad, importaciones, `receipts`, `drive` y una ruta nueva no listada dan 403; un test fija el contenido de la lista para que ampliarla sea una decisión explícita.
- **T7 — Límite de peticiones.** 60 por minuto y clave, ventana fija en memoria, 429 con `Retry-After`. Tests unitarios de la ventana y e2e con la 61.ª petición.
- **T8 — Pruebas de aislamiento.** Dos usuarios con datos distintos: cada clave solo ve los suyos en todas las rutas permitidas (transacciones, patrimonio, presupuestos, objetivos, recurrentes). Borrar la cuenta elimina sus claves.

## Frontend
- **T9 — API y sección en el perfil.** `api/api-keys.ts` y `ApiKeysSection` en `ProfilePage`: formulario, clave recién creada con copiar y aviso de «solo se muestra una vez», tabla con estado y último uso, revocar con confirmación, aviso de privacidad. La clave no se guarda en `localStorage` y desaparece al recargar. Tests de página.
- **T10 — Bloque «Cómo conectar».** Configuración de Claude Desktop y de Claude Code con `eco_TU_CLAVE` como marcador, copiable. Test de que no incluye ninguna clave real.

## Servidor MCP
- **T11 — Cliente y errores.** Lectura de `ECONOMIA_URL` y `ECONOMIA_API_KEY` (falla al arrancar si faltan), cliente HTTP con paginación acotada y traducción de 401, 403, 429 y fallos de red a mensajes claros, sin resultados parciales. Tests con API simulada.
- **T12 — Herramientas de patrimonio.** `resumen_patrimonio` y `posiciones_inversion`, con los cálculos reutilizados y los números de cuenta enmascarados. Criterio: mismas cifras que el informe con los mismos datos.
- **T13 — Herramientas de movimientos y flujo.** `listar_movimientos` (máximo 100 por llamada, total y página siguiente) y `flujo_de_caja` (media mensual y serie por mes y año). Criterio: coincide con la media mensual y las tablas del informe.
- **T14 — Herramientas restantes.** `listar_categorias`, `presupuestos_y_objetivos` y `movimientos_recurrentes`.
- **T15 — Empaquetado y README.** `npm run build --workspace mcp` genera un único `dist/index.js`; README con la configuración para Claude Desktop y Claude Code y el aviso de privacidad.

## Cierre
- **T16 — Verificación de extremo a extremo.** Tests, tipos y lint de los tres workspaces; backend arrancado con una base temporal, clave creada desde el perfil y consultas reales con el servidor MCP; revisión visual de la sección del perfil a escritorio y 375 px.

## Orden y dependencias
T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 (backend). T9 y T10 dependen de T4. T11–T14 dependen de T6, y T12–T13 también de T1. T15 y T16 al final.
