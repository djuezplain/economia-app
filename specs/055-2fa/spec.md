# Spec 055 — Verificación en dos pasos (2FA)

**Estado:** Aprobada
**Fase:** 1 de 4 (Spec → Plan → Tasks → Implementación)
**Basado en:** `docs/requisitos_app_economia.md` (RF-U9); es la spec "001-b" que la spec 001 dejó aplazada.

## Objetivo
Que quien consiga mi contraseña (o acceso a mi cuenta de Google) no pueda entrar en mis datos económicos sin tener además mi móvil. Es opcional: cada usuario decide si la activa.

## Historias

- **H1 — Activar.** En "Tu perfil" activo la verificación en dos pasos. Confirmo mi identidad, escaneo un QR con una app de autenticación (Google Authenticator, Microsoft Authenticator, Authy, 1Password…) o copio la clave a mano, e introduzco un primer código. Hasta que ese código es correcto, no queda activada.
- **H2 — Códigos de recuperación.** Al activarla recibo 10 códigos de un solo uso. Se muestran **una sola vez**, con opción de copiarlos o descargarlos. En el perfil veo cuántos me quedan y puedo generar otros, lo que anula los anteriores.
- **H3 — Entrar con contraseña.** Tras email y contraseña correctos se me pide el código de 6 dígitos. Sin él no hay sesión.
- **H4 — Entrar con Google.** Con la verificación activada, "Continuar con Google" también pide el código.
- **H5 — Sin el móvil.** En el paso del código puedo usar un código de recuperación, que deja de valer al usarlo.
- **H6 — Desactivar.** Puedo desactivarla desde el perfil confirmando mi identidad y con un código (de la app o de recuperación).
- **H7 — Recuperación sin móvil ni códigos.** Quien administra el servidor puede desactivar la verificación de una cuenta. No hay vía de autoservicio por email.

## Criterios

- La verificación solo se pide al iniciar sesión, no en cada renovación de una sesión ya abierta.
- "Confirmar mi identidad" es la contraseña; en cuentas solo de Google, haber iniciado sesión hace poco.
- El paso del código caduca a los 5 minutos; después hay que volver a empezar.
- Tras 5 códigos incorrectos se bloquea temporalmente la cuenta 15 minutos. Volver a introducir la contraseña no reinicia la cuenta de fallos.
- Un código ya usado no sirve una segunda vez.
- Restablecer la contraseña por email no desactiva la verificación.
- Activarla o desactivarla cierra todas mis sesiones y me avisa por email.
- Con la verificación activada, crear una clave de acceso (spec 053) pide un código. Las claves ya creadas siguen funcionando, y la pantalla de activación lo advierte.
- La clave secreta se guarda cifrada y los códigos de recuperación como huella no reversible. Ninguno aparece en registros ni en la exportación de datos.
- Activar, desactivar, usar un código de recuperación y fallar un código quedan en el registro de auditoría.
- Sin conexión no se puede activar, desactivar ni iniciar sesión.
- Borrar mi cuenta borra la clave secreta y los códigos.

## Fuera de alcance

- Códigos por SMS o email.
- Passkeys y llaves de seguridad físicas.
- "Recordar este dispositivo".
- Obligar a todos los usuarios a activarla.

## Preguntas abiertas

Entre paréntesis, lo que recoge este borrador.

1. ¿Con Google también se pide el código? (Sí. Si no, quien entre en tu correo salta la protección.)
2. ¿Sin "recordar este dispositivo" en la primera versión? (Sí; la sesión ya dura 30 días.)
3. ¿Basta con que el administrador recupere una cuenta sin móvil ni códigos? (Sí.)
4. ¿Activar o desactivar debe cerrar todas las sesiones, incluida la actual? (Sí, como al cambiar la contraseña.)
