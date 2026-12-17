// Punto de entrada del servidor MCP (spec 053). Por ahora solo reexporta las piezas
// (cálculos de T1, configuración y cliente de T11); el servidor llega en T12.
export * from './calculations';
export * from './config';
export * from './client';
