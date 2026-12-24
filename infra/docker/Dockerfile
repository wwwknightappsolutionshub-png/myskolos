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
RUN pnpm --filter @myskolos/web build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@11.0.9 --activate
WORKDIR /repo
COPY --from=build /repo /repo
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
WORKDIR /repo