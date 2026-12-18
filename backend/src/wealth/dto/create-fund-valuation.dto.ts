import { IsDateString, IsUUID } from 'class-validator';
import { IsSharePrice } from '../../common/is-share-price.decorator.js';

/** H3 (spec 021). */
export class CreateFundValuationDto {
  @IsUUID()
  fundId!: string;

  @IsSharePrice({ message: 'El precio debe ser un número positivo con hasta 8 decimales (p. ej. "61.3779").' })
  pricePerShare!: string;

  @IsDateString()
  date!: string;
}
