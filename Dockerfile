# Production Dockerfile for Salim Server + Always-On Firestore -> FCM (ADC) Watcher
FROM node:22-slim AS builder

WORKDIR /app

# Install dependencies cleanly using lockfile
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Copy source and build production frontend into /app/dist
COPY tsconfig.json vite.config.ts index.html metadata.json ./
COPY firebase-applet-config.json firebase-blueprint.json firestore.rules ./
COPY public ./public
COPY src ./src
COPY server.ts ./

RUN npm run build

FROM node:22-slim AS runtime

ENV NODE_ENV=production \
    PORT=8080

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server.ts tsconfig.json metadata.json ./
COPY firebase-applet-config.json firebase-blueprint.json firestore.rules ./
COPY src/server ./src/server
COPY public/firebase-messaging-sw.js public/manifest.json ./public/
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/data/uploads && chown -R node:node /app

USER node

EXPOSE 8080

CMD ["node", "server.ts"]
