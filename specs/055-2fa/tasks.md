# Tasks — Spec 055

**Fase:** 3 de 4. Una tarea = como mucho un commit. Cada una se verifica sola y no rompe tests existentes.

## Base
- [x] **T1 — Modelo de datos.** Columnas nuevas en `users`, tablas `mfa_recovery_codes` y `mfa_challenges`, `MFA_CHANGED` en el enum (también en `SessionRevokedReason`). Criterio: la migración se aplica sobre una base con datos y borrar un usuario borra sus códigos y retos.
- [x] **T2 — Cifrado con clave propia.** `encryptSecret`/`decryptSecret` reciben el nombre de la variable; `TOTP_ENCRYPTION_KEY` en `env.validation.ts`, `.env.example`, `docker-compose.yml` y `deploy/README.md`. Criterio: Drive sigue igual; con una clave no se descifra lo cifrado con la otra.
- [x] **T3 — Funciones TOTP y códigos de recuperación.** `otplib`, verificación que devuelve el intervalo aceptado, generación y huella de códigos. Criterio: unitarios con un vector conocido, tolerancia de ±1 intervalo y rechazo de un intervalo ya usado.

## Backend
- [x] **T4 — Verificación y bloqueo.** `MfaService`: comprobar un código (TOTP o recuperación), consumo atómico, contador, bloqueo de 15 min y auditoría. Criterio: el quinto fallo bloquea; dos peticiones simultáneas con el mismo código solo aceptan una.
- [x] **T5 — Estado y activación.** `GET /users/me/2fa`, `setup` y `enable`, con confirmación por contraseña o `auth_time`, QR, cierre de sesiones y email. Criterio: e2e; sin código correcto no se activa; sin clave de cifrado da 503; un token refrescado no vale como identidad en cuentas solo de Google.
- [x] **T6 — Login con segundo paso.** Retos, `POST /auth/2fa/verify`, login con contraseña y con Google. Criterio: e2e sin cookie ni sesión antes del código; reto caducado o usado rechazado; `mfaToken` no sirve como access token; volver a meter la contraseña no reinicia los fallos.
- [x] **T7 — Retos y contraseña.** Cambiar o restablecer la contraseña invalida los retos pendientes y no desactiva el 2FA ni quita su bloqueo. Criterio: e2e de ambos casos.
- [x] **T8 — Desactivar y regenerar códigos.** `disable` y `recovery-codes`. Criterio: e2e; errores con 400; los códigos anteriores dejan de valer; un usuario no afecta a otro.
- [x] **T9 — Claves de acceso y exportación.** `code` obligatorio al crear una clave con 2FA. Criterio: e2e; las claves ya creadas siguen funcionando, no llegan a `/users/me/2fa` y la exportación no incluye datos de 2FA.
- [x] **T10 — Script del administrador.** `scripts/disable-2fa.ts`. Criterio: desactiva y quita el bloqueo, audita y avisa; un email inexistente da error claro.

## Frontend
- [x] **T11 — Paso del código.** `api/auth.ts`, `AuthContext`, `TwoFactorStep` en `LoginPage` y `OAuthCallbackPage`. Criterio: tests de ambos caminos, código erróneo, reto caducado y sin conexión; el `mfaToken` desaparece de la URL.
- [x] **T12 — Sección del perfil.** `TwoFactorSection`: activar, ver y descargar códigos, regenerar y desactivar. Criterio: los códigos se ven antes de cerrar la sesión local; aviso sobre las claves existentes.
- [x] **T13 — Claves de acceso.** Campo de código en `ApiKeysSection`. Criterio: tests con y sin 2FA.

## Cierre
- [ ] **T14 — Documentación y verificación.** README y `deploy/README.md` (clave, NTP, script). Tests, `tsc -b` y lint; prueba real con Google Authenticator; revisión a escritorio y 375 px; repaso de `spec.md` historia por historia.

## Orden y dependencias
T1, T2 y T3 primero. T4 depende de ellas. T5 → T6 → T7. T8, T9 y T10 dependen de T5. T11 depende de T6; T12 de T5 y T8; T13 de T9. T14 al final.

El 2FA no debe desplegarse hasta completar T6: entre T5 y T6 se puede activar pero el login aún no lo exige.

**Pendiente de T14:** prueba con Google Authenticator en un móvil real y login con Google contra credenciales reales.
