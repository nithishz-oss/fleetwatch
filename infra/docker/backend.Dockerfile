# One image for the API, worker, simulator and the database setup step.
# TypeScript runs directly with tsx (no separate build step), so the code in the image matches the repo.
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/simulator/package.json apps/simulator/
RUN npm ci --include=dev --include-workspace-root \
      -w @fleet/contracts -w @fleet/core -w @fleet/db -w @fleet/api -w @fleet/worker -w @fleet/simulator \
    && npm cache clean --force

COPY tsconfig.base.json tsconfig.json vitest.config.ts ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/worker ./apps/worker
COPY apps/simulator ./apps/simulator

# vitest writes a temporary config file next to vitest.config.ts
RUN mkdir -p /app/node_modules/.vite /app/node_modules/.vitest && chown node:node /app /app/node_modules/.vite /app/node_modules/.vitest
USER node
CMD ["node_modules/.bin/tsx", "apps/api/src/server.ts"]
