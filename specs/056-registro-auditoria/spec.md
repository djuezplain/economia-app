# Spec 056 — Actividad de la cuenta (registro de auditoría)

**Estado:** Aprobada
**Fase:** 1 de 4 (Spec → Plan → Tasks → Implementación)
**Basado en:** el registro de auditoría de la spec 001 (T9.1), ampliado en las specs 053 y 055.

## Situación actual

La app ya guarda eventos de seguridad (inicios de sesión correctos y fallidos, cambios y restablecimientos de contraseña, sesiones cerradas, claves de acceso, verificación en dos pasos y borrado de cuenta). Nadie puede consultarlos sin entrar en la base de datos, y no se registra la salida ni la entrada masiva de datos económicos.

## Objetivo

Poder ver qué ha pasado en mi cuenta y detectar si alguien que no soy yo ha entrado o se ha llevado mis datos.

## Historias

- **H1 — Ver mi actividad.** En "Tu perfil" veo mis eventos de seguridad, del más reciente al más antiguo, con fecha y hora, descripción en castellano y dirección IP.
- **H2 — Ver más.** Si hay muchos, veo los últimos 50 y puedo cargar los anteriores.
- **H3 — Salida de datos.** Queda registrado cuando se descargan mis datos, se exportan a Google Drive, se conecta o desconecta Drive y se cambia o desactiva la exportación programada.
- **H4 — Entrada de datos.** Queda registrado cuando se restaura una copia o se importan datos en bloque.

## Criterios

- Cada usuario ve solo sus propios eventos.
- El registro no se puede editar ni borrar desde la app.
- No se guardan contraseñas, códigos, claves ni importes; tampoco el contenido de lo exportado o importado.
- Si falla la escritura del registro, la operación que se estaba haciendo continúa.
- Las claves de acceso (spec 053) no permiten consultar la actividad.
- Los eventos se conservan 12 meses y después se borran.
- La actividad no forma parte de la exportación de datos (se mantiene lo decidido en la spec 032).
- Sin conexión se muestra un aviso en lugar de la lista.

## Fuera de alcance

- Vista de administrador con la actividad de todos los usuarios.
- Historial de cambios de cada movimiento, presupuesto u otro dato (quién cambió qué y cuál era el valor anterior).
- Alertas por email ante actividad sospechosa.
- Geolocalización de la IP.

## Preguntas abiertas

Entre paréntesis, lo que recoge este borrador.

1. ¿Basta con que cada usuario vea lo suyo, sin vista de administrador? (Sí.)
2. ¿12 meses de conservación? (Sí.)
3. ¿Se registra también el historial de cambios de los datos económicos? (No; sería otra spec, bastante mayor.)
4. ¿Hace falta mostrar el dispositivo o navegador de cada evento? (No en esta versión.)
