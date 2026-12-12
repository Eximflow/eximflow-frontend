# syntax=docker/dockerfile:1.7
# EximFlow frontend image: Next.js standalone server (node server.js on :3000), non-root.
#
# NEXT_PUBLIC_* values are inlined by `next build`, so each environment gets its own image:
#   docker build \
#     --build-arg NEXT_PUBLIC_DEPLOY_TARGET=production \
#     --build-arg NEXT_PUBLIC_API_MODE=http \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.eximflow.online/api/v1 \
#     --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_... \
#     -t eximflow-frontend .
# A production build is refused unless those are right (lib/deploy.ts). Secrets such as
# CLERK_SECRET_KEY are never build args: they are passed to the container at runtime.

ARG NODE_IMAGE=node:22-bookworm-slim

# ---------------------------------------------------------------- deps
FROM ${NODE_IMAGE} AS deps
ENV PNPM_HOME=/pnpm COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod=false

# ---------------------------------------------------------------- build
FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone \
    NODE_OPTIONS=--max-old-space-size=6144
RUN corepack enable
WORKDIR /app
ARG NEXT_PUBLIC_DEPLOY_TARGET=demo
ARG NEXT_PUBLIC_API_MODE=http
ARG NEXT_PUBLIC_API_URL=
ARG NEXT_PUBLIC_OPS_API_URL=
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
ARG NEXT_PUBLIC_STAFF_ORG_ID=
ARG NEXT_PUBLIC_SW=
ENV NEXT_PUBLIC_DEPLOY_TARGET=${NEXT_PUBLIC_DEPLOY_TARGET} \
    NEXT_PUBLIC_API_MODE=${NEXT_PUBLIC_API_MODE} \
    NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_OPS_API_URL=${NEXT_PUBLIC_OPS_API_URL} \
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY} \
    NEXT_PUBLIC_STAFF_ORG_ID=${NEXT_PUBLIC_STAFF_ORG_ID} \
    NEXT_PUBLIC_SW=${NEXT_PUBLIC_SW}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

# ---------------------------------------------------------------- runtime
FROM ${NODE_IMAGE} AS runtime
ARG APP_VERSION=0.1.0
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 APP_VERSION=${APP_VERSION}
# The runtime needs node only: drop npm, npx, corepack and yarn (smaller attack surface; npm's own
# dependencies are what image scanners flag).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && groupadd --system --gid 10001 eximflow \
 && useradd --system --uid 10001 --gid eximflow --home-dir /app --shell /usr/sbin/nologin eximflow
WORKDIR /app
# Standalone output: server.js + the traced node_modules it needs. Static assets and public/ are
# not part of it and are copied next to it. Owned by root, read-only for the app user.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Next writes its ISR / image cache here: the only writable path.
RUN mkdir -p .next/cache && chown -R 10001:10001 .next/cache
USER 10001:10001
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
