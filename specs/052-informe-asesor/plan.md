# Plan — Spec 052

**Fase:** 2 de 4. Solo frontend, sin dependencias nuevas.

## Datos
Los mismos `list*` de patrimonio que usa `WealthPage`, `listCategories` y `GET /transactions` paginado (`limit` 200) sin filtro de fecha, como hace el calendario.

## Fecha de adquisición editable
Columna `acquisition_date` (nullable) en `stocks`, `funds` y `pension_plans`, editable con `PATCH` en cada recurso. La copia de seguridad la incluye sin cambios porque vuelca las filas completas.

## Código
- `pages/report.calculations.ts` — funciones puras con `Decimal`: resumen de patrimonio, filas de posiciones (FIFO con `stock-shared`/`fund-shared`), flujo de caja por año, mes y categoría, enmascarado de cuentas.
- `pages/ReportPage.tsx` — carga, estados y maquetación; gráficos Recharts (evolución y reparto) con tablas equivalentes.
- Ruta `/informe` en `App.tsx`; entrada "Informe asesor" 📄 en `NAV_ITEMS` de `AppLayout`.
- `index.css`: estilos `.report-*` y, en `@media print`, tema claro limitado a la página de informe, `@page` A4, `break-inside: avoid`.

## Corrección necesaria
`stocksValueAsOf` y `fundsValueAsOf` (`wealth-evolution.calculations.ts`) no restan las ventas, así que la evolución sigue contando participaciones ya vendidas y su último punto no coincide con el total actual. Se corrige restando las ventas con `date <= asOf`; afecta también al gráfico de evolución de Patrimonio.

## PDF
`window.print()`. Los gráficos se dibujan con ancho fijo en el informe para que no salgan recortados al imprimir.
