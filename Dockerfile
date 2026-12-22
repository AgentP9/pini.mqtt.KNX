FROM node:18-alpine AS build
WORKDIR /app

# Keep the normal dependency cache and copy only runtime inputs.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src/ ./src/
COPY public/ ./public/
COPY config/ ./config/
COPY scripts/build-info.js ./scripts/build-info.js

# Portainer's Git context can omit .git. Metadata is optional; only an
# explicitly specified branch and full commit are eligible for verification.
ARG BUILD_SOURCE_REPOSITORY=https://github.com/AgentP9/pini.mqtt.KNX.git
ARG BUILD_SOURCE_BRANCH
ARG BUILD_SOURCE_COMMIT
ARG BUILD_INFO_STRICT=false
RUN if [ -n "$BUILD_SOURCE_BRANCH" ] && [ -n "$BUILD_SOURCE_COMMIT" ]; then \
      apk add --no-cache git || echo "Build provenance verification unavailable"; \
    fi; \
    node scripts/build-info.js public/build-info.json \
      "$BUILD_SOURCE_REPOSITORY" "$BUILD_SOURCE_BRANCH" "$BUILD_SOURCE_COMMIT" "$BUILD_INFO_STRICT"

FROM node:18-alpine
WORKDIR /app
LABEL org.opencontainers.image.source="https://github.com/AgentP9/pini.mqtt.KNX"
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/src ./src
COPY --from=build /app/public ./public
COPY --from=build /app/config ./config
EXPOSE 3000
CMD ["node", "src/index.js"]
