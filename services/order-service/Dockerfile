FROM node:22-bookworm-slim AS development
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
RUN chown node:node /workspace
USER node
ENV NODE_ENV=development
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/api-gateway/package.json ./apps/api-gateway/package.json
COPY --chown=node:node apps/web-client/package.json ./apps/web-client/package.json
COPY --chown=node:node services/menu-service/package.json ./services/menu-service/package.json
COPY --chown=node:node services/table-service/package.json ./services/table-service/package.json
COPY --chown=node:node services/order-service/package.json ./services/order-service/package.json
COPY --chown=node:node services/kitchen-service/package.json ./services/kitchen-service/package.json
COPY --chown=node:node apps/web-kitchen/package.json ./apps/web-kitchen/package.json
COPY --chown=node:node apps/web-staff/package.json ./apps/web-staff/package.json
COPY --chown=node:node services/notification-service/package.json ./services/notification-service/package.json
COPY --chown=node:node packages/admin-security/package.json ./packages/admin-security/package.json
COPY --chown=node:node services/cashier-service/package.json ./services/cashier-service/package.json
RUN npm ci --include=dev --no-audit --no-fund
COPY --chown=node:node tsconfig.base.json tsconfig.json ./
COPY --chown=node:node infrastructure/order-db.cjs ./infrastructure/order-db.cjs
COPY --chown=node:node services/order-service ./services/order-service
RUN ORDER_DATABASE_URL=postgresql://localhost/generate npm run build --workspace @saborfusion/order-service
EXPOSE 3003
CMD ["npm", "run", "start", "--workspace", "@saborfusion/order-service"]
