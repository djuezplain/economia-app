# Desplegar en una Raspberry Pi

Guía paso a paso para correr esta app en una Raspberry Pi, accesible solo desde tu red local, con arranque automático, actualización automática al hacer `git push` y copias de seguridad diarias de la base de datos.

Pensado para una Pi 4 o 5 (ARM64). No cubre exponerla a Internet con dominio/HTTPS — solo acceso en LAN.

## 0. Antes de empezar

Estas dos cosas ya vienen fijadas en el código, tenlas en cuenta:

- **El email no se envía de verdad.** Verificación de cuenta y recuperación de contraseña escriben el email en los logs del backend (`docker compose logs backend`), no lo mandan a ninguna bandeja de entrada — no hay ningún proveedor SMTP configurado en el proyecto. Para uso personal es manejable (miras el log y copias el enlace); si quieres que se envíe de verdad, es una tarea aparte.
- **El modo offline (PWA) no funciona del todo sin HTTPS.** El Service Worker necesita HTTPS (salvo en `localhost`) — en LAN por IP/hostname plano, la app funciona con normalidad pero no cachea para abrir sin conexión. Si más adelante quieres exponerla con un dominio, Caddy (ya usado para servir el frontend) puede darte HTTPS automático casi sin tocar nada.

## 1. Preparar la Raspberry Pi

