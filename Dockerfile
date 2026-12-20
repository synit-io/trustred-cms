FROM node:26.15.1-bookworm-slim AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --strict-peer-deps --engine-strict --strict-allow-scripts

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p /app/data /app/media /app/public
RUN PAYLOAD_SECRET=trustred-build-only-secret TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000 npm run build
RUN npx esbuild scripts/demo-server.ts scripts/seed.ts scripts/run-migrations.ts scripts/course-worker.ts \
  scripts/course-health.ts scripts/import-courses.ts scripts/verify-courses.ts scripts/retire-course-input.ts \
  --bundle \
  --platform=node \
  --format=esm \
  --target=node26 \
  --banner:js="import { createRequire as __trustredCreateRequire } from 'node:module';const require = __trustredCreateRequire(import.meta.url);" \
  --outdir=/app/dist/scripts \
  --external:node:sqlite \
  --external:dotenv \
  --external:sharp \
  --external:@libsql/client
RUN mkdir -p /app/dist/migrations \
  && if [ -f /app/src/migrations/index.ts ]; then \
    npx esbuild /app/src/migrations/index.ts \
      --bundle \
      --platform=node \
      --format=esm \
      --target=node26 \
      --banner:js="import { createRequire as __trustredCreateRequire } from 'node:module';const require = __trustredCreateRequire(import.meta.url);" \
      --outfile=/app/dist/migrations/index.js \
      --external:sharp \
      --external:@libsql/client; \
  fi \
  && if [ -d /app/src/migrations ]; then cp /app/src/migrations/*.json /app/dist/migrations/ 2>/dev/null || true; fi

FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATABASE_URL=file:./data/trustred-cms.db

RUN groupadd --system --gid 1001 nodejs
RUN useradd --system --uid 1001 --gid nodejs --create-home nextjs
RUN mkdir -p /app/data /app/public

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/dist/scripts ./scripts
COPY --from=builder --chown=nextjs:nodejs /app/dist/migrations ./migrations
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/dotenv ./node_modules/dotenv
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/drizzle-kit ./node_modules/drizzle-kit
COPY --chown=nextjs:nodejs docker/package.json ./package.json
COPY --chown=nextjs:nodejs docker/entrypoint.sh ./docker-entrypoint.sh

RUN test -f /app/public/demo-seed-images/fire-station-hero.jpg \
  && test -f /app/public/demo-seed-images/equipment-compartment.jpg \
  && mkdir -p /app/data /app/media \
  && chmod +x /app/docker-entrypoint.sh \
  && chown -R nextjs:nodejs /app

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
