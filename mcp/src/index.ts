// Punto de entrada del servidor MCP de solo lectura (spec 053). `npm run build`
// lo empaqueta, con todas sus dependencias, en un único `dist/index.js`.
import { run } from './run';

run().then(
  (exitCode) => {
    if (exitCode !== null) process.exit(exitCode);
  },
  (err: unknown) => {
    process.stderr.write(`economia-mcp: no se ha podido arrancar (${err instanceof Error ? err.message : 'error desconocido'}).\n`);
    process.exit(1);
  },
);
