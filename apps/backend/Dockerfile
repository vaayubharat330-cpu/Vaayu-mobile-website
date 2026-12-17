# Production image for the VAAYU backend.
# Secrets are supplied at runtime through environment variables, never baked into the image.
# Build from apps/backend:  docker build -t vaayu-backend .
#
# The website is the React project in apps/web, built here with Vite and served from its dist folder.
# Build from the repository root:  docker build -f apps/backend/Dockerfile -t vaayu-backend .

FROM node:22-alpine AS deps
WORKDIR /app
COPY apps/backend/package.json apps/backend/package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS web
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web ./
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0 \
    PERSISTENCE_PROVIDER=postgres
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY apps/backend/package.json ./
COPY apps/backend/src ./src
COPY apps/backend/public ./public
COPY --from=web /web/dist /web/dist
RUN mkdir -p /app/private_uploads && chown -R node:node /app/private_uploads
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "src/server_production.js"]
