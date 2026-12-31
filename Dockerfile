FROM node:22-bookworm-slim AS packages
WORKDIR /app
COPY package*.json ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM packages AS web-build
COPY frontend/ frontend/
ENV NEXT_PUBLIC_API_URL=/api/v1
RUN npm run build:frontend && cd frontend && node prepare-start.mjs

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY --from=web-build /app/node_modules node_modules/
COPY --from=web-build /app/frontend/package.json /app/frontend/prepare-start.mjs frontend/
COPY --from=web-build /app/frontend/dist frontend/dist/
COPY --from=web-build /app/frontend/public frontend/public/
WORKDIR /app/frontend
ENV NODE_ENV=production NEXT_PUBLIC_API_URL=/api/v1
USER node
CMD ["npm","start"]

FROM packages AS api-build
COPY backend/src backend/src
COPY backend/tsconfig.json backend/
RUN npm run build:backend

FROM node:22-bookworm-slim AS api-deps
WORKDIR /app
COPY package*.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --workspace @melobiz/backend --no-audit --no-fund

FROM node:22-bookworm-slim AS backend
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/pdf && /opt/pdf/bin/pip install --no-cache-dir pypdf==6.10.0
ENV PATH="/opt/pdf/bin:$PATH"
WORKDIR /app/backend
COPY --from=api-deps /app/node_modules /app/node_modules
COPY --from=api-build /app/backend/dist dist/
COPY backend/package.json ./
RUN mkdir -p uploads/music && chown -R node:node uploads
ENV NODE_ENV=production
USER node
CMD ["node","dist/server.js"]
