import Joi from 'joi';

export function parseCorsOrigins(value: string): string[] {
  return value.split(',').map((origin) => origin.trim()).filter(Boolean);
}

export const environmentSchema = Joi.object({
  ASSISTANT_PROVIDER:Joi.string().valid('ollama','catalog').default('ollama'),
  OLLAMA_BASE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:11434'),
  OLLAMA_MODEL:Joi.string().valid('qwen3:4b','llama3.2:latest').default('qwen3:4b'),
  ASSISTANT_TIMEOUT_MS:Joi.number().integer().min(100).max(60000).default(25000),
  ASSISTANT_MAX_CONCURRENT:Joi.number().integer().min(1).max(4).default(1),
  ASSISTANT_RATE_LIMIT:Joi.number().integer().min(1).max(120).default(20),
  PERSONAL_DB_PASSWORD:Joi.string().allow('').default(''),
  PERSONAL_DB_HOST:Joi.string().default('127.0.0.1'),PERSONAL_DB_PORT:Joi.number().port().default(15432),
  PERSONAL_DB_USER:Joi.string().default('personal_service'),PERSONAL_DB_NAME:Joi.string().default('saborfusion_personal'),
  PERSONAL_CREDENTIAL_KEY:Joi.string().allow('').pattern(/^[a-f0-9]{64}$/).default(''),
  CASHIER_PASSWORD_HASH:Joi.string().allow('').pattern(/^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/).default(''),
  CASHIER_ACCESS_KEY:Joi.string().min(32).allow('').default(''),
  CASHIER_SERVICE_URL:Joi.string().uri({scheme:['http','https']}).default('http://127.0.0.1:3006'),
  WAITER_PASSWORD_HASH: Joi.string().allow('').pattern(/^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/).default(''),
  KITCHEN_PASSWORD_HASH: Joi.string().allow('').pattern(/^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/).default(''),
  STAFF_ACCESS_KEY: Joi.string().min(32).allow('').default(''),
  KITCHEN_STAFF_ACCESS_KEY: Joi.string().min(32).allow('').default(''),
  BILLING_ADMIN_SERVICE_KEY:Joi.string().min(32).allow('').default(''),BILLING_STAFF_SERVICE_KEY:Joi.string().min(32).allow('').default(''),
  ADMIN_USERNAME:Joi.string().pattern(/^[a-zA-Z0-9._-]{3,64}$/).default('admin'),
  ADMIN_PASSWORD_HASH:Joi.string().allow('').pattern(/^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/).default(''),
  ADMIN_SESSION_TTL_SECONDS:Joi.number().integer().min(60).max(28800).default(7200),
  ADMIN_COOKIE_SECURE:Joi.when('NODE_ENV',{is:'production',then:Joi.boolean().valid(true).required(),otherwise:Joi.boolean().default(false)}),
  ADMIN_ALLOWED_ORIGINS:Joi.when('NODE_ENV',{is:'production',then:Joi.string().required(),otherwise:Joi.string().default('http://127.0.0.1:5173,http://localhost:5173')}).custom((value:string,helpers)=>{
    try{for(const origin of value.split(',').map(v=>v.trim())){const url=new URL(origin);if(url.origin!==origin||!['http:','https:'].includes(url.protocol)||helpers.state.ancestors[0]?.NODE_ENV==='production'&&url.protocol!=='https:')return helpers.error('any.invalid');}return value;}catch{return helpers.error('any.invalid');}
  }),
  REDIS_HOST:Joi.string().default('127.0.0.1'),REDIS_PORT:Joi.number().integer().min(1).max(65535).default(6379),REDIS_PASSWORD:Joi.string().allow('').default(''),
  MENU_ADMIN_API_KEY:Joi.string().allow('').default(''),TABLE_ADMIN_API_KEY:Joi.string().allow('').default(''),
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
