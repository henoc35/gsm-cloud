# Console super-admin GSM Cloud: API + built web console in one image.
# Build from the root of the gsm-cloud repository:
#   docker build -f console/api/Dockerfile -t gsm-cloud-console .
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY console/api/package.json console/api/
COPY console/web/package.json console/web/
RUN npm ci
COPY console/api console/api
COPY console/web console/web
RUN npm run build -w console/web && npm run build -w console/api && npm prune --omit=dev

FROM node:24-bookworm-slim
# Measured with PostgreSQL: ~130 MB RSS; the heap is capped well under 250 MB.
ENV NODE_ENV=production PORT=3100 NODE_OPTIONS=--max-old-space-size=160
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends tini curl && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/console/api/package.json ./console/api/package.json
COPY --from=build /app/console/api/dist ./console/api/dist
COPY --from=build /app/console/web/dist ./console/web/dist
COPY --chmod=755 console/api/start.sh ./console/api/start.sh
USER node
WORKDIR /app/console/api
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD curl -fsS http://127.0.0.1:3100/api/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["./start.sh"]
