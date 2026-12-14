FROM nginx/nginx-unprivileged:1.30-alpine

LABEL org.opencontainers.image.title="kit-tracker-web" \
      org.opencontainers.image.description="Kit Tracker frontend served by Nginx, proxying /api to the backend"

# Apply Alpine security patches released after the base image was built
USER root
RUN apk upgrade --no-cache
USER 101

# Backend address as host:port; override per environment
ENV API_UPSTREAM=api:5000

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
# Outside conf.d, which Kubernetes replaces with an empty writable volume
COPY nginx/proxy-headers.inc /etc/nginx/snippets/proxy-headers.inc
COPY index.html styles.css theme.js app.js /usr/share/nginx/html/
COPY fonts/ /usr/share/nginx/html/fonts/

EXPOSE 8080