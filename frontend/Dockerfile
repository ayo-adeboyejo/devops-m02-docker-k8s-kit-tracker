FROM nginxinc/nginx-unprivileged:stable-alpine

LABEL org.opencontainers.image.title="kit-tracker-web" \
      org.opencontainers.image.description="Kit Tracker frontend served by Nginx, proxying /api to the backend"

# Backend address as host:port; override per environment
ENV API_UPSTREAM=api:5000

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY index.html styles.css app.js /usr/share/nginx/html/

EXPOSE 8080