import { IsDateString, IsOptional, IsString, Length, Matches } from 'class-validator';

/** H1 criterio 3 (spec 021). */
export class UpdateFundDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  custodyBank?: string;

  @IsOptional()
  @IsString()
  @Length(1, 150)
  fund?: string;

  /** Spec 052 H6: `null` la borra y el informe vuelve a usar la primera compra o aportación. */
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  acquisitionDate?: string | null;
}
