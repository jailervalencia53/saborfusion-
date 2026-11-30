import { Body, Controller, Header, Headers, Param, ParseUUIDPipe, Patch, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ArrayMaxSize, IsArray, IsInt, IsUUID, Max, Min } from 'class-validator';
import { createHash, timingSafeEqual } from 'node:crypto';
import { InventoryService } from './inventory.service';

class StockLookupDto {
  @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) ids!: string[];
}

class StockUpdateDto {
  @IsInt() @Min(0) @Max(1000000) quantity!: number;
  @IsInt() @Min(0) @Max(2147483647) version!: number;
}

@Controller('internal/inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService, private readonly config: ConfigService) {}

  private authorize(auth?: string): void {
    const expected = this.config.get<string>('BILLING_ADMIN_SERVICE_KEY');
    const digest = (value: string) => createHash('sha256').update(value).digest();
    if (!expected || !auth?.startsWith('Bearer ') || auth.length > 256 ||
      !timingSafeEqual(digest(auth.slice(7)), digest(expected))) throw new UnauthorizedException();
  }

  @Post('lookup')
  @Header('Cache-Control', 'no-store')
  lookup(@Body() body: StockLookupDto, @Headers('authorization') auth?: string) {
    this.authorize(auth);
    return this.inventory.lookup(body.ids);
  }

  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  set(@Param('id', new ParseUUIDPipe()) productId: string, @Body() body: StockUpdateDto, @Headers('authorization') auth?: string) {
    this.authorize(auth);
    return this.inventory.set(productId, body.quantity, body.version);
  }
}
