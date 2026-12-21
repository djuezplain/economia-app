import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class IdentityDto {
  /** Ausente en cuentas solo de Google (se usa `auth_time`). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;
}

export class EnableMfaDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  code!: string;
}

export class IdentityAndCodeDto extends IdentityDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  code!: string;
}

export class VerifyMfaDto extends EnableMfaDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  mfaToken!: string;
}
