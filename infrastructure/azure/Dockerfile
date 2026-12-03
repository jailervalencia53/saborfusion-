FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
RUN chown node:node /workspace
USER node
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/api-gateway/package.json ./apps/api-gateway/package.json
COPY --chown=node:node apps/web-client/package.json ./apps/web-client/package.json
COPY --chown=node:node apps/web-kitchen/package.json ./apps/web-kitchen/package.json
COPY --chown=node:node apps/web-staff/package.json ./apps/web-staff/package.json
COPY --chown=node:node services/menu-service/package.json ./services/menu-service/package.json
COPY --chown=node:node services/table-service/package.json ./services/table-service/package.json
COPY --chown=node:node services/order-service/package.json ./services/order-service/package.json
COPY --chown=node:node services/kitchen-service/package.json ./services/kitchen-service/package.json
COPY --chown=node:node services/notification-service/package.json ./services/notification-service/package.json
COPY --chown=node:node services/cashier-service/package.json ./services/cashier-service/package.json
COPY --chown=node:node packages/admin-security/package.json ./packages/admin-security/package.json
RUN npm ci --include=dev --no-audit --no-fund
COPY --chown=node:node tsconfig.base.json tsconfig.json ./
COPY --chown=node:node apps ./apps
COPY --chown=node:node services ./services
COPY --chown=node:node packages ./packages
COPY --chown=node:node infrastructure ./infrastructure
# Generate Prisma clients without opening a database connection.
RUN MENU_DATABASE_URL=postgresql://localhost/generate npm run build --workspace @saborfusion/menu-service \
 && TABLE_DATABASE_URL=postgresql://localhost/generate npm run build --workspace @saborfusion/table-service \
 && ORDER_DATABASE_URL=postgresql://localhost/generate npm run build --workspace @saborfusion/order-service \
 && KITCHEN_DATABASE_URL=postgresql://localhost/generate npm run build --workspace @saborfusion/kitchen-service \
 && npm run build --workspace @saborfusion/notification-service \
 && npm run build --workspace @saborfusion/cashier-service \
 && npm run build --workspace @saborfusion/api-gateway
RUN VITE_API_BASE_URL=/api VITE_REALTIME_BASE_URL= npm run build:web

FROM build AS backend
ENV NODE_ENV=production
RUN mkdir -p /workspace/data/menu-images
# One shared image for all services. Prisma CLI is retained to deploy migrations.
# Services run compiled JavaScript, never the development watcher.
CMD ["node", "apps/api-gateway/dist/main.js"]

FROM caddy:2.10.2-alpine AS web
COPY --from=build /workspace/apps/web-client/dist /srv
COPY infrastructure/azure/Caddyfile /etc/caddy/Caddyfile
