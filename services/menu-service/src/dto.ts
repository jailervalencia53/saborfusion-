import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown => typeof value === 'string' ? value.trim() : value;
const present = (_object: unknown, value: unknown): boolean => value !== undefined;
// Solo rutas estáticas locales de platos o URL HTTP(S), nunca rutas de disco ni scripts.
const imagePattern = /^(?:\/api\/media\/[a-f0-9-]{36}\.webp|\/images\/platos\/(?:[\w-]|%[\da-fA-F]{2})+\.(?:jpe?g|png|webp)|https?:\/\/[^\s]+)$/i;

export class PaginationDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000)
  page = 1;

  @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit = 20;

  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100)
  q?: string;
}

export class ProductQueryDto extends PaginationDto {
  @IsOptional() @IsUUID()
  categoryId?: string;
}

export class CreateCategoryDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100)
  name!: string;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000)
  description?: string | null;

  @ValidateIf(present) @IsBoolean()
  active?: boolean;
}

export class UpdateCategoryDto {
  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(100)
  name?: string;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000)
  description?: string | null;

  @ValidateIf(present) @IsBoolean()
  active?: boolean;
}

export class CreateProductDto {
  @IsUUID()
  categoryId!: string;

  @Transform(trim) @IsString() @MinLength(1) @MaxLength(150)
  name!: string;

  @Transform(trim) @IsString() @MinLength(1) @MaxLength(2000)
  description!: string;

  // Importe decimal como texto: evita redondeos binarios en el contrato HTTP.
  @IsString() @Matches(/^(?!0+(?:\.0+)?$)\d{1,8}(?:\.\d{1,2})?$/)
  price!: string;

  @IsOptional() @Matches(imagePattern) @MaxLength(2048)
  imageUrl?: string | null;

  @ValidateIf(present) @IsBoolean()
  available?: boolean;

  @IsInt() @Min(1) @Max(240)
  preparationMinutes!: number;
}

export class UpdateProductDto {
  @ValidateIf(present) @IsUUID()
  categoryId?: string;

  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(150)
  name?: string;

  @ValidateIf(present) @Transform(trim) @IsString() @MinLength(1) @MaxLength(2000)
  description?: string;

  @ValidateIf(present) @IsString() @Matches(/^(?!0+(?:\.0+)?$)\d{1,8}(?:\.\d{1,2})?$/)
  price?: string;

  @IsOptional() @Matches(imagePattern) @MaxLength(2048)
  imageUrl?: string | null;

  @ValidateIf(present) @IsBoolean()
  available?: boolean;

  @ValidateIf(present) @IsInt() @Min(1) @Max(240)
  preparationMinutes?: number;
}
