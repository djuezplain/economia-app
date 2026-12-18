# Spec 054 — Cotizaciones automáticas de acciones, fondos y cripto

**Estado:** Aprobada
**Fase:** 1 de 4 (Spec → Plan → Tasks → Implementación)

## 0. Qué cambia

Hoy el precio de cada posición se anota a mano. Esta spec permite **vincular** una acción, un fondo o una cripto con su cotización en Yahoo Finance y que la app anote las valoraciones sola. Sustituye el "fuera de alcance" de cotización automática de las specs 018 y 020.

## 1. Historias de usuario

**H1 — Vincular una posición con su cotización**

Como usuario quiero indicar una sola vez qué valor de mercado corresponde a cada posición.

- Criterio 1: desde una acción, fondo o cripto puedo buscar por nombre, ticker o ISIN y elegir un resultado, viendo nombre, mercado y divisa.
- Criterio 2: antes de confirmar veo el último precio en euros, para detectar que he elegido el valor o el mercado equivocado.
- Criterio 3: puedo cambiar o quitar el vínculo. Las valoraciones ya guardadas no se tocan.
- Criterio 4: una posición sin vincular funciona exactamente como hoy.

**H2 — Actualización diaria**

- Criterio 1: una vez al día, tras el cierre de los mercados, cada posición vinculada y con unidades en cartera recibe una valoración con la fecha del precio obtenido (no la de ejecución: fines de semana y festivos no generan entradas repetidas).
- Criterio 2: hay como máximo una valoración automática por posición y fecha.
- Criterio 3: una valoración anotada a mano nunca se sobrescribe ni se borra; si ya hay una para esa fecha, no se añade la automática.
- Criterio 4: cada valoración indica si es manual o automática. Una automática que edito pasa a ser manual.

**H3 — Actualizar ahora**

- Criterio 1: un botón en Patrimonio actualiza todas mis posiciones vinculadas y dice cuántas se han actualizado y cuáles han fallado.
- Criterio 2: el botón tiene un límite de frecuencia para no abusar de la fuente.

**H4 — Divisas**

- Criterio 1: los precios en otra divisa se convierten a euros con el tipo de cambio de la misma fecha, o el último anterior disponible.
- Criterio 2: las cotizaciones en peniques (GBp, bolsa de Londres) se pasan a libras antes de convertir.
- Criterio 3: si no hay tipo de cambio, no se guarda nada: nunca un precio sin convertir.

**H5 — Fallos visibles**

- Criterio 1: si la fuente falla o un valor deja de existir, se conserva la última valoración y el resto de posiciones se actualiza igualmente.
- Criterio 2: cada posición vinculada muestra la fecha de su último precio automático y avisa si lleva más de 7 días sin actualizarse.

## 2. Reglas

- A Yahoo Finance solo se envían símbolos, ISIN o el texto buscado; nunca cantidades, importes ni datos del usuario.
- Aislamiento por usuario, igual que en el resto de la app.
- Yahoo Finance no es una API oficial: se asume que puede dejar de funcionar, y la fuente debe poder sustituirse sin rehacer el resto.

## 3. Fuera de alcance

- Rellenar el histórico de precios anterior al vínculo.
- Precios en tiempo real o varias actualizaciones al día.
- Planes de pensiones y vehículos.
- Importar dividendos o splits. **Un split cambia el precio pero no las unidades anotadas**: el valor de la posición saldrá mal hasta corregir las compras a mano.

## 4. Comprobado en Yahoo Finance (2026-12-18)

- Búsqueda por ISIN con resultado para una acción de EE. UU., una española y tres fondos (irlandés, español y luxemburgués). Es una muestra, no garantiza que estén todos.
- Precio disponible para una acción en euros, una en peniques, BTC en euros, el cambio EUR/USD y un fondo.

## 5. A resolver en el plan

- Las valoraciones de acciones y fondos guardan 2 decimales; los fondos suelen publicar 4 o más. Propuesta: ampliar la precisión.
