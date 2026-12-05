# syntax=docker/dockerfile:1

FROM oven/bun:1-debian AS web-builder
WORKDIR /app/web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY web/ ./
RUN bun run build

FROM oven/bun:1-debian AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1-debian AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY src ./src
COPY --from=web-builder /app/web/dist ./web/dist

RUN mkdir -p /app/data /media

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3847 \
    BROLL_DB_PATH=/app/data/broll.db \
    MEDIA_ROOT=/media

EXPOSE 3847

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["bun", "run", "src/server/index.ts"]
