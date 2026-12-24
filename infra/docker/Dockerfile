# Production demo image — API, web, worker, and migration tooling from one build.
# Build: docker build -f infra/docker/Dockerfile -t myskolos/demo-app:local .
# Not started against a live host until operator runs the single-VPS runbook.

FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@11.0.9 --activate
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
COPY contracts ./contracts
COPY scripts ./scripts
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production
RUN pnpm --filter @myskolos/contracts build
RUN pnpm --filter @myskolos/db build
RUN pnpm --filter @myskolos/observability build
RUN pnpm --filter @myskolos/api build
RUN pnpm --filter @myskolos/worker build
# `next build` loads Payload config; placeholders are overwritten at container runtime by compose `.env`.
ENV NEXT_PHASE=phase-production-build \
    PAYLOAD_SECRET=docker-build-placeholder-min-32-characters \
    MARKETING_DATABASE_URL=postgres://payload_build:payload_build@127.0.0.1:5432/payload_build \
    NEXT_PUBLIC_SERVER_URL=http://127.0.0.1:3000
RUN pnpm --filter @myskolos/web build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@11.0.9 --activate
WORKDIR /repo
COPY --from=build /repo /repo
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
WORKDIR /repo