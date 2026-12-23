# economia-app

App de gestión de economía personal. Monorepo con npm workspaces: `backend/` (NestJS, Drizzle, PostgreSQL), `frontend/` (React, Vite) y `mcp/` (servidor MCP de solo lectura).

## Metodología: Spec Driven Development

- Lee `specs/constitution.md` y la spec de la funcionalidad antes de tocar código. La constitution manda sobre este fichero.
- Cada funcionalidad avanza por Spec → Plan → Tasks → Implementación en `specs/NNN-nombre/`, con aprobación antes de pasar de fase.
- No se escribe código de producción sin una tarea de un `tasks.md` aprobado.
- Antes de numerar una spec nueva, revisa `specs/` y las ramas abiertas para no repetir número.
- Una tarea = como mucho un commit: `feat: descripción (spec NNN, T1)`.
- Si cambia el comportamiento, actualiza primero la spec.
- Una tarea está hecha cuando cumple su criterio y no rompe ningún test.

## Reglas que no se saltan

- Toda consulta de datos económicos filtra por el `user_id` del usuario autenticado, y se prueba con tests de aislamiento.
- Los cálculos financieros son funciones puras con tests unitarios.

## Comandos

Desde la raíz:

```bash
npm run dev:backend                      # http://localhost:3000
npm run dev:frontend                     # http://localhost:5173
npm run test                             # tests de los tres workspaces
npm run lint                             # backend y frontend
npm run test:e2e --workspace backend     # necesita PostgreSQL (economia_test)
npm run build --workspace frontend       # incluye la comprobación de tipos
npm run typecheck --workspace mcp
```

Migraciones, desde `backend/`: `npx drizzle-kit migrate`.

Puesta en marcha completa en `README.md`; despliegue en la Raspberry Pi en `deploy/README.md`.
