import { IsBoolean, IsIn, IsInt, Matches, Max, Min, ValidateIf } from 'class-validator';
import { QR_TOKEN_PATTERN } from './security';
const present = (_object: unknown, value: unknown): boolean => value !== undefined;
export class ResolveQrDto { @Matches(QR_TOKEN_PATTERN) token!: string; }
export class QrStatusDto { @IsBoolean() active!:boolean; }
export class CreateTableDto {
  @IsInt() @Min(1) @Max(999) number!: number;
  @IsInt() @Min(1) @Max(30) capacity!: number;
}
export class UpdateTableDto {
  @ValidateIf(present) @IsInt() @Min(1) @Max(999) number?: number;
  @ValidateIf(present) @IsInt() @Min(1) @Max(30) capacity?: number;
  @ValidateIf(present) @IsBoolean() active?: boolean;
  // OCCUPIED solo lo determina una sesión, nunca un parámetro del cliente.
  @ValidateIf(present) @IsIn(['AVAILABLE', 'OUT_OF_SERVICE']) status?: 'AVAILABLE' | 'OUT_OF_SERVICE';
}
