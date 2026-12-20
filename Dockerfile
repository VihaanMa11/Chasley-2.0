# syntax=docker/dockerfile:1
# Two images from one file:
#   --target app     the web app (Next.js standalone server)
#   --target worker  background jobs + database migrations

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ARG APP_NAME="Team Tasks"
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_NAME=$APP_NAME \
    APP_NAME=$APP_NAME
# The build never connects to the database; the URL only has to be well-formed.
RUN DATABASE_URL=postgres://build:build@127.0.0.1:5432/build npm run build

FROM node:24-alpine AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 UPLOAD_DIR=/data/uploads
RUN addgroup -S app && adduser -S app -G app && mkdir -p /data/uploads && chown -R app:app /data
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/login >/dev/null || exit 1
CMD ["node", "server.js"]

FROM node:24-alpine AS worker
WORKDIR /app
ENV NODE_ENV=production UPLOAD_DIR=/data/uploads
RUN addgroup -S app && adduser -S app -G app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
COPY worker ./worker
COPY scripts/seed-demo.ts scripts/whatsapp-test.ts scripts/email-test.ts ./scripts/
COPY drizzle ./drizzle
USER app
CMD ["node_modules/.bin/tsx", "worker/index.ts"]
