# Plan 055 — Verificación en dos pasos (2FA)

**Estado:** Aprobado
**Fase:** 2 de 4
**Spec:** `spec.md` (aprobada)

## 1. Modelo de datos (una migración Drizzle)

Columnas nuevas en `users`:

| Columna | Uso |
|---|---|
| `totp_secret` (text, null) | Secreto cifrado |
| `totp_enabled_at` (timestamptz, null) | `null` = no activado, aunque haya secreto pendiente de confirmar |
| `totp_last_step` (bigint, null) | Último intervalo de 30 s aceptado, contra la reutilización |
| `mfa_failed_count` (int, 0) | Códigos incorrectos consecutivos |
| `mfa_locked_until` (timestamptz, null) | Bloqueo del segundo paso |

El bloqueo usa columnas propias: `login`, el login con Google y el reset de contraseña ponen a cero `failed_login_count` y `locked_until`, y no deben tocar estas.

Tablas nuevas, ambas con `ON DELETE CASCADE` sobre `users`:

- `mfa_recovery_codes`: `id`, `user_id`, `code_hash`, `used_at`, `created_at`.
- `mfa_challenges`: `id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`.

Se añade `MFA_CHANGED` al enum `session_revoked_reason`.

## 2. Criptografía y librerías

- TOTP con `otplib`: SHA-1, 6 dígitos, 30 s, tolerancia de ±1 intervalo (compatible con Google Authenticator).
- QR con `qrcode`, generado en el backend como data URL. El secreto no sale a ningún servicio externo.
- `common/secret-encryption.util.ts`: `encryptSecret`/`decryptSecret` reciben el nombre de la variable de entorno. Drive sigue con la suya; TOTP usa `TOTP_ENCRYPTION_KEY`.
- Códigos de recuperación: 10 caracteres base32 aleatorios, guardados como SHA-256 (`hashOpaqueToken`).
- Sin `TOTP_ENCRYPTION_KEY`, activar responde 503. Si falta y hay cuentas activadas, su login falla: nunca se salta el segundo paso.
- La variable se añade a `env.validation.ts`, `.env.example`, `docker-compose.yml` y `deploy/README.md`.

## 3. Login

`AuthService.login` y `loginWithGoogleProfile` terminan en un método común:

- Sin 2FA: como hoy.
- Con 2FA: crea un reto (token opaco, 5 min) y devuelve `{ mfaRequired: true, mfaToken }`. Sin sesión, sin cookie y sin `login_success`.

El `mfaToken` es opaco a propósito: un JWT con `sub` lo aceptaría `AuthGuard` como access token.

`POST /auth/2fa/verify { mfaToken, code }` (con `RateLimitGuard`):

1. Reto existente, sin usar y sin caducar.
2. Cuenta sin `mfa_locked_until` vigente.
3. `code` es un TOTP (6 dígitos) o un código de recuperación.
4. Si falla: incremento atómico del contador; al quinto, bloqueo de 15 min.
5. Si acierta: consumo atómico (`UPDATE … WHERE` sobre `totp_last_step`, `used_at` del código y `used_at` del reto), contador a cero, `issueForUser`, cookie y `login_success`.

Google redirige a `/oauth-callback#mfaToken=…` (fragmento, para que no llegue a registros de servidor).

Cambiar o restablecer la contraseña invalida los retos pendientes.

## 4. Gestión (`/users/me/2fa`, solo `AuthGuard`)

Estas rutas no se añaden a `api-key-routes.ts`.

| Ruta | Entrada | Efecto |
|---|---|---|
| `GET /` | — | `{ enabled, recoveryCodesLeft }` |
| `POST /setup` | identidad | Guarda un secreto pendiente; devuelve QR y clave |
| `POST /enable` | `code` | Activa, devuelve los 10 códigos, cierra sesiones y avisa por email |
| `POST /recovery-codes` | identidad, `code` | Sustituye los códigos |
| `POST /disable` | identidad, `code` | Borra secreto, códigos y retos, cierra sesiones y avisa por email |

- **Identidad:** `password`. En cuentas sin contraseña, el access token debe llevar `auth_time` de menos de 10 minutos. Ese campo solo se pone en un inicio de sesión real, no al refrescar; `AuthGuard` lo pasa en `request.user`.
- **Errores:** código o contraseña incorrectos devuelven **400**, no 401. `api/client.ts` reintenta tras un 401, así que un fallo contaría doble.
- Los fallos de estas rutas cuentan para el mismo bloqueo.
- `setup` se rechaza si ya está activado.
- Respuestas con `Cache-Control: no-store`.

**Claves de acceso:** `CreateApiKeyDto` admite `code`, obligatorio si hay 2FA.

**Auditoría:** `mfa_enabled`, `mfa_disabled`, `mfa_failed`, `mfa_recovery_used`.

**Exportación:** `toProfile` no incluye ningún campo nuevo, así que no hay cambios. Se cubre con un test.

## 5. Recuperación por el administrador

`backend/src/scripts/disable-2fa.ts`, que recibe el email:

```
docker compose exec backend node dist/scripts/disable-2fa.js <email>
```

Hace lo mismo que `disable`, incluidos auditoría y email, y quita el bloqueo. No se expone por HTTP.

## 6. Frontend

- `api/auth.ts`: la respuesta de login pasa a ser una unión; `verify2fa` con `skipAuthRetry`.
- `AuthContext.login` devuelve `mfaRequired` en lugar de abrir sesión.
- Componente `TwoFactorStep`, usado por `LoginPage` y `OAuthCallbackPage`. El `mfaToken` vive solo en memoria y se borra de la URL al leerlo.
- `TwoFactorSection` en `ProfilePage`. Tras activar, muestra los códigos **antes** de cerrar la sesión local.
- `ApiKeysSection`: campo de código si hay 2FA.

## 7. Pruebas

- Unitarias: verificación TOTP, tolerancia, reutilización y códigos de recuperación.
- E2E `auth-2fa.e2e-spec.ts`: login con y sin 2FA, Google, caducidad del reto, bloqueo (también tras volver a meter la contraseña), peticiones simultáneas con el mismo código, reset de contraseña, `mfaToken` rechazado como access token y aislamiento entre usuarios.
- Frontend: paso del código y sección del perfil.

## 8. Riesgos

- Perder `TOTP_ENCRYPTION_KEY` obliga a desactivar el 2FA con el script. Guárdala junto a las copias, pero separada de ellas.
- El 2FA depende de la hora del servidor: la Raspberry Pi necesita NTP.
- Tras activar, un access token ya emitido sigue valiendo hasta 15 minutos (mismo compromiso que el cambio de contraseña).
- El límite por IP es en memoria; el bloqueo por cuenta está en base de datos y no depende de él.
