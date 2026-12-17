/** Marcador que el usuario sustituye por su clave: nunca se rellena con una clave real (spec 053 H5). */
export const API_KEY_PLACEHOLDER = 'eco_TU_CLAVE';
const SERVER_PATH_PLACEHOLDER = '/RUTA/A/economia-mcp/dist/index.js';

export function buildDesktopConfig(apiUrl: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        economia: {
          command: 'node',
          args: [SERVER_PATH_PLACEHOLDER],
          env: { ECONOMIA_URL: apiUrl, ECONOMIA_API_KEY: API_KEY_PLACEHOLDER },
        },
      },
    },
    null,
    2,
  );
}

export function buildClaudeCodeCommand(apiUrl: string): string {
  return `claude mcp add economia --env ECONOMIA_URL=${apiUrl} --env ECONOMIA_API_KEY=${API_KEY_PLACEHOLDER} -- node ${SERVER_PATH_PLACEHOLDER}`;
}
