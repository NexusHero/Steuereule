# Production image for @steuereule/api, two stages: `build` compiles with every dependency, `runtime`
# carries production dependencies only (ADR-0109). Build context is the repository root: this is a pnpm
# workspace and @steuereule/api depends on @steuereule/core (workspace:*).
#
# BOOT: `node --import tsx dist/main.js` is the only boot path proven over real HTTP (ADR-0010a, CI smoke).
# packages/core ships TypeScript source (#75, unresolved), so `tsx` is a production dependency of apps/api
# and the workspace layout (/repo/apps/api, /repo/packages/core, node_modules symlinks) is kept as is.
#
# The same image has a second role: docker-compose.prod.yml and the Cloud Run migrate job override CMD with
# `cd /repo/apps/api && node scripts/migrate-deploy.mjs` (prisma CLI + schema + migrations are in the image).

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS base
# Node 25 and later no longer ship corepack; it comes from npm, pinned, and still reads the pnpm version
# from `packageManager` in package.json, so that stays the one place the version is set.
RUN npm install -g --ignore-scripts corepack@0.36.0 && corepack enable
# openssl must be installed BEFORE `prisma generate`: Prisma picks the query-engine binary target from the
# openssl it finds, and a generate without it picks debian-openssl-1.1.x while the runtime finds 3.0.x.
# Debian's package versions are not pinned: the base image is pinned by digest, and a pinned version fails the
# build as soon as bookworm-security publishes the next fix, which is the fix the container scan asks for.
# hadolint ignore=DL3008
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

# -- build: all dependencies, compile ------------------------------------------------------------
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY apps ./apps
COPY scripts/lib/read-bounded.mjs scripts/lib/read-bounded.d.mts scripts/lib/write-file-atomic.mjs scripts/lib/write-file-atomic.d.mts ./scripts/lib/
COPY packages ./packages
# `e2e` is a workspace member; the frozen lockfile needs its manifest.
COPY e2e ./e2e
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @steuereule/api prisma:generate \
  && pnpm --filter @steuereule/api build
# Street data of the address search (ADR-0065), pinned by commit and checksum in scripts/fetch-street-data.ts,
# with its licence manifest next to it. Baked in, so every deployment answers addresses (OPS-15).
RUN STREET_DATA_PATH=/repo/apps/api/data/streets.csv pnpm --filter @steuereule/api streets:fetch
# The workspace manifests alone (same paths), for the production install below.
RUN mkdir /manifests \
  && find apps packages e2e -maxdepth 2 -name package.json -not -path '*/node_modules/*' -exec cp --parents {} /manifests \;

# -- runtime: production dependencies only -------------------------------------------------------
# Everything pnpm does for the production tree happens here; the final image carries neither pnpm nor npm.
FROM base AS prod
COPY --from=build /manifests ./
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
# Scripts are off here and run on purpose below: apps/api's postinstall needs sources that are not copied yet.
RUN pnpm install --prod --frozen-lockfile --ignore-scripts --filter "@steuereule/api..."

# Only what the app reads at runtime. The backfills the migrate role runs are TypeScript and import from
# src/, so the sources go along (read by tsx, like packages/core).
# packages/tarif is the tariff package the core imports (@steuereule/tarif, also TypeScript source).
COPY packages/core ./packages/core
COPY packages/tarif ./packages/tarif
COPY apps/api/prisma ./apps/api/prisma
# Prisma 7 reads the CLI's connection, schema and migration paths from this file (generate and migrate deploy).
COPY apps/api/prisma.config.ts ./apps/api/prisma.config.ts
COPY apps/api/assets ./apps/api/assets
COPY apps/api/src ./apps/api/src
COPY apps/api/scripts/migrate-deploy.mjs apps/api/scripts/runtime-database-login.mjs apps/api/scripts/backfill-profile-name-encryption.ts apps/api/scripts/backfill-identity.ts apps/api/scripts/rotate-field-encryption-key.ts ./apps/api/scripts/
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/data ./apps/api/data

# Install scripts of the dependencies that need them (engine binaries), then both Prisma clients (main +
# keystore, generated into node_modules). Fails the build when the schema engine is missing, instead of the
# migrate job failing on a read-only filesystem later.
RUN pnpm rebuild @prisma/engines @prisma/client prisma esbuild \
  && pnpm --filter @steuereule/api prisma:generate \
  && test -n "$(find /repo/node_modules/.pnpm -name 'schema-engine-*' -print -quit)"

# better-auth and others name vitest and typescript as optional peers, and pnpm resolves those to the
# workspace's dev dependencies, so a `--prod` install still brings the test runner, its bundler and the
# compiler. Nothing imports them at runtime (the import check below proves the app loads without them).
WORKDIR /repo/node_modules/.pnpm
RUN rm -rf vitest@* @vitest+* vite@* vite-node@* tinypool@* typescript@* @typescript+* esbuild@0.21.* @esbuild+*@0.21.*

# Static check that the production tree has everything the app imports (a devDependency used at runtime
# fails here, not at the first request). Imports only; nothing connects to a database.
WORKDIR /repo/apps/api
RUN node --import tsx --input-type=module -e "await import('@steuereule/core'); await import('@prisma-keystore/client'); await import('@fastify/cors'); await import('./dist/app.module.js'); await import('./src/prisma/identity-backfill.prisma.js')"
WORKDIR /repo

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS runtime
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /repo
# Root-owned: `node` can read but not write the code.
COPY --from=prod /repo /repo

# openssl for the Prisma engines, Chromium with its system libraries for the PDF export (REQ-011), started
# with plain node. npm and corepack leave the image: nothing here installs packages, and their bundled
# dependencies were most of what the container scan reported. `apt-get upgrade` first: the base image can
# lag a Debian security fix, and the container scan blocks on a HIGH as soon as its fix is published.
# hadolint ignore=DL3008
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends openssl \
  && node apps/api/node_modules/playwright-core/cli.js install chromium --with-deps \
  && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
     /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /root/.cache /root/.npm

ENV NODE_ENV=production
ENV STREET_DATA_PATH=/repo/apps/api/data/streets.csv
# The commit the image was built from, shown in the procedure documentation (H2-30). deploy.yml passes it; the API
# refuses to start on a deployment without it.
ARG APP_VERSION=""
ENV APP_VERSION=${APP_VERSION}
EXPOSE 3000
WORKDIR /repo/apps/api
USER node
CMD ["node", "--import", "tsx", "dist/main.js"]
