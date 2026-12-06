# Image unique pour l'application web ET le worker (même code, commande différente).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Valeurs factices, limitées à cette commande : `next build` charge les modules serveur,
# qui valident la configuration. Les vraies valeurs (.env) ne sont fournies qu'à l'exécution
# et ces valeurs ne sont pas conservées dans l'image finale.
RUN DATABASE_URL=postgres://build:build@build.invalid:5432/build \
    AUTH_SECRET=build-time-placeholder-not-used-at-runtime-000000 \
    npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
RUN useradd --system --uid 1001 --create-home app
COPY --from=build --chown=app /app ./
USER app
EXPOSE 3000
# Web par défaut ; worker : `npm run worker` ; migrations : `npm run setup`
CMD ["npm", "start"]
