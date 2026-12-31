FROM node:22-bookworm-slim AS base
WORKDIR /app

FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"

FROM manifests AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM manifests AS production-deps
# Keep the pnpm store outside node_modules so it stays out of the runtime image.
RUN pnpm --filter @shortlist/api... install --prod --frozen-lockfile --store-dir /pnpm/store

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data
RUN install -d -m 0700 -o node -g node /data
# Preserve pnpm's relative symlinks between the API, contracts and virtual store.
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=production-deps /app/apps/api ./apps/api
COPY --from=production-deps /app/packages/contracts ./packages/contracts
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY apps/api/migrations ./apps/api/migrations
USER node
EXPOSE 3000
CMD ["sh", "-ec", "node apps/api/dist/cli/migrate.js && exec node apps/api/dist/server.js"]
