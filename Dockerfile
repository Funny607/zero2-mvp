FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json .npmrc ./
COPY prisma/schema.prisma ./prisma/schema.prisma
# package.json runs `prisma generate` during postinstall, so the schema must be
# present before npm ci. Keep dependency installation deterministic and verify
# the pinned Prisma CLI before the remaining source is copied.
RUN npm install -g npm@10.9.2 \
  && npm --version \
  && npm ci --include=dev --no-audit --no-fund --legacy-peer-deps \
  && npm run verify:deps \
  && ./node_modules/.bin/prisma --version

FROM node:22-bookworm-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run db:generate
RUN npm run build
RUN npm prune --omit=dev --no-audit --no-fund --legacy-peer-deps

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/dist ./dist
COPY --chown=node:node --from=builder /app/prisma ./prisma
COPY --chown=node:node --from=builder /app/config ./config
COPY --chown=node:node --from=builder /app/scripts/verify-database.mjs ./scripts/verify-database.mjs
COPY --chown=node:node --from=builder /app/scripts/disable-clinical-one-sync.mjs ./scripts/disable-clinical-one-sync.mjs
COPY --chown=node:node --from=builder /app/package.json ./
COPY --chown=node:node --from=builder /app/package-lock.json ./
COPY --chown=node:node --from=builder /app/.npmrc ./
RUN install -d -o node -g node -m 0770 /app/data/uploads /run/zero2-secrets
USER node
EXPOSE 3000
CMD ["node", "dist/src/main.js"]
