# Tasks — Spec 056

**Estado:** Aprobadas
**Fase:** 3 de 4. Una tarea = como mucho un commit. Cada una se verifica sola y no rompe tests existentes.

## IP fiable
- [x] **T1 — Proxy de confianza.** `main.ts` lee `TRUSTED_PROXY`; se añade a `env.validation.ts` y `.env.example`. Criterio: sin la variable, un `X-Forwarded-For` falso no cambia `req.ip`; con ella, solo se acepta desde esa IP o subred.
- [ ] **T2 — Despliegue.** Subred e IP fija de `cloudflared` en `docker-compose.yml`; `deploy/README.md`. Criterio: `docker compose config` es válido; en la Pi, a través del túnel se registra la IP real, la cookie sigue siendo segura y un acceso directo al 3000 no puede falsear la IP.

## Registro y consulta
- [x] **T3 — Índice y acciones.** Migración 0040 y nuevos valores de `AuditAction`. Criterio: la migración se aplica sobre una base con datos.
- [x] **T4 — Consulta.** `GET /users/me/activity` con paginación. Criterio: e2e de aislamiento, paginación con la misma marca de tiempo, cursor ajeno (400) y rechazo con clave de acceso.
- [x] **T5 — Salida de datos.** `data_exported`, `drive_*` y `scheduled_export_*`. Criterio: e2e de cada evento; una operación fallida no lo registra.
- [x] **T6 — Entrada de datos.** `data_restored` y `data_imported`. Criterio: e2e de copia, Excel, acciones y Google Sheets; una importación de Sheets sin cambios no registra nada.
- [x] **T7 — Conservación.** `audit-retention.scheduler.ts`. Criterio: unitario; borra lo anterior a 12 meses, con y sin usuario, y conserva el resto.

## Frontend
- [x] **T8 — Sección del perfil.** `api/activity.ts` y `ActivitySection`. Criterio: tests de lista, cargar anteriores, vacío, error, acción desconocida y sin conexión.

## Cierre
- [ ] **T9 — Verificación.** README, tests, `tsc -b` y lint; revisión a escritorio y 375 px; repaso de `spec.md` historia por historia.

## Orden y dependencias
T1 → T2. T3 antes de T4, T5, T6 y T7. T8 depende de T4. T9 al final.

T1 y T2 se despliegan juntas: con T1 sola, a través del túnel se registraría la IP de `cloudflared` y la cookie dejaría de marcarse como segura.

**Requiere la Raspberry Pi:** la comprobación real de T2, antes de fusionar en `master`.

**Pendiente:** T2 (prueba en la Raspberry Pi; `docker compose config` ya es válido) y T9 queda abierta hasta entonces.
