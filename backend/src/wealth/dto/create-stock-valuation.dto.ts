import { IsDateString, IsUUID } from 'class-validator';
import { IsSharePrice } from '../../common/is-share-price.decorator.js';

/** H3 (spec 020). */
export class CreateStockValuationDto {
  @IsUUID()
  stockId!: string;

  @IsSharePrice({ message: 'El precio debe ser un número positivo con hasta 8 decimales (p. ej. "61.3779").' })
  pricePerShare!: string;

  @IsDateString()
  date!: string;
}
