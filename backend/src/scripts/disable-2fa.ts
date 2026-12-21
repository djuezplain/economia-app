import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { MfaService } from '../auth/mfa/mfa.service.js';

/**
 * Spec 055 H7: desactiva la verificación en dos pasos de una cuenta que ha
 * perdido el móvil y los códigos. Solo desde el servidor:
 * `docker compose exec backend node dist/scripts/disable-2fa.js <email>`
 */
const email = process.argv[2];
if (!email) {
  console.error('Uso: node dist/scripts/disable-2fa.js <email>');
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  await app.get(MfaService, { strict: false }).adminDisable(email);
  console.log(`Verificación en dos pasos desactivada para ${email}.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await app.close();
}
