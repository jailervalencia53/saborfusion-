import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsInt, IsOptional, IsUUID, Matches, MaxLength, Min, ValidateIf } from 'class-validator';
import { AdminGuard } from './admin.guard';
import { IngredientUnit } from './generated/prisma/client';
import { PantryService } from './pantry.service';

const decimal = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/;

class IngredientDto {
  @Matches(/\S/u) @MaxLength(100) name!: string;
  @IsEnum(IngredientUnit) unit!: IngredientUnit;
  @ValidateIf((_, value: unknown) => value !== null)
  @Matches(decimal) quantity!: string | null;
  @IsOptional() @Matches(decimal) lowStockThreshold?: string | null;
}

class IngredientUpdateDto extends IngredientDto {
  @IsInt() @Min(0) version!: number;
}

class RecipeUpdateDto {
  @IsArray() @ArrayMaxSize(150) @ArrayUnique() @IsUUID('all', { each: true }) ingredientIds!: string[];
  @IsInt() @Min(0) version!: number;
}

@Controller('admin')
@UseGuards(AdminGuard)
export class PantryController {
  constructor(private readonly pantry: PantryService) {}

  @Get('ingredients') @Header('Cache-Control', 'no-store')
  ingredients() { return this.pantry.ingredients(); }

  @Post('ingredients')
  create(@Body() body: IngredientDto) { return this.pantry.save(body); }

  @Patch('ingredients/:id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: IngredientUpdateDto) {
    return this.pantry.save(body, { id, version: body.version });
  }

  @Get('recipes') @Header('Cache-Control', 'no-store')
  recipes() { return this.pantry.recipes(); }

  @Patch('recipes/:id')
  setRecipe(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: RecipeUpdateDto) {
    return this.pantry.setRecipe(id, body.ingredientIds.map(id => id.toLowerCase()), body.version);
  }
}
