import { IsIn, IsInt, IsPositive, IsString, Matches, Max } from 'class-validator';
import { SUPPORTED_CURRENCIES } from '../domain/payment';

export class CreatePaymentDto {
  @IsString()
  @Matches(/^[a-z0-9_-]{2,40}$/)
  receiverId!: string;

  @IsInt()
  @IsPositive()
  @Max(Number.MAX_SAFE_INTEGER)
  amount!: number;

  @IsIn(SUPPORTED_CURRENCIES)
  currency!: string;
}