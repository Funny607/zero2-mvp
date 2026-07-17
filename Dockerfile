FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json .npmrc ./
# Keep dependency installation deterministic and verify the pinned Prisma CLI
# before any source is copied into the build context.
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
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./
COPY --from=builder /app/.npmrc ./
EXPOSE 3000
CMD ["node", "dist/src/main.js"]
