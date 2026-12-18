# Tasks — Spec 054

**Fase:** 3 de 4. Una tarea = como mucho un commit. Cada una se verifica sola y no rompe tests existentes.

## Datos y precisión
- **T1 — Precisión de precios.** Migración `0037`: `price_per_share` de acciones y fondos a `numeric(18,8)`; DTO de valoración a 8 decimales; formateo (mínimo 2 decimales, sin ceros sobrantes) en pantallas, formularios y CSV. Criterio: `28.5` se ve `28,50` y `61.3779` se ve `61,3779`; la migración se aplica sobre una base con datos sin cambiar valores.
- **T2 — Columnas de vínculo y origen.** Migración `0038`: `quote_symbol`, `quote_name`, `source` e índices únicos parciales. `update` de las tres valoraciones pone `MANUAL`; `source` no se acepta del cliente. Criterio: e2e de ida y vuelta de copia de seguridad conserva vínculo y origen, y una copia antigua sin esos campos se importa.

## Backend `quotes`
- **T3 — Cálculos.** `quotes.calculations.ts`: unidades menores, conversión a euros y elección del tipo de cambio. Criterio: tests de `GBp`, divisa sin cambio (error, no precio) y fin de semana.
- **T4 — Fuente Yahoo.** `QuoteSource` y `YahooQuoteSource` con búsqueda, precio y cambio. Criterio: tests con respuestas guardadas; símbolo inválido, timeout, 404 y 429 dan errores claros; ningún test sale a internet.
- **T5 — Buscar, previsualizar y vincular.** Endpoints `search`, `preview` y `links/:kind/:id` con límite de frecuencia. Criterio: e2e con fuente falsa; posición de otro usuario da 404.
- **T6 — Actualización.** `refreshUser` y `POST /quotes/refresh`. Criterio: no duplica, no pisa manuales, omite posiciones sin unidades, un fallo no detiene el resto, no toca datos de otro usuario.
- **T7 — Tarea diaria.** `quotes.scheduler.ts` a las 23:30 de Madrid. Criterio: solo usuarios `ACTIVE`; el fallo de uno no impide los demás.

## Frontend
- **T8 — Vincular.** `api/quotes.ts` y `QuoteLink` en `StockDetailPage`: buscar, previsualizar, vincular, quitar, último precio y aviso de más de 7 días. Deshabilitado sin conexión. Criterio: tests de componente.
- **T9 — Patrimonio.** `QuoteLink` en acciones, fondos y cripto de `WealthPage`, botón «Actualizar cotizaciones» con resumen y marca «auto» en los historiales. Criterio: tests de página, incluido el fallo parcial.

## Cierre
- **T10 — Documentación y verificación.** Nota en README y `deploy/README.md` (salida a internet, fuente no oficial). Tests, `tsc -b` y lint; prueba real contra Yahoo con valores de ejemplo y base temporal; revisión visual a escritorio y 375 px.

## Orden y dependencias
T1 → T2 → T3 → T4 → T5 → T6 → T7. T8 depende de T5; T9 de T6 y T8. T10 al final.
