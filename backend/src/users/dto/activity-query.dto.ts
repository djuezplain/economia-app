import { IsOptional, IsUUID } from 'class-validator';

export class ActivityQueryDto {
  @IsOptional()
  @IsUUID()
  before?: string;
}
