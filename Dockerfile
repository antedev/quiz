# Dual-stage build for Livslinjen / GeoGuesser Quiz (ARM64 / Raspberry Pi 5 & x86_64 compatible)

# Stage 1: Build the Vite React application
FROM node:22-alpine AS builder

WORKDIR /app

# Install dependencies first for layer caching
COPY package.json package-lock.json ./
RUN npm ci

# Copy application source and pre-built dataset (public/data/people.json & public/data/wiki/*.json)
COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY shared ./shared
COPY src ./src

# Build production bundle into /app/dist and pre-compress static assets for Nginx gzip_static
RUN npm run build && \
    find /app/dist -type f \( -name '*.json' -o -name '*.js' -o -name '*.css' -o -name '*.svg' \) \
    -exec sh -c 'for f; do gzip -9 -c "$f" > "$f.gz"; done' _ {} +

# Stage 2: Serve static assets with lightweight Nginx (with pre-compressed static gzip & SPA fallback)
FROM nginx:alpine

# Copy custom nginx config and shared security header snippet
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf

# Copy built + pre-compressed assets from builder stage
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
