import { IsIn, IsString, Length, Matches } from 'class-validator';
import { SYMBOL_REGEX } from './yahoo-quote-source.js';
import { QUOTE_KINDS, type QuoteKind } from './quotes.service.js';

export class SearchQuotesDto {
  @IsString()
  @Length(2, 60)
  q!: string;

  @IsIn(QUOTE_KINDS)
  kind!: QuoteKind;
}

export class QuoteSymbolDto {
  @Matches(SYMBOL_REGEX, { message: 'Símbolo no válido.' })
  symbol!: string;
}
