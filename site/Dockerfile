# Navirack marketing site: static pages built at image build time, served by nginx (unprivileged, port 8080).
# Build from the root of the gsm-cloud repository:
#   docker build -f site/Dockerfile --build-arg SITE_DOMAIN=navirack.com -t navirack-site .
FROM node:24-bookworm-slim AS build
WORKDIR /site
COPY site/package.json site/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY site ./
ARG SITE_DOMAIN=example.io
ARG SITE_APP_URL=
ARG SITE_CONTACT_EMAIL=
ENV VITE_SITE_DOMAIN=$SITE_DOMAIN VITE_SITE_APP_URL=$SITE_APP_URL VITE_SITE_CONTACT_EMAIL=$SITE_CONTACT_EMAIL
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY site/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /site/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
