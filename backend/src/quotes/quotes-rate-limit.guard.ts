import { Injectable } from '@nestjs/common';
import { RateLimitGuard } from '../common/rate-limit.guard.js';

/**
 * Clase propia para que el contador de `/quotes` sea distinto del de `/auth`
 * también al pedirlo con `app.get(...)` en los tests.
 */
@Injectable()
export class QuotesRateLimitGuard extends RateLimitGuard {}
