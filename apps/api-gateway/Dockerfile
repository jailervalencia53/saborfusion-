FROM node:22-bookworm-slim AS development

WORKDIR /workspace
RUN chown node:node /workspace
USER node
ENV NODE_ENV=development

COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/api-gateway/package.json ./apps/api-gateway/package.json
COPY --chown=node:node services/menu-service/package.json ./services/menu-service/package.json
COPY --chown=node:node services/table-service/package.json ./services/table-service/package.json
COPY --chown=node:node services/order-service/package.json ./services/order-service/package.json
COPY --chown=node:node services/kitchen-service/package.json ./services/kitchen-service/package.json
COPY --chown=node:node apps/web-kitchen/package.json ./apps/web-kitchen/package.json
RUN npm ci --include=dev --no-audit --no-fund

COPY --chown=node:node tsconfig.base.json tsconfig.json ./
COPY --chown=node:node apps/api-gateway ./apps/api-gateway

EXPOSE 3000
CMD ["npm", "run", "start:dev", "--workspace", "@saborfusion/api-gateway"]
