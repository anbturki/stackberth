FROM oven/bun:1.4.2-alpine AS base
WORKDIR /app

FROM base AS pruner
RUN bun add -g turbo@2.11.17
COPY . .
RUN turbo prune @stackberth/api --docker

FROM base AS builder
COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/full/ .
RUN bun install --frozen-lockfile

FROM base AS runner
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 appgroup && \
    adduser --system --uid 1001 appuser

COPY --from=builder --chown=appuser:appgroup /app ./

USER appuser
WORKDIR /app/apps/api
EXPOSE 3601
CMD ["bun", "src/index.ts"]
