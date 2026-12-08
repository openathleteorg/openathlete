# syntax=docker/dockerfile:1.7

# ---- Build stage ----
# The bundle is the same on every architecture: build it once, on the
# builder's own platform. Emulating arm64 made the release build take hours.
FROM --platform=$BUILDPLATFORM node:22.23.4-alpine AS build
WORKDIR /app

# Install pnpm
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

# Copy monorepo manifests for better caching
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/package.json
COPY libs/shared/package.json libs/shared/package.json

# Install dependencies (Hoisted with pnpm)
RUN pnpm install --frozen-lockfile

# Copy full repo (only after deps to maximize layer cache)
COPY . .

# Build shared (required by web)
WORKDIR /app/libs/shared
RUN pnpm build

# Build web app
# VITE_API_BASE_URL is baked into the bundle. By default it is a placeholder
# replaced at container start from API_PUBLIC_URL (see docker/), so the same
# image works for any deployment.
ARG VITE_API_BASE_URL="__OPENATHLETE_API_BASE_URL__"
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ARG VITE_APP_DEFAULT_LOCALE="__OPENATHLETE_DEFAULT_LOCALE__"
ENV VITE_APP_DEFAULT_LOCALE=$VITE_APP_DEFAULT_LOCALE

WORKDIR /app/apps/web
# Node's default heap (about 2 GB on a small builder) runs out on World's bundle
RUN NODE_OPTIONS=--max-old-space-size=4096 pnpm build

# ---- Runtime stage ----
FROM nginx:alpine AS runtime

# Copy built assets
COPY --from=build /app/apps/web/dist /usr/share/nginx/html

# Copy nginx configuration
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf

# Run by the nginx image entrypoint before nginx starts
COPY --chmod=755 apps/web/docker/30-api-upstream.sh /docker-entrypoint.d/30-api-upstream.sh
COPY --chmod=755 apps/web/docker/35-default-locale.sh /docker-entrypoint.d/35-default-locale.sh
COPY --chmod=755 apps/web/docker/40-api-public-url.sh /docker-entrypoint.d/40-api-public-url.sh

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

