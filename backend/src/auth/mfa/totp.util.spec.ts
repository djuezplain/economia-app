import { generateRecoveryCodes, hashRecoveryCode, verifyTotp } from './totp.util.js';

// Vector de RFC 6238 (SHA-1): en T=59 el código de 8 dígitos es 94287082.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('TOTP (spec 055)', () => {
  it('acepta el vector conocido y devuelve su intervalo', async () => {
    expect(await verifyTotp(SECRET, '287082', null, 59)).toBe(1);
  });

  it('tolera un intervalo de desfase, no dos', async () => {
    expect(await verifyTotp(SECRET, '287082', null, 75)).toBe(1);
    expect(await verifyTotp(SECRET, '287082', null, 125)).toBeNull();
  });

  it('rechaza un intervalo ya usado y lo que no sean 6 dígitos', async () => {
    expect(await verifyTotp(SECRET, '287082', 1, 59)).toBeNull();
    expect(await verifyTotp(SECRET, '28708', null, 59)).toBeNull();
    expect(await verifyTotp(SECRET, 'abcdef', null, 59)).toBeNull();
  });

  it('genera 10 códigos distintos y su huella ignora guiones y mayúsculas', () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    expect(hashRecoveryCode(codes[0])).toBe(hashRecoveryCode(codes[0].replace('-', '').toLowerCase()));
  });
});
