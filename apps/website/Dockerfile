# syntax=docker/dockerfile:1.7

# The hosted marketing site (openathlete.org). Self-hosted instances don't
# need it: .github/workflows/hosted-frontends.yml builds it for the hosted
# instance only, with its public settings baked in.

# ---- Build stage ----
FROM node:22.23.4-alpine AS build
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/website/package.json apps/website/package.json
COPY libs/shared/package.json libs/shared/package.json

RUN pnpm install --frozen-lockfile

COPY . .

WORKDIR /app/libs/shared
RUN pnpm build

# NEXT_PUBLIC_* values are inlined in the pages at build time
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
ARG NEXT_PUBLIC_POSTHOG_HOST

WORKDIR /app/apps/website
ENV NEXT_TELEMETRY_DISABLED=1
RUN NEXT_OUTPUT=standalone pnpm build

# ---- Runtime stage ----
FROM node:22.23.4-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# The standalone server, then the files it serves itself
COPY --from=build --chown=node:node /app/apps/website/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/website/.next/static ./apps/website/.next/static
COPY --from=build --chown=node:node /app/apps/website/public ./apps/website/public

# Revalidated pages and resized images: mount a volume here to keep them
# across deployments
RUN mkdir -p apps/website/.next/cache && chown node:node apps/website/.next/cache

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO /dev/null http://127.0.0.1:3000/robots.txt || exit 1

CMD ["node", "apps/website/server.js"]
