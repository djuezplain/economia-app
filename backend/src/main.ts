import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { configureTrustProxy } from './config/trust-proxy.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Sin proxy de confianza no se mira `X-Forwarded-*`. El túnel de Cloudflare
  // necesita `TRUSTED_PROXY` para que se vea la IP real y la cookie sea `secure`.
  configureTrustProxy(app, process.env.TRUSTED_PROXY);
  app.enableCors({ origin: process.env.FRONTEND_URL ?? 'http://localhost:5173', credentials: true });
  // Necesario para leer la cookie httpOnly del refresh token (login/refresh/logout).
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // descarta campos no declarados en el DTO
      forbidNonWhitelisted: true, // y falla si llegan campos extra
      transform: true,
    }),
  );
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
