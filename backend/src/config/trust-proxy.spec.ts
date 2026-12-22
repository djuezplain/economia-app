import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { configureTrustProxy } from './trust-proxy.js';

async function seenBy(trustedProxy: string | undefined) {
  const app = express();
  configureTrustProxy(app as never, trustedProxy);
  app.get('/', (req, res) => void res.json({ ip: req.ip, secure: req.secure }));
  const res = await request(app).get('/').set('X-Forwarded-For', '203.0.113.9').set('X-Forwarded-Proto', 'https');
  return res.body as { ip: string; secure: boolean };
}

describe('configureTrustProxy', () => {
  it.each([undefined, '', '10.9.9.9'])('ignora las cabeceras si la petición no viene del proxy (%s)', async (value) => {
    const seen = await seenBy(value);
    expect(seen.ip).not.toBe('203.0.113.9');
    expect(seen.secure).toBe(false);
  });

  it('las acepta desde el proxy de confianza', async () => {
    expect(await seenBy('loopback')).toEqual({ ip: '203.0.113.9', secure: true });
  });
});
