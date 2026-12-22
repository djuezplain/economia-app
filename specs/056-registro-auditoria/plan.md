# Plan 056 — Actividad de la cuenta (registro de auditoría)

**Estado:** Aprobado
**Fase:** 2 de 4
**Spec:** `spec.md` (aprobada)

## 1. Modelo de datos (una migración Drizzle, 0040)

`audit_logs` no cambia de columnas. Se añade el índice `(user_id, created_at DESC, id DESC)` para el listado.

## 2. Eventos nuevos

Se añaden a `AuditAction`. Se registran solo cuando la operación ha tenido éxito, salvo la descarga, que se registra al empezar (una descarga a medias ya ha sacado datos).

| Acción | Dónde se registra |
|---|---|
| `data_exported` | `ProfileController`: `GET export` y `GET export/archive` |
| `drive_exported` | `GoogleDriveService.exportToDrive` (cubre la manual y la programada) |
| `drive_connected` | `GoogleDriveOAuthController.callback` |
| `drive_disconnected` | `GoogleDriveController.disconnect` |
| `scheduled_export_changed` | `ScheduledExportsController.save` |
| `scheduled_export_disabled` | `ScheduledExportsController.disable` |
| `data_restored` | `DataImportController.confirm` |
| `data_imported` | `confirm` de Excel y de acciones; `GoogleSheetsImportService.executeImport` |

- La importación de Google Sheets, que se repite cada 4 horas, solo se registra si ha creado o actualizado algún movimiento.
- Los eventos de procesos programados no llevan IP.
- La exportación programada a carpeta local no genera un evento por ejecución: queda registrado el cambio de configuración.
- Importar un ticket suelto (`receipt-import`) no es una importación en bloque y no se registra.
- Cada módulo que registra importa `AuditModule`.

## 3. Consulta

`GET /users/me/activity?before=<id>`, en un `ActivityController` del `UsersModule`, solo con `AuthGuard` (como sesiones).

Respuesta: `{ events: [{ id, action, ipAddress, createdAt }], hasMore }`, 50 por página.

- Filtra siempre por el `user_id` autenticado.
- El cursor es el `id` del último evento recibido; el servidor busca su `(created_at, id)` entre los del propio usuario. Un `id` ajeno o inexistente da 400. Así no se pierden eventos con la misma marca de tiempo.
- No se añade a `API_KEY_READABLE_PREFIXES`, así que las claves de acceso reciben un rechazo sin tocar nada.
- No hay rutas de escritura ni de borrado.

## 4. Conservación

`audit-retention.scheduler.ts` en `AuditModule`, con `@Cron('0 4 * * *', { timeZone: 'Europe/Madrid' })`: borra los eventos de más de 12 meses, incluidos los que no tienen usuario.

## 5. IP fiable

**Problema actual:** `main.ts` tiene `trust proxy = true` y el puerto 3000 está expuesto directamente. Cualquier cliente puede enviar `X-Forwarded-For` y elegir la IP que se guarda. Afecta también al límite de peticiones por IP.

**Solución:**

- `main.ts` lee `TRUSTED_PROXY` (IP o subred). Sin la variable, no se confía en ninguna cabecera.
- `docker-compose.yml` fija una subred y una IP para `cloudflared`, y pasa esa IP como `TRUSTED_PROXY`. Sin el túnel, nadie usa esa IP.
- Se añade la variable a `env.validation.ts`, `.env.example` y `deploy/README.md`.
- La cookie de sesión depende de `req.secure`: hay que comprobar que a través del túnel sigue marcándose como segura.

## 6. Frontend

- `api/activity.ts` y un componente `ActivitySection` en `ProfilePage`, debajo de la verificación en dos pasos.
- Descripciones en castellano por acción; una acción desconocida se muestra como "Otro evento".
- Fecha y hora con el `locale` del perfil.
- Lista con altura limitada y botón "Cargar anteriores".
- Sin conexión (`useConnectivity`), un aviso en lugar de la lista.

## 7. Pruebas

- E2E `activity.e2e-spec.ts`: aislamiento entre usuarios, paginación (también con la misma marca de tiempo), cursor ajeno, rechazo con clave de acceso, cada evento nuevo y que una operación fallida no lo registra.
- Unitarias: corte de los 12 meses y lectura de `TRUSTED_PROXY`, incluido un `X-Forwarded-For` falso.
- Frontend: lista, cargar anteriores, vacío, error y sin conexión.

## 8. Riesgos

- El registro es *best-effort*: si la escritura falla, falta el evento y solo queda en el log del servidor.
- Los eventos anteriores a esta spec no incluyen exportaciones ni importaciones.
- Las IP ya guardadas pueden no ser fiables.
- Cambiar la red de `docker-compose` obliga a recrear los contenedores al actualizar la Raspberry Pi; hay que probarlo, porque la actualización es automática desde `master`.
