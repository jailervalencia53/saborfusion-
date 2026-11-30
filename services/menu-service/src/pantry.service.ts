import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { IngredientUnit, Prisma } from './generated/prisma/client';
import { PrismaService } from './prisma.service';

interface IngredientInput { name: string; unit: IngredientUnit; quantity: string | null; lowStockThreshold?: string | null }

@Injectable()
export class PantryService {
  constructor(private readonly db: PrismaService) {}

  async ingredients() {
    return { data: await this.db.ingredient.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }] }) };
  }

  async save(input: IngredientInput, edit?: { id: string; version: number }) {
    const data = {
      name: input.name.trim(), unit: input.unit, quantity: input.quantity,
      ...(input.lowStockThreshold !== undefined ? { lowStockThreshold: input.lowStockThreshold } : {}),
    };
    try {
      if (!edit) return await this.db.ingredient.create({ data });
      return await this.db.ingredient.update({
        where: { id: edit.id, version: edit.version },
        data: { ...data, version: { increment: 1 } },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === 'P2002') throw new ConflictException('Ya existe un insumo con ese nombre.');
      if (error.code === 'P2025') throw new ConflictException('El insumo cambió. Actualiza la lista antes de guardar otra vez.');
      throw error;
    }
  }

  async recipes() {
    const products = await this.db.product.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, recipe: { select: { version: true, items: { select: { ingredientId: true } } } } },
    });
    return { data: products.map(({ id, name, recipe }) => ({
      productId: id,
      name,
      version: recipe?.version ?? 0,
      ingredientIds: recipe?.items.map(item => item.ingredientId) ?? [],
    })) };
  }

  async setRecipe(productId: string, ingredientIds: string[], version: number) {
    return this.db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Product" WHERE id = ${productId}::uuid FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Producto no encontrado.');
      const recipe = await tx.productRecipe.findUnique({ where: { productId } });
      if ((recipe?.version ?? 0) !== version) throw new ConflictException('La receta cambió. Actualiza la lista antes de guardar otra vez.');
      if (await tx.ingredient.count({ where: { id: { in: ingredientIds } } }) !== ingredientIds.length) {
        throw new BadRequestException('Uno o más insumos no están registrados.');
      }
      if (recipe) {
        await tx.productIngredient.deleteMany({ where: { productId } });
        await tx.productRecipe.update({ where: { productId }, data: { version: { increment: 1 } } });
      } else {
        await tx.productRecipe.create({ data: { productId, version: 1 } });
      }
      await tx.productIngredient.createMany({ data: ingredientIds.map(ingredientId => ({ productId, ingredientId })) });
      return { productId, ingredientIds, version: version + 1 };
    });
  }
}
