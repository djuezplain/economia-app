import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';

const KEY = 'eco_' + 'a'.repeat(43);

describe('loadConfig', () => {
  it('lee la URL y la clave, y quita la barra final', () => {
    expect(loadConfig({ ECONOMIA_URL: 'https://api.example.com/', ECONOMIA_API_KEY: KEY })).toEqual({
      baseUrl: 'https://api.example.com',
      apiKey: KEY,
    });
  });

  it('admite http para un backend local', () => {
    expect(loadConfig({ ECONOMIA_URL: 'http://localhost:3000', ECONOMIA_API_KEY: KEY }).baseUrl).toBe('http://localhost:3000');
  });

  it('si faltan las dos variables, las nombra', () => {
    expect(() => loadConfig({})).toThrow(/ECONOMIA_URL y ECONOMIA_API_KEY/);
  });

  it('si falta una, nombra solo esa', () => {
    expect(() => loadConfig({ ECONOMIA_URL: 'https://api.example.com' })).toThrow(/Falta configurar ECONOMIA_API_KEY\./);
    expect(() => loadConfig({ ECONOMIA_API_KEY: KEY })).toThrow(/Falta configurar ECONOMIA_URL\./);
  });

  it('una variable en blanco cuenta como ausente', () => {
    expect(() => loadConfig({ ECONOMIA_URL: '  ', ECONOMIA_API_KEY: KEY })).toThrow(ConfigError);
  });

  it('rechaza una URL inválida o con otro protocolo', () => {
    expect(() => loadConfig({ ECONOMIA_URL: 'api.example.com', ECONOMIA_API_KEY: KEY })).toThrow(/no es una URL válida/);
    expect(() => loadConfig({ ECONOMIA_URL: 'ftp://api.example.com', ECONOMIA_API_KEY: KEY })).toThrow(/http/);
  });

  it('rechaza algo que no parece una clave, sin repetirlo en el mensaje', () => {
    const secret = 'mi-contraseña-de-correo';
    try {
      loadConfig({ ECONOMIA_URL: 'https://api.example.com', ECONOMIA_API_KEY: secret });
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).toMatch(/eco_/);
      expect((err as Error).message).not.toContain(secret);
    }
  });
});
