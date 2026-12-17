import { useState } from 'react';
import { API_BASE_URL } from '../api/client';
import { API_KEY_PLACEHOLDER, buildClaudeCodeCommand, buildDesktopConfig } from './api-keys-connect';

function CopyableBlock({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="field">
      <p>
        <strong>{label}</strong>
      </p>
      <pre aria-label={label} className="api-key-code">
        <code>{text}</code>
      </pre>
      <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
        {state === 'copied' ? 'Copiado' : 'Copiar'}
      </button>
      {state === 'failed' && <p role="alert">No se ha podido copiar: selecciónalo y cópialo a mano.</p>}
    </div>
  );
}

/**
 * Spec 053 H5: cómo conectar Claude Desktop y Claude Code. La configuración
 * lleva `eco_TU_CLAVE` como marcador; la clave recién creada no se inserta
 * aquí para que no acabe copiada en más sitios de los necesarios.
 */
export function ApiKeysConnectGuide() {
  return (
    <div className="card elev-sm" aria-label="Cómo conectar">
      <h3 className="card-title">Cómo conectar</h3>
      <ol>
        <li>Crea una clave arriba y guárdala.</li>
        <li>
          Compila el servidor de consulta (<code>npm run build --workspace mcp</code>) y anota la ruta de{' '}
          <code>dist/index.js</code>.
        </li>
        <li>
          Pega la configuración de abajo y cambia <code>{API_KEY_PLACEHOLDER}</code> por tu clave y la ruta por la tuya.
        </li>
      </ol>
      <CopyableBlock label="Claude Desktop (claude_desktop_config.json)" text={buildDesktopConfig(API_BASE_URL)} />
      <CopyableBlock label="Claude Code (terminal)" text={buildClaudeCodeCommand(API_BASE_URL)} />
    </div>
  );
}
