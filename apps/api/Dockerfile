FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

FROM base AS build
RUN npm ci --workspace=@repo-board/api --include-workspace-root=false
COPY apps/api apps/api
RUN npm run build -w @repo-board/api

FROM base AS prod-deps
RUN npm ci --omit=dev --workspace=@repo-board/api --include-workspace-root=false

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
RUN mkdir -p /data && chown -R node:node /data /app
USER node
ENV DATA_DIR=/data
EXPOSE 3000
CMD ["node", "apps/api/dist/start.js"]
