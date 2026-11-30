import { normalize } from './policy';

const choices = /\b(?:sin (?:la |el )?(?:cebolla(?: roja)?|sal|aji|picante|tomate|ajo|culantro|limon|mayonesa|perejil|aceitunas?)|poco picante|poca sal|(?:aji|limon|cebolla) aparte)\b/g;

export function preparationRequest(message: string) {
  const text = normalize(message).replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  const observations = [...new Set([...text.matchAll(choices)].map(match => match[0]
    .replace(/\bsin (?:la|el) /, 'sin ').replace(/\baji\b/g, 'ají').replace(/\blimon\b/g, 'limón')))];
  if (!observations.length) return null;
  const dish = text.replace(choices, ' ').replace(/\b(?:pero|por favor|porfa|gracias)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const notes = observations.join(', ');
  return { dish, notes: notes.charAt(0).toUpperCase() + notes.slice(1) };
}