1. Flashea **Raspberry Pi OS Lite (64-bit)** con [Raspberry Pi Imager](https://www.raspberrypi.com/software/) — el 64-bit es imprescindible, las imágenes Docker de este despliegue son ARM64. En las opciones avanzadas del Imager (el icono de engranaje, o Ctrl+Shift+X), activa SSH y configura tu usuario/contraseña y tu WiFi antes de grabar la tarjeta — así arranca ya accesible por red, sin monitor ni teclado.
2. Arranca la Pi, espera un minuto, y conéctate por SSH desde tu Mac:
   ```bash
   ssh <tu-usuario>@raspberrypi.local
   ```
   Si `raspberrypi.local` no resuelve, mira la IP asignada en tu router.
3. **Recomendado: reserva de IP fija en tu router** para la Pi (por su dirección MAC), así la IP no cambia y no tienes que reconstruir la imagen del frontend cada vez que el router reparte otra. Alternativa sin tocar el router: usar `raspberrypi.local` (funciona por Avahi/mDNS, ya viene activado en Raspberry Pi OS) como `FRONTEND_URL`/`VITE_API_BASE_URL` más abajo, en vez de una IP.

## 2. Instalar Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
```

Cierra la sesión SSH y vuelve a entrar para que el grupo `docker` tenga efecto (o `newgrp docker`). Comprueba:

```bash
docker compose version
```

El script oficial ya deja el servicio `docker` habilitado para arrancar solo con la Pi (`systemctl is-enabled docker` debería decir `enabled`) — es la base del automatismo de "arranca solo si se va la luz", junto con `restart: unless-stopped` que ya llevan los 3 servicios en `docker-compose.yml`.

## 3. Clonar el repo y configurar

GitHub ya no acepta usuario/contraseña para clonar por HTTPS, y la Pi va a hacer `git fetch` sola cada 10 minutos (deploy/update.sh) sin nadie delante para teclear nada — lo más limpio es una **clave SSH de solo lectura (deploy key)**, específica de este repo, en vez de un token de tu cuenta de GitHub.

```bash
# 1) Genera una clave dedicada a esta Pi, sin passphrase (el timer
#    automático no puede teclearla).
ssh-keygen -t ed25519 -C "raspberrypi-economia-app" -f ~/.ssh/economia_deploy_key -N ""

# 2) Muestra la clave pública y cópiala.
cat ~/.ssh/economia_deploy_key.pub
```

En GitHub: entra en el repo → **Settings → Deploy keys → Add deploy key**. Pega la clave pública, ponle un título (p. ej. "raspberrypi"), y **deja "Allow write access" sin marcar** (la Pi solo necesita leer).

```bash
# 3) Dile a SSH que use esa clave para github.com.
cat >> ~/.ssh/config <<'EOF'
Host github.com
  HostName github.com
  User git
  IdentityFile ~/.ssh/economia_deploy_key
  IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config

# 4) Comprueba que autentica (dirá "Hi djuezplain/economia-app! ...").
ssh -T git@github.com

# 5) Clona por SSH, no por HTTPS.
git clone git@github.com:djuezplain/economia-app.git
cd economia-app
cp .env.example .env
```

*(Alternativa más rápida pero menos recomendable para algo automático: un [token de acceso personal](https://github.com/settings/tokens) con permiso `repo`, pegado como "contraseña" al clonar por HTTPS — pero un token de cuenta da más permisos de los que la Pi necesita y hay que gestionar su caducidad; la deploy key es de solo lectura y de este repo únicamente.)*

Edita `.env` y rellena, como mínimo:

- `POSTGRES_PASSWORD` — una contraseña cualquiera, solo la usan los contenedores entre sí.
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` — genera cada uno con:
  ```bash
  openssl rand -base64 32
  ```
- `FRONTEND_URL` — la IP o el `raspberrypi.local` de tu Pi, sin puerto (el frontend se sirve por el 80). Ejemplo: `http://192.168.1.50` o `http://raspberrypi.local`.
- `VITE_API_BASE_URL` — lo mismo pero con el puerto del backend, `:3000`. Ejemplo: `http://192.168.1.50:3000`.

El registro de cuentas nuevas viene cerrado. En una instalación desde cero, pon `REGISTRATION_ENABLED=true`, crea tu cuenta, vuelve a `false` y ejecuta `docker compose up -d --build`.

Dejas vacíos `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` si no vas a usar login con Google (el backend responde 503 de forma controlada en ese caso, sin errores raros) — `GOOGLE_CALLBACK_URL` déjalo con el valor de ejemplo tal cual (el backend sí exige que tenga formato de URL válido, aunque no se use).

## 4. Primer arranque

```bash
docker compose up -d --build
```

La primera vez tarda varios minutos (construye las 2 imágenes y descarga Postgres). El backend aplica las migraciones de base de datos él solo al arrancar.

Comprueba que todo está bien:

```bash
docker compose ps                        # los 3 servicios en estado "running"/"healthy"
curl http://localhost:3000/health         # {"status":"ok","db":"ok",...}
```

Y abre `http://<ip-o-hostname-de-la-pi>` desde el navegador de otro dispositivo de tu red — deberías ver la pantalla de login. Regístrate, y saca el enlace de verificación de `docker compose logs backend` (ver §0):

```bash
# Log completo del email (destinatario, asunto y el texto con el enlace):
docker compose logs backend | grep -A5 "DEV EMAIL"

# O directamente la URL, sin buscar a mano:
docker compose logs backend | grep -o 'http://[^ ]*verify-email[^ ]*' | tail -1
```

Copia esa URL en el navegador (o ábrela desde el móvil si está en la misma red) para confirmar la cuenta. El mismo truco sirve para el email de "olvidé mi contraseña" (busca `reset-password` en vez de `verify-email`).

## 5. Automatizar la actualización al hacer `git push`

Un temporizador de `systemd` en la propia Pi comprueba cada 10 minutos si hay commits nuevos en `origin/master` y, si los hay, actualiza y reconstruye solo — no hace falta abrir ningún puerto hacia fuera ni configurar nada en GitHub.

```bash
chmod +x deploy/update.sh deploy/backup.sh
```

Los ficheros `deploy/economia-update.service`/`economia-backup.service` asumen usuario `pi` y el repo clonado en `/home/pi/economia-app` — si tu usuario o la ruta son distintos (por ejemplo si elegiste otro usuario al flashear la tarjeta), edítalos antes de copiarlos: cambia `User`, `WorkingDirectory` y `ExecStart` en los dos ficheros. Una forma rápida de hacerlo con tu usuario real:

```bash
sed -i "s#/home/pi/economia-app#$HOME/economia-app#g; s#^User=pi#User=$USER#" \
  deploy/economia-update.service deploy/economia-backup.service
```

Importante que `User` sea tu propio usuario, no `root`: si el repo pertenece a un usuario y el servicio corre como otro, `git` se niega a operar con un error de "posesión dudosa" (`detected dubious ownership`).

```bash
sudo cp deploy/economia-update.service deploy/economia-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now economia-update.timer
```

Comprueba que funciona sin esperar 10 minutos:

```bash
sudo systemctl start economia-update.service
journalctl -u economia-update -f
```

## 6. Automatizar las copias de seguridad

Mismo mecanismo, un volcado diario de la base de datos a `backups/` (dentro del propio repo, ya excluido de git) a las 03:30, con purga automática de lo que tenga más de 14 días.

```bash
sudo cp deploy/economia-backup.service deploy/economia-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now economia-backup.timer
```

Fuerza una copia de prueba:

```bash
sudo systemctl start economia-backup.service
ls -lh backups/
```

Para copiar las copias de seguridad a tu Mac de vez en cuando (recomendado — la tarjeta SD de una Pi puede fallar):

```bash
scp <tu-usuario>@raspberrypi.local:~/economia-app/backups/*.sql.gz .
```

**Crecimiento con los documentos de los tickets (spec 048).** Las fotos y los PDF de tickets y facturas se guardan dentro de la base de datos, así que entran en estas copias sin hacer nada más. A cambio, la base de datos y cada copia crecen: con la reducción que hace el navegador, una foto ocupa unos 0,4–0,8 MB y una factura en PDF unos 0,1–0,5 MB. Con unos 40 documentos al mes son unos 25 MB al mes y unos 300 MB al año, y `gzip` apenas reduce JPEG ni PDF. Como se guardan 14 copias diarias, tras un año `backups/` ocupará unos 4 GB. Es asumible en la Pi, pero vigílalo de vez en cuando:

```bash
du -sh backups/ scheduled-exports/
docker compose exec postgres psql -U economia_app -d economia_dev -c "SELECT pg_size_pretty(pg_total_relation_size('receipt_documents'));"
```

Si algún día ocupa demasiado, se puede reducir la retención en `deploy/backup.sh` o pasar a copias incrementales (no incluido todavía).

**Gestor de tickets (spec 051).** La actualización que lo trae no necesita ningún paso a mano:

- La migración `0034` activa dos extensiones que vienen con la imagen `postgres:16` (`unaccent` y `pg_trgm`, para buscar sin tildes y con palabras a medias). Se aplica sola al arrancar, como las demás.
- El backend usa `sharp` para las miniaturas de la galería. `npm ci` instala el binario para la Raspberry Pi (`linux/arm64`), sin librerías del sistema. Cada miniatura ocupa unos 20–40 KB y se guarda junto al documento, así que el crecimiento de arriba apenas cambia.
- Los avisos de garantía salen a las 8:00 de Madrid, como los de recibos, y se pueden desactivar desde el perfil.

## 7. Comandos útiles

```bash
docker compose logs -f backend       # logs en vivo del backend (incluye los "emails")
docker compose logs -f frontend
docker compose restart backend       # reiniciar un servicio sin reconstruir
docker compose down                  # parar todo (los datos de Postgres persisten en el volumen)
systemctl status economia-update.timer economia-backup.timer   # próxima ejecución de cada timer
journalctl -u economia-update --since today                    # historial de actualizaciones
```

## 8. Restaurar una copia de seguridad

```bash
gunzip -c backups/economia_2026-09-01_0330.sql.gz | docker compose exec -T postgres psql -U economia_app -d economia_dev
```

## 9. Acceso desde fuera de tu red (Cloudflare Tunnel)

Opcional. Todo lo anterior deja la app accesible solo en tu WiFi. Cloudflare Tunnel añade acceso desde cualquier sitio (datos móviles, otra red) con HTTPS real, sin abrir puertos en el router ni depender de que tu operador te dé una IP pública fija — `cloudflared` hace una conexión saliente desde la Pi hacia Cloudflare, así que no hay nada que exponer hacia dentro.

Bonus: como aquí sí hay HTTPS de verdad (no solo en `localhost`), el modo offline (PWA, §0) empieza a funcionar del todo.

Necesitas un dominio propio (cualquier registrador vale, el más barato sirve) apuntando a Cloudflare como DNS.

1. Crea una cuenta gratuita en [Cloudflare](https://dash.cloudflare.com/sign-up) y añade tu dominio (**Add a site**, plan Free) — te dará dos nameservers que tienes que cambiar en tu registrador. Tarda de minutos a un par de horas en propagarse.
2. En el dashboard, ve a **Zero Trust → Networks → Tunnels → Create a tunnel**, elige tipo **Cloudflared**, y ponle un nombre (p. ej. `economia-app`).
3. En la pestaña **Install and run a connector**, copia el valor que va después de `--token` del comando que te muestra (es un token largo, no la URL del comando entero).
4. En **Public Hostnames**, añade dos:
   - `app.tudominio.com` → Service tipo `HTTP`, URL `frontend:80`
   - `api.tudominio.com` → Service tipo `HTTP`, URL `backend:3000`
   (usa los nombres de los servicios de `docker-compose.yml` tal cual, no `localhost` ni una IP — `cloudflared` corre en la misma red de Docker que el resto).
5. En tu `.env` de la Pi:
   - `CLOUDFLARE_TUNNEL_TOKEN` — el token del paso 3.
   - `FRONTEND_URL=https://app.tudominio.com`
   - `VITE_API_BASE_URL=https://api.tudominio.com`
6. Arranca (o reconstruye) incluyendo el perfil `tunnel` — sin este flag, `cloudflared` no se levanta:
   ```bash
   docker compose --profile tunnel up -d --build
   ```
   (el `--build` es necesario aquí porque `VITE_API_BASE_URL` cambió — se incrusta en el bundle del frontend en tiempo de build, ver comentario en `.env.example`).
7. Comprueba desde el móvil **con el WiFi apagado** (datos móviles) que `https://app.tudominio.com` carga. Los enlaces de verificación de email (§0) ahora llevan ese dominio en vez de la IP local, pero se siguen sacando igual de los logs:
   ```bash
   docker compose logs backend | grep -o 'https://[^ ]*verify-email[^ ]*' | tail -1
   ```

Para quitarlo más adelante: deja `CLOUDFLARE_TUNNEL_TOKEN` vacío, borra el túnel en el dashboard de Cloudflare, y vuelve a arrancar sin `--profile tunnel` (`docker compose up -d`) — el resto del despliegue sigue funcionando igual, solo en LAN.

El backend solo hace caso a las cabeceras `X-Forwarded-*` que llegan desde `cloudflared`, que tiene una IP fija en la red de Docker (`172.31.250.250`). Así la IP del registro de actividad no se puede falsear. Si pones otro proxy delante, cambia `TRUSTED_PROXY` en `docker-compose.yml`.

Al actualizar desde una versión sin esta red fija, hay que recrear los contenedores una vez (los datos se conservan en su volumen):

```bash
docker compose --profile tunnel down
```

```bash
docker compose --profile tunnel up -d --build
```

Sin túnel, quita `--profile tunnel` de los dos comandos.

## 10. Exportar a Google Drive (opcional)

Opcional (spec 032, H4). Además de descargar el export como fichero, la app puede guardarlo directamente en una carpeta ("Economía App") dentro de tu propio Google Drive. Usa las mismas credenciales OAuth (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`) que el login con Google, así que si ya lo tienes configurado, es solo añadir una Redirect URI más y una clave de cifrado nueva.

### 10.1 Google Cloud Console

1. Entra en [Google Cloud Console](https://console.cloud.google.com/) con la cuenta de Google con la que quieras exportar. Si ya tienes un proyecto (p. ej. porque ya usas login con Google), reutilízalo — si no, crea uno nuevo (**Select a project → New Project**, cualquier nombre).
2. **Habilita la Google Drive API**: menú ☰ → **APIs & Services → Library**, busca "Google Drive API" y pulsa **Enable**.
3. **Pantalla de consentimiento OAuth** (**APIs & Services → OAuth consent screen**), si no la tienes ya configurada:
   - Tipo de usuario: **External** (no tienes Google Workspace).
   - Nombre de la app, tu email de soporte y de contacto — lo que quieras, solo la ves tú.
   - En **Scopes**, no hace falta añadir nada a mano aquí (la app lo pide directamente al conectar).
   - En **Test users**, añade tu propia cuenta de Google. Importante: como la app no está verificada por Google (no hace falta para uso personal), al conectar verás un aviso de "Google no ha verificado esta app" — solo tu cuenta, añadida como test user, puede pasar ese aviso (**Advanced → Go to (nombre de tu app), unsafe**). Sin este paso, la conexión falla con un error de acceso.
4. **Credenciales** (**APIs & Services → Credentials**):
   - Si ya tienes un **OAuth 2.0 Client ID** de tipo "Web application" (del login), ábrelo y en **Authorized redirect URIs** añade una segunda línea (sin quitar la del login):
     ```
     http://<ip-o-hostname-de-la-pi>:3000/auth/drive/callback
     ```
     (o `https://api.tudominio.com/auth/drive/callback` si usas Cloudflare Tunnel, §9 — mismo dominio que ya usas para `GOOGLE_CALLBACK_URL`/`VITE_API_BASE_URL`, cambiando solo la ruta final).
   - Si no tienes ninguno todavía, créalo: **Create Credentials → OAuth client ID → Web application**, y en **Authorized redirect URIs** pon la URL de arriba (añade también la de login, `.../auth/google/callback`, si vas a usar esa función también).
   - Copia el **Client ID** y el **Client Secret**.

### 10.2 En la Raspberry Pi

En el `.env` de la Pi (`~/economia-app/.env`):

```bash
GOOGLE_CLIENT_ID=<el-client-id-del-paso-anterior>
GOOGLE_CLIENT_SECRET=<el-client-secret-del-paso-anterior>
GOOGLE_DRIVE_CALLBACK_URL=http://<ip-o-hostname-de-la-pi>:3000/auth/drive/callback
DRIVE_TOKEN_ENCRYPTION_KEY=<genera-con-openssl-rand--base64-32>
```

Genera la clave de cifrado igual que los otros secretos:

```bash
openssl rand -base64 32
```

`GOOGLE_DRIVE_CALLBACK_URL` tiene que coincidir **exactamente** (protocolo, dominio y ruta) con la Redirect URI que has añadido en Google Cloud Console — un desajuste da un error de Google, no del backend.

Aplica los cambios reconstruyendo el backend (no hace falta `--build` del frontend, esto no toca su bundle):

```bash
docker compose up -d --build backend
```

Comprueba que ha arrancado bien y que Drive ya no da 503:

```bash
docker compose logs backend | tail -20
```

Desde la app (**Copia de seguridad**), pulsa **Conectar Google Drive**, acepta el aviso de "app no verificada" del paso 10.1, y confirma el permiso. Prueba **Guardar en Google Drive** y comprueba que aparece el fichero en tu Drive, dentro de la carpeta "Economía App".

Para quitarlo más adelante: deja `DRIVE_TOKEN_ENCRYPTION_KEY` vacío y reconstruye (`docker compose up -d --build backend`) — vuelve a responder 503 de forma controlada, sin afectar al resto de la app.

## 11. Exportación programada (opcional)

Spec 032, H5. Desde **Copia de seguridad**, puedes programar que la exportación completa (§10, mismo contenido) se guarde sola, con la periodicidad, hora y destino que elijas — una carpeta en la propia Raspberry Pi, o tu Google Drive (§10, si ya lo has conectado).

El destino "carpeta en el servidor" **no necesita ninguna credencial** — funciona directamente. `docker-compose.yml` ya monta `./scheduled-exports` (junto a `backups/`, mismo criterio) como carpeta del host, así que los ficheros sobreviven a recrear el contenedor y se pueden copiar con `scp`, igual que las copias de Postgres (§6):

```bash
ls scheduled-exports/          # una subcarpeta por usuario (su id)
```

No hace falta ningún paso adicional en el `.env` — `SCHEDULED_EXPORT_LOCAL_DIR` ya tiene un valor por defecto que coincide con ese volumen. Los ficheros de más de 14 días se purgan solos en cada ejecución (misma retención que `backup.sh`, §6).

Desde la spec 048, cada exportación (descarga, programada o a Drive) es un fichero `economia-app-datos-AAAA-MM-DD.zip` con `datos.json` y los documentos de los tickets en `documentos/`. La purga borra tanto los `.zip` como los `.json` de antes del cambio, y **Importar datos** acepta los dos formatos (solo el `.zip` trae los documentos).

## 12. Cotizaciones automáticas

No hay que configurar nada. La Raspberry necesita salida a internet hacia `query1.finance.yahoo.com`, y estar encendida a las 23:30 (hora de Madrid) para anotar el precio del día. Los fallos de cada valor quedan en los logs del backend:

```bash
docker compose logs backend | grep -i cotizaci
```

## Verificación en dos pasos (spec 055)

Añade al `.env` del servidor una clave propia y reconstruye el backend:

```
TOTP_ENCRYPTION_KEY=<genera-con-openssl-rand--base64-32>
```

```bash
docker compose up -d --build backend
```

- Sin la clave no se puede activar. **Si la pierdes o la cambias, las cuentas activadas no pueden entrar**: desactívalas con el comando de abajo. Guárdala separada de las copias de la base de datos.
- Los códigos dependen de la hora: el servidor debe sincronizarla por NTP (`timedatectl status`).
- Si alguien pierde el móvil y los códigos de recuperación:

```bash
docker compose exec backend node dist/scripts/disable-2fa.js <email>
```

