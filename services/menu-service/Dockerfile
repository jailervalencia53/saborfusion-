FROM node:22-bookworm-slim AS development
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
RUN chown node:node /workspace
USER node
ENV NODE_ENV=development
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node apps/api-gateway/package.json ./apps/api-gateway/package.json
COPY --chown=node:node services/menu-service/package.json ./services/menu-service/package.json
COPY --chown=node:node packages/admin-security/package.json ./packages/admin-security/package.json
RUN npm ci --include=dev --no-audit --no-fund
COPY --chown=node:node tsconfig.base.json tsconfig.json ./
COPY --chown=node:node infrastructure ./infrastructure
COPY --chown=node:node services/menu-service ./services/menu-service
# prisma generate no abre conexiones. La URL temporal no contiene credenciales.
RUN MENU_DATABASE_URL=postgresql://localhost/generate npm run build --workspace @saborfusion/menu-service
EXPOSE 3001
CMD ["npm", "run", "start", "--workspace", "@saborfusion/menu-service"]
