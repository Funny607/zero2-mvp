FROM node:20-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json .npmrc ./
# Use a newer npm 10.x and do not rely on package-lock generated in another environment.
# This avoids accidental Prisma 7 downloads and incomplete node_modules when npm 10.8.2 hits its exit-handler bug.
RUN npm install -g npm@10.9.2 \
  && npm --version \
  && npm install --include=dev --no-audit --no-fund --legacy-peer-deps \
  && npm run verify:deps \
  && ./node_modules/.bin/prisma --version

FROM node:20-bookworm-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run db:generate
RUN npm run build

FROM node:20-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./
COPY --from=builder /app/.npmrc ./
EXPOSE 3000
CMD ["node", "dist/src/main.js"]
