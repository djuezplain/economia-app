# Spec 052 — Informe para asesor financiero

**Fase:** 1 de 4

## Objetivo
Generar un informe con la situación económica actual, contando desde el primer dato registrado, para entregárselo a un asesor financiero, y poder exportarlo a PDF.

## Historias
- **H1 — Página de informe.** Sección nueva "Informe asesor" en el menú lateral (`/informe`). Se genera a fecha de hoy, sin selector de periodo. La cabecera muestra la fecha de generación, la fecha del primer dato y el titular.
- **H2 — Patrimonio.** Total actual, reparto por categoría (importe y % sobre el total), porcentaje líquido.
- **H3 — Flujo de caja.** Media mensual desde el primer movimiento (ingresos, gastos, ahorro y % de ahorro); gráfico de evolución mensual de ingresos, gastos y ahorro; y tres tablas que comparan cada mes entre años (ingresos, gastos y ahorro).
- **H4 — Detalle de inversiones.** Acciones, fondos, cripto, planes de pensiones y vehículos, posición a posición: invertido, valor actual, plusvalía latente (importe y %), fecha de la última valoración. En acciones y fondos, además: dividendos cobrados y plusvalía realizada por ventas. Las posiciones cerradas (todo vendido) no salen en el informe.
- **H5 — Exportar a PDF.** Botón "Exportar a PDF" que abre el diálogo de impresión ("Guardar como PDF"). El PDF sale en A4, con fondo claro, sin menú ni botones, sin tarjetas ni filas de tabla partidas entre páginas y sin columnas cortadas.

- **H6 — Fecha de adquisición.** Acciones, fondos y planes de pensiones muestran cuándo se adquirieron (primera compra o aportación). Se puede editar desde el propio informe; vacía, vuelve a la primera compra o aportación. No cambia cálculos ni gráficos.
- **H7 — Elegir secciones.** Patrimonio, Flujo de caja y cada categoría de inversión tienen una casilla "Incluir en el PDF", marcada por defecto. Cuentas bancarias y efectivo comparten otra casilla, y una segunda permite mostrar solo su total, sin el detalle. Desmarcar una categoría de inversión o las cuentas y el efectivo las quita también del resumen de Patrimonio (total, liquidez, reparto, gráficos y avisos), que se recalcula sin ella. Cada acción tiene además su propia casilla, con el mismo efecto solo para ella. La elección no se guarda.

## Criterios
- Las cifras de hoy coinciden con las de "Resumen Patrimonio".
- Una posición sin valoración se muestra como "Sin valoración" y el informe avisa de que no cuenta en el total.
- Los números de cuenta bancaria salen enmascarados (solo los 4 últimos dígitos).
- Los bloques sin datos se indican como tales, no se muestran vacíos ni a cero.
- Sin conexión o si falla alguna carga, no se genera un informe parcial: se muestra el error y no se puede exportar.

## Fuera de alcance
Objetivos y presupuestos, tickets, selector de periodo, envío del informe por correo, recomendaciones automáticas.
