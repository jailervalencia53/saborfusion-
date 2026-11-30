FROM node:22-bookworm-slim AS development
WORKDIR /workspace
RUN chown node:node /workspace
USER node
COPY --chown=node:node package.json package-lock.json tsconfig.base.json ./
COPY --chown=node:node apps/api-gateway/package.json ./apps/api-gateway/package.json
COPY --chown=node:node apps/web-client/package.json ./apps/web-client/package.json
COPY --chown=node:node apps/web-kitchen/package.json ./apps/web-kitchen/package.json
COPY --chown=node:node apps/web-staff/package.json ./apps/web-staff/package.json
COPY --chown=node:node services/menu-service/package.json ./services/menu-service/package.json
COPY --chown=node:node services/table-service/package.json ./services/table-service/package.json
COPY --chown=node:node services/order-service/package.json ./services/order-service/package.json
COPY --chown=node:node services/kitchen-service/package.json ./services/kitchen-service/package.json
COPY --chown=node:node services/notification-service/package.json ./services/notification-service/package.json
COPY --chown=node:node packages/admin-security/package.json ./packages/admin-security/package.json
COPY --chown=node:node services/cashier-service/package.json ./services/cashier-service/package.json
RUN npm ci --include=dev --no-audit --no-fund
COPY --chown=node:node infrastructure/cashier-db.cjs infrastructure/cashier-migrate.cjs ./infrastructure/
COPY --chown=node:node services/cashier-service ./services/cashier-service
RUN npm run build --workspace @saborfusion/cashier-service
EXPOSE 3006
CMD ["sh", "-c", "npm run db:migrate --workspace @saborfusion/cashier-service && npm run start --workspace @saborfusion/cashier-service"]
