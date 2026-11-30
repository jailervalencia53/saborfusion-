import type { IngredientUnit, Prisma } from './generated/prisma/client';

// Listas iniciales editables. Se deja el saldo vacío hasta el conteo físico.
const ingredients: Record<IngredientUnit, string[]> = {
  KG: [
    'Papa', 'Papa amarilla', 'Ají amarillo', 'Ají limo', 'Ají panca', 'Queso fresco', 'Aceituna',
    'Pollo', 'Corazón de res', 'Lomo de res', 'Choclo', 'Arroz', 'Cebolla roja', 'Tomate',
    'Ajo', 'Limón', 'Culantro', 'Pescado', 'Mariscos', 'Yuca', 'Camote', 'Harina de trigo',
    'Pan', 'Galleta de soda', 'Sal', 'Pimienta', 'Comino', 'Azúcar', 'Maíz morado',
    'Piña', 'Manzana', 'Fécula de camote', 'Canela', 'Clavo de olor',
  ],
  L: ['Aceite vegetal', 'Vinagre', 'Sillao', 'Leche', 'Leche evaporada', 'Leche condensada', 'Mayonesa'],
  UNIT: ['Huevo', 'Coca Cola embotellada', 'Inka Kola embotellada'],
};

const recipes: Record<string, string[]> = {
  'Papa a la huancaína': ['Papa', 'Ají amarillo', 'Queso fresco', 'Leche evaporada', 'Galleta de soda', 'Aceite vegetal', 'Huevo', 'Aceituna', 'Sal'],
  'Causa limeña': ['Papa amarilla', 'Limón', 'Ají amarillo', 'Pollo', 'Mayonesa', 'Aceite vegetal', 'Sal'],
  'Anticuchos': ['Corazón de res', 'Ají panca', 'Vinagre', 'Ajo', 'Comino', 'Pimienta', 'Sal', 'Aceite vegetal', 'Papa', 'Choclo'],
  'Lomo saltado': ['Lomo de res', 'Cebolla roja', 'Tomate', 'Arroz', 'Papa', 'Ají amarillo', 'Ajo', 'Sillao', 'Vinagre', 'Aceite vegetal', 'Sal', 'Pimienta'],
  'Ají de gallina': ['Pollo', 'Ají amarillo', 'Pan', 'Leche evaporada', 'Cebolla roja', 'Ajo', 'Arroz', 'Papa', 'Huevo', 'Aceituna', 'Sal', 'Aceite vegetal'],
  'Arroz con pollo': ['Arroz', 'Pollo', 'Culantro', 'Cebolla roja', 'Ají amarillo', 'Ajo', 'Limón', 'Aceite vegetal', 'Sal', 'Pimienta'],
  'Ceviche clásico': ['Pescado', 'Limón', 'Cebolla roja', 'Ají limo', 'Culantro', 'Camote', 'Choclo', 'Sal'],
  'Arroz con mariscos': ['Arroz', 'Mariscos', 'Ají amarillo', 'Ají panca', 'Cebolla roja', 'Ajo', 'Tomate', 'Culantro', 'Aceite vegetal', 'Sal'],
  'Jalea mixta': ['Pescado', 'Mariscos', 'Harina de trigo', 'Yuca', 'Cebolla roja', 'Limón', 'Ají limo', 'Culantro', 'Aceite vegetal', 'Sal'],
  'Suspiro a la limeña': ['Leche evaporada', 'Leche condensada', 'Huevo', 'Azúcar', 'Canela'],
  'Mazamorra morada': ['Maíz morado', 'Piña', 'Manzana', 'Fécula de camote', 'Canela', 'Clavo de olor', 'Azúcar', 'Limón'],
  'Arroz con leche': ['Arroz', 'Leche', 'Azúcar', 'Canela', 'Clavo de olor'],
  'Chicha Morada': ['Maíz morado', 'Piña', 'Canela', 'Clavo de olor', 'Azúcar', 'Limón'],
  'Coca Cola': ['Coca Cola embotellada'],
  'Inka Kola': ['Inka Kola embotellada'],
};

const key = (name: string) => name.trim().toLocaleLowerCase('es');

export async function seedPantry(tx: Prisma.TransactionClient) {
  const units = Object.entries(ingredients) as [IngredientUnit, string[]][];
  await tx.ingredient.createMany({
    data: units.flatMap(([unit, names]) => names.map(name => ({ name, unit }))),
    skipDuplicates: true,
  });
  const saved = new Map((await tx.ingredient.findMany({ select: { name: true, id: true } })).map(item => [key(item.name), item.id]));
  const catalog = new Map(Object.entries(recipes).map(([name, names]) => [key(name), names]));
  const products = await tx.product.findMany({ select: { id: true, name: true, recipe: { select: { productId: true } } } });
  for (const { id, name, recipe } of products) {
    const names = catalog.get(key(name));
    if (recipe || !names) continue;
    const created = await tx.productRecipe.createMany({ data: { productId: id }, skipDuplicates: true });
    if (created.count) {
      await tx.productIngredient.createMany({ data: names.map(name => ({ productId: id, ingredientId: saved.get(key(name))! })) });
    }
  }
}
