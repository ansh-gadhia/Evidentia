# ── Evidentia frontend build ─────────────────────────────────────────────────────
# `build` target compiles the SPA to /app/dist; compose copies it into a shared
# volume served by the nginx edge. (No runtime stage — nginx serves the static
# output, keeping a single edge proxy for both API and SPA.)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY . .
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build
