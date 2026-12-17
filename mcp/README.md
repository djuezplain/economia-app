# economia-mcp

Servidor [MCP](https://modelcontextprotocol.io) de **solo lectura** para preguntar a Claude por tu economía desde Claude Desktop o Claude Code. Se ejecuta en tu máquina, habla con la API de la app usando una clave personal y no guarda nada.

> Spec 053 (`specs/053-acceso-claude/`). Esta primera versión solo **consulta**; no crea, cambia ni borra datos.

## Privacidad

- Lo que Claude consulte con las herramientas **se envía a Anthropic** como parte de tu conversación. Usa esto solo si te parece bien que Claude vea esos datos.
- La clave solo puede leer datos económicos: no entra en tu cuenta, no cambia nada y no accede a la copia de seguridad, las importaciones ni los recibos.
- Los números de cuenta salen enmascarados (solo los 4 últimos dígitos).
- Revoca la clave en **Tu perfil** cuando ya no la uses. Caduca sola (30 días, 90 días o 1 año, a tu elección).

## Instalación

Requiere Node.js 20 o superior. Desde la raíz del repositorio:

```bash
npm install
npm run build --workspace mcp
```

Esto genera un único fichero, `mcp/dist/index.js`, con todo incluido. Anota su ruta completa.

## Crear la clave

En la app, entra en **Tu perfil → Acceso de Claude a tus datos**, crea una clave con un nombre (por ejemplo «Claude Desktop») y cópiala: solo se muestra una vez. Empieza por `eco_`.

## Configuración

El servidor se configura con dos variables de entorno. Si falta alguna o no es válida, **falla al arrancar** y dice cuál.

| Variable | Qué es |
| --- | --- |
| `ECONOMIA_URL` | URL de la API de la app, por ejemplo `https://mi-api.example.com` (o `http://localhost:3000` en local). |
| `ECONOMIA_API_KEY` | La clave `eco_…` que has creado. |

### Claude Desktop

Añade esto a `claude_desktop_config.json` (en el menú **Ajustes → Desarrollador → Editar configuración**), cambiando la ruta y la clave, y reinicia Claude Desktop:

```json
{
  "mcpServers": {
    "economia": {
      "command": "node",
      "args": ["/RUTA/COMPLETA/AL/REPO/mcp/dist/index.js"],
      "env": {
        "ECONOMIA_URL": "https://mi-api.example.com",
        "ECONOMIA_API_KEY": "eco_TU_CLAVE"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add economia --env ECONOMIA_URL=https://mi-api.example.com --env ECONOMIA_API_KEY=eco_TU_CLAVE -- node /RUTA/COMPLETA/AL/REPO/mcp/dist/index.js
```

La pantalla de claves de la app muestra estos mismos bloques para copiar, con la URL de tu API ya puesta.

## Herramientas

Todas son de solo lectura y sus descripciones están en español.

| Herramienta | Qué da |
| --- | --- |
| `resumen_patrimonio` | Patrimonio total, liquidez y reparto por categoría, con las cuentas enmascaradas. |
| `posiciones_inversion` | Posiciones abiertas de acciones, fondos, cripto, planes de pensiones y vehículos: adquisición, invertido, valor actual, plusvalía y dividendos. Filtro opcional por categoría. |
| `listar_movimientos` | Ingresos y gastos con filtros (fechas, tipo, categoría, texto). Máximo 100 por llamada, con el total y la página siguiente. |
| `flujo_de_caja` | Media mensual de ingresos, gastos y ahorro, serie por mes y tablas de cada mes por año. |
| `listar_categorias` | Categorías con su id, para filtrar movimientos. |
| `presupuestos_y_objetivos` | Objetivos de ahorro y presupuestos de gasto, con su progreso en un mes y un año. |
| `movimientos_recurrentes` | Plantillas de ingresos y gastos que se repiten y sus ocurrencias de los próximos 60 días. |

Las cifras salen de las mismas funciones que el informe para el asesor, así que coinciden con él.

## Límites y errores

- **60 consultas por minuto por clave.** Una consulta de patrimonio hace 22 peticiones, así que el resultado se reutiliza 30 segundos. Si te pasas, el servidor te dice cuánto esperar.
- **Hasta unos 5.000 movimientos** para el flujo de caja. Con más, falla en vez de calcular con una parte.
- Nunca se devuelve un resultado a medias: si algo falla, la herramienta devuelve un error claro.

| Mensaje | Qué hacer |
| --- | --- |
| «La clave de acceso no es válida, ha caducado o se ha revocado» | Crea otra clave en Tu perfil y actualiza `ECONOMIA_API_KEY`. |
| «La clave no permite esta consulta» | Es de solo lectura; o tu cuenta está deshabilitada. |
| «Se ha superado el límite de 60 consultas por minuto» | Espera los segundos indicados. |
| «No se ha podido conectar con la API» | Revisa `ECONOMIA_URL` y tu conexión. |

## Desarrollo

```bash
npm test --workspace mcp          # tests, incluida una prueba por stdio del servidor empaquetado
npm run typecheck --workspace mcp
```
