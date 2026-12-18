FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/web/scripts/patch-gost.mjs apps/web/scripts/
RUN npm ci --no-fund --no-audit
COPY apps/web apps/web
ARG PDFUTIL_VERSION
ARG VITE_FONTUTIL_URL
RUN VITE_APP_VERSION="$PDFUTIL_VERSION" npm run build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
