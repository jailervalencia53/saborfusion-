import Joi from 'joi';

export const environmentSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  MENU_PORT: Joi.number().integer().min(1).max(65535).default(3001),
  MENU_DATABASE_URL: Joi.string().uri({ scheme: ['postgresql', 'postgres'] }).required(),
  MENU_ADMIN_ENABLED: Joi.boolean().default(false),
  MENU_ADMIN_API_KEY: Joi.when('MENU_ADMIN_ENABLED', {
    is: true,
    then: Joi.string().min(32).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
});
