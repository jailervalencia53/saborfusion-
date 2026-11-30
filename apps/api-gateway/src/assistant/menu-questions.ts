import { money, normalize, relevance, type MenuProduct } from './policy';

interface Category {
  id: string;
  name: string;
}

interface MenuAnswer {
  message: string;
  products?: (MenuProduct & { quantity: number })[];
}

const categoryAliases = [
  [/\b(?:aperitivos?|entradas?)\b/, /\bentradas?\b/],
  [/\b(?:platos? (?:fuertes?|principales?)|fondos?|crioll[oa]s?|almorz\w*|almuerzos?|cenar|cenas?)\b/, /\b(?:fondos?|crioll[oa]s?)\b/],
  [/\b(?:mariscos?|pescados?|comida marina)\b/, /\b(?:mar|costa|mariscos?|pescados?)\b/],
  [/\b(?:bebidas?|refrescos?|cocteles?|gaseosas?)\b/, /\b(?:bebidas?|refrescos?|cocteles?)\b/],
  [/\b(?:postres?|dulces?)\b/, /\bpostres?\b/],
] as const;

function words(text: string): string {
  return normalize(text).replace(/[^a-z0-9]+/g, ' ').trim();
}

function containsPhrase(sentence: string, phrase: string): boolean {
  return !!phrase && (' ' + sentence + ' ').includes(' ' + phrase + ' ');
}

export function menuCategory(message: string, categories: Category[]): Category | undefined {
  const question = words(message);
  return categories.find(category => containsPhrase(question, words(category.name))) ??
    categories.find(category => categoryAliases.some(([inQuestion, inName]) =>
      inQuestion.test(question) && inName.test(words(category.name))));
}

function boundedLines(lines: string[]): string {
  const result: string[] = [];
  let characters = 0;
  for (const line of lines) {
    if (characters + line.length > 1650) {
      result.push('Puedes preguntar por una categoría o por un plato para ver más detalles.');
      break;
    }
    result.push(line);
    characters += line.length + 1;
  }
  return result.join('\n');
}

export function menuAnswer(
  message: string,
  categories: Category[],
  products: MenuProduct[],
  category?: Category
): MenuAnswer | undefined {
  const question = words(message);
  if (/\b(?:categorias?|secciones de la carta|tipos de platos)\b/.test(question)) {
    return { message: categories.length
      ? boundedLines(['Estas son las categorías de la carta:', ...categories.map(group => {
        const count = products.filter(product => product.categoryId === group.id).length;
        return '• ' + group.name + ' (' + count + ' disponibles)';
      })])
      : 'Por ahora no encuentro categorías activas en la carta.' };
  }

  const asksAdvice = /\b(?:recomien\w*|sugier\w*|sugeren\w*|aconsej\w*)\b/.test(question);
  const listMenu = !asksAdvice && (/^(?:menu|carta)$|\b(?:menu completo|carta completa|lista de platos|ver (?:la |el )?(?:carta|menu))\b|\b(?:que|cuales)\b.{0,28}\b(?:platos?|productos?|opciones|entradas|fondos|postres|bebidas|mariscos)\b/.test(question));
  const lookup = /\b(?:tienen|tienes|hay|venden|sirven|cuesta|cuestan|vale|precio|precios|disponible|disponibilidad)\b/.test(question);
  const wantsItem = /^(?:quiero|me gustaria|dame|agrega|anade|tienen|tienes)\b/.test(question);
  const exact = products.filter(product => containsPhrase(question, words(product.name)));

  if (exact.length || ((lookup || wantsItem) && !listMenu && !category)) {
    const matching = exact.length ? exact : products.filter(product => relevance(product, message) > 0);
    if (matching.length) {
      const found = matching.slice(0, 3);
      const description = found.length === 1 ? found[0]!.description.trim().slice(0, 420) : '';
      return {
        message: boundedLines([
          found.length === 1 ? 'En la carta tenemos:' : 'Estas opciones coinciden con tu consulta:',
          ...found.map(product => '• ' + product.name + ' · ' + money(product.priceCents) + ' · ' + product.categoryName),
          ...(description ? [description] : []),
          'Para añadirlo a tu selección, pulsa Agregar al carrito.',
        ]),
        products: found.map(product => ({ ...product, quantity: 1 })),
      };
    }
    if (lookup) return { message: 'No encontré ese producto entre las opciones disponibles. Pregúntame por una categoría, prueba con otro nombre o consulta la carta completa.' };
  }

  if (listMenu || (category && lookup) || (category && question === words(category.name))) {
    const groups = category ? [category] : categories;
    const lines = groups.flatMap(group => {
      const rows = products.filter(product => product.categoryId === group.id);
      return rows.length ? [group.name, ...rows.map(product => '• ' + product.name + ' · ' + money(product.priceCents))] : [];
    });
    return { message: lines.length
      ? boundedLines(['Estas son las opciones disponibles en la carta:', ...lines])
      : 'Por ahora no hay productos disponibles para esa sección de la carta.' };
  }
}
