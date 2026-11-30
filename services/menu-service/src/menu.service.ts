import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Product, Prisma } from './generated/prisma/client';
import { PrismaService } from './prisma.service';
import { CreateCategoryDto, CreateProductDto, PaginationDto, ProductQueryDto, UpdateCategoryDto, UpdateProductDto } from './dto';

export function productWhere(query: ProductQueryDto, publicOnly: boolean): Prisma.ProductWhereInput {
  return {
    ...(publicOnly ? { available: true, category: { active: true } } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.q ? { name: { contains: query.q, mode: 'insensitive' as const } } : {}),
  };
}

export function serializeProduct(product: Product) {
  return { ...product, price: product.price.toFixed(2), currency: 'PEN' as const };
}

@Injectable()
export class MenuService {
  constructor(private readonly prisma: PrismaService) {}

  async categories(query: PaginationDto, publicOnly = true) {
    const where: Prisma.CategoryWhereInput = {
      ...(publicOnly ? { active: true } : {}),
      ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.category.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.category.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { data, meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  async products(query: ProductQueryDto, publicOnly = true) {
    const where = productWhere(query, publicOnly);
    const [products, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.product.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { data: products.map(serializeProduct), meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  async beverageIds() {
    const products = await this.prisma.product.findMany({ where: { category: { name: { equals: 'Bebidas', mode: 'insensitive' } } }, select: { id: true } });
    return { ids: products.map(product => product.id) };
  }

  async product(id: string, publicOnly = true) {
    const product = await this.prisma.product.findFirst({ where: { id, ...(publicOnly ? { available: true, category: { active: true } } : {}) } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    return serializeProduct(product);
  }

  async category(id: string) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) throw new NotFoundException('Categoría no encontrada');
    return category;
  }
  private async uniqueCategory(name:string,id?:string) {
    if(await this.prisma.category.findFirst({where:{name:{equals:name,mode:'insensitive'},...(id?{id:{not:id}}:{})}}))throw new ConflictException('Ya existe una categoría con ese nombre.');
  }
  async createCategory(data: CreateCategoryDto) { await this.uniqueCategory(data.name);return this.prisma.category.create({ data }); }
  async updateCategory(id: string, data: UpdateCategoryDto) { if(data.name)await this.uniqueCategory(data.name,id);return this.prisma.category.update({ where: { id }, data }); }
  deleteCategory(id: string) { return this.prisma.category.update({ where: { id },data:{active:false} }); }

  private async requireCategory(id: string): Promise<void> {
    if (!await this.prisma.category.findUnique({ where: { id }, select: { id: true } })) {
      throw new BadRequestException('categoryId no corresponde a una categoría existente');
    }
  }
  async createProduct(data: CreateProductDto) {
    await this.requireCategory(data.categoryId);
    return serializeProduct(await this.prisma.product.create({ data: { ...data, price: new Prisma.Decimal(data.price) } }));
  }
  async updateProduct(id: string, data: UpdateProductDto) {
    await this.product(id, false);
    if (data.categoryId) await this.requireCategory(data.categoryId);
    return serializeProduct(await this.prisma.product.update({ where: { id }, data: { ...data, ...(data.price !== undefined ? { price: new Prisma.Decimal(data.price) } : {}) } }));
  }
  async associateImage(id:string,imageUrl:string) {
    await this.prisma.product.updateMany({where:{id,imageUrl:null},data:{imageUrl}});
    return this.product(id,false);
  }
  async deleteProduct(id: string) { return serializeProduct(await this.prisma.product.update({ where: { id },data:{available:false} })); }
}
