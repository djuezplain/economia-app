import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuthGuard } from '../guards/auth.guard.js';
import type { RequestUser } from '../guards/require-active-user.guard.js';
import { MfaService } from './mfa.service.js';
import { EnableMfaDto, IdentityAndCodeDto, IdentityDto } from './dto/mfa.dto.js';

type AuthedRequest = Request & { user: RequestUser };

/**
 * Spec 055 (plan.md §4). Gestión de la propia cuenta: solo `AuthGuard`, como el
 * perfil. No está en `api-key-routes.ts`, así que una clave de acceso no llega.
 */
@Controller('users/me/2fa')
@UseGuards(AuthGuard)
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Get()
  status(@Req() req: AuthedRequest) {
    return this.mfa.status(req.user.id);
  }

  @Post('setup')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  setup(@Body() dto: IdentityDto, @Req() req: AuthedRequest) {
    return this.mfa.setup(req.user.id, identity(dto, req));
  }

  @Post('enable')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  enable(@Body() dto: EnableMfaDto, @Req() req: AuthedRequest) {
    return this.mfa.enable(req.user.id, dto.code, req.ip);
  }

  @Post('recovery-codes')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  regenerate(@Body() dto: IdentityAndCodeDto, @Req() req: AuthedRequest) {
    return this.mfa.regenerateRecoveryCodes(req.user.id, identity(dto, req), dto.code, req.ip);
  }

  @Post('disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  disable(@Body() dto: IdentityAndCodeDto, @Req() req: AuthedRequest) {
    return this.mfa.disable(req.user.id, identity(dto, req), dto.code, req.ip);
  }
}

function identity(dto: IdentityDto, req: AuthedRequest) {
  return { password: dto.password, authTime: req.user.authTime };
}
