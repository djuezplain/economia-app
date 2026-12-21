import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { API_KEY_EXPIRY_DAYS } from '../api-key.util.js';
import type { ApiKeyExpiryDays } from '../api-key.util.js';

/** Spec 053 H1: nombre y caducidad de la clave. */
export class CreateApiKeyDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 60)
  name!: string;

  @IsIn(API_KEY_EXPIRY_DAYS)
  expiresInDays!: ApiKeyExpiryDays;

  /** Spec 055: obligatorio si la cuenta tiene verificación en dos pasos. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  code?: string;
}
