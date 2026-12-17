# Spec 053 — Acceso de Claude a mis datos (solo lectura)

**Fase:** 1 de 4

## Objetivo
Poder preguntar a Claude por mi economía desde Claude Desktop o Claude Code, sin exportar ni copiar datos a mano. Esta spec cubre solo la **consulta**; automatizar la entrada de datos (escritura) queda para una spec posterior, una vez probada la consulta.

## Historias
- **H1 — Claves de acceso.** En "Tu perfil" hay una sección "Acceso de Claude y otras herramientas" donde creo una clave con un nombre (por ejemplo "Claude Desktop") y una caducidad a elegir (30 días, 90 días, 1 año). La clave se muestra completa **una sola vez**, con botón de copiar y un aviso de que no se podrá volver a ver.
- **H2 — Gestionar claves.** Veo la lista de mis claves con nombre, fecha de creación, caducidad y último uso (nunca guardo ni muestro la clave completa). Puedo revocar cualquiera y deja de funcionar al instante. Como mucho tengo 5 claves activas.
- **H3 — Solo lectura.** Una clave puede consultar mis datos económicos, pero no crear, cambiar ni borrar nada. Tampoco puede acceder a mi cuenta (perfil, contraseña, sesiones, claves), ni exportar la copia de seguridad ni importar datos.
- **H4 — Servidor para Claude.** Un servidor MCP que se instala con una configuración de pocas líneas (la URL de la app y la clave) y ofrece a Claude estas consultas:
  - Resumen de patrimonio a hoy: total, liquidez, reparto por categoría.
  - Movimientos con filtros por fechas, categoría, tipo e importe.
  - Flujo de caja: ingresos, gastos y ahorro por mes y año, y media mensual.
  - Posiciones de inversión: invertido, valor actual, plusvalía, dividendos y fecha de adquisición.
  - Categorías, presupuestos y objetivos de ahorro.
- **H5 — Instrucciones.** La misma pantalla de claves explica cómo conectar Claude Desktop y Claude Code, con la configuración lista para copiar (sin incluir la clave ya creada).

## Criterios
- Las cifras que devuelve Claude coinciden con las de "Resumen Patrimonio" y del informe para el asesor.
- Una clave solo ve los datos de su propietario; un usuario nunca puede usar, listar ni revocar claves de otro.
- Una clave caducada, revocada o de una cuenta deshabilitada es rechazada.
- Las claves se guardan solo como huella no reversible; la clave completa no vuelve a mostrarse ni aparece en registros.
- Crear, revocar y usar una clave por primera vez queda en el registro de auditoría, y cada clave tiene un límite de peticiones por minuto.
- Borrar mi cuenta borra mis claves; la copia de seguridad no las incluye.
- Si la app no responde o la clave no es válida, Claude recibe un error claro, no datos parciales.
- Los números de cuenta bancaria salen enmascarados (solo los 4 últimos dígitos), igual que en el informe.

## Fuera de alcance
- Escritura: registrar movimientos, valoraciones o compras (spec posterior).
- Tickets, facturas y sus documentos, y copia de seguridad.
- Inicio de sesión con OAuth, compartir claves entre usuarios o claves con permisos por sección.

## Aviso de privacidad
Lo que Claude consulta sale de la app hacia el servicio de IA que uses. La pantalla de claves lo indica y recomienda caducidades cortas y revocar las que ya no se usen.

## Preguntas abiertas
1. ¿Basta con las caducidades 30 días, 90 días y 1 año, o quieres permitir "sin caducidad"?
2. ¿El límite de 5 claves activas por usuario te vale?
3. ¿Incluimos en la consulta los movimientos recurrentes y su calendario?
