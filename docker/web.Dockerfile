# Site statique de Klario Budget (la PWA)
FROM nginx:1.27-alpine
COPY docker/web.conf /etc/nginx/conf.d/default.conf
COPY app/ /usr/share/nginx/html/
