import Joi from 'joi';

export function parseCorsOrigins(value: string): string[] {
  return value.split(',').map((origin) => origin.trim()).filter(Boolean);
}

export const environmentSchema = Joi.object({
  NOTIFICATION_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3005'),
  KITCHEN_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3004'),
  ORDER_SERVICE_URL: Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3003'),
  TABLE_SERVICE_URL: Joi.string().uri({ scheme: ['http', 'https'] }).default('http://127.0.0.1:3002'),
  TABLE_HTTP_TIMEOUT_MS: Joi.number().integer().min(100).max(30000).default(5000),
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().integer().min(1).max(65535).default(3000),
  MENU_SERVICE_URL: Joi.string().uri({ scheme: ['http', 'https'] }).default('http://127.0.0.1:3001'),
  MENU_HTTP_TIMEOUT_MS: Joi.number().integer().min(100).max(30000).default(3000),
  CORS_ORIGINS: Joi.string()
    .allow('')
    .default('http://localhost:5173')
    .custom((value: string, helpers) => {
      for (const origin of parseCorsOrigins(value)) {
        try {
          const url = new URL(origin);
          if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) {
            return helpers.error('any.invalid');
          }
        } catch {
          return helpers.error('any.invalid');
        }
      }
      return value;
    })
    .messages({ 'any.invalid': 'CORS_ORIGINS debe contener orígenes HTTP(S) separados por comas, sin rutas ni comodines' }),
});
